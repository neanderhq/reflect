import { randomUUID } from 'node:crypto';
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import { eq, and, gt, sql } from 'drizzle-orm';
import { getDb, transaction, waitForDbReady } from './db';
import { companies,throttles,tokens } from './schema';
import { enqueue,stale } from './service';
import { unseal } from './session';
import { mailConfigured, notConfigured } from './mail-config';
import { appOrigin } from './runtime-config';
import { renderEmail } from './email-template';
export interface Mail { to:string; subject:string; text:string; html:string; idempotencyKey:string }
export interface MailProvider { enabled:boolean; send:(mail:Mail)=>Promise<void> }
export class DeliveryError extends Error {
 constructor(public retryable:boolean, known=false) {
   super(retryable?'DELIVERY_REJECTED':known?'DELIVERY_DENIED':'DELIVERY_UNCERTAIN');
 }
}
export const disabledMail:MailProvider={enabled:false,send:async()=>{throw new Error(notConfigured);}};
type SendEmail = (command: SendEmailCommand) => Promise<{ MessageId?: string }>;
let ses: SESv2Client | undefined;
const SES_SUCCESS_SIMULATOR = 'success@simulator.amazonses.com';
const DEMO_RECIPIENT_DOMAINS = ['@reflect.test', '@lattice.test'];
const isDemoRecipient = (address: string) => {
 const normalized = address.trim().toLowerCase();
 return DEMO_RECIPIENT_DOMAINS.some(domain => normalized.endsWith(domain));
};

export function configuredMail(send?: SendEmail): MailProvider {
 if (!mailConfigured()) return disabledMail;
 const from = process.env.NEANDER_EMAIL_FROM!;
 const configuration = process.env.AWS_SES_CONFIGURATION_SET!;
 return {enabled:true, async send(mail) {
   // Demo addresses are stable sign-in IDs, including on already-seeded deployments.
   // Use the SES success simulator only at the delivery boundary so none of them bounce.
   const to = isDemoRecipient(mail.to) ? SES_SUCCESS_SIMULATOR : mail.to;
   const command = new SendEmailCommand({
     FromEmailAddress:from, ConfigurationSetName:configuration,
     Destination:{ToAddresses:[to]},
     Content:{Simple:{
       Subject:{Data:mail.subject,Charset:'UTF-8'},
       Body:{Text:{Data:mail.text,Charset:'UTF-8'},Html:{Data:mail.html,Charset:'UTF-8'}},
     }},
   });
   try {
     ses ??= new SESv2Client({maxAttempts:1});
     const result = await (send
       ? send(command)
       : ses.send(command,{abortSignal:AbortSignal.timeout(8000)}));
     if (!result.MessageId) throw new DeliveryError(false);
   } catch (error) {
     const status = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
     if (status === 429) throw new DeliveryError(true);
     if (status && status >= 400 && status < 500 && status !== 408) throw new DeliveryError(false,true);
     throw new DeliveryError(false);
   }
 }};
}
export async function runOutbox(provider:MailProvider=disabledMail) {
 await waitForDbReady();
 const db=getDb();
 await db.delete(throttles).where(sql`${throttles.expires} < now()`);
 const tenants=await db.select().from(companies);let processed=0;
 for(const tenant of tenants){
 await transaction(tenant.id,s=>{for(const a of s.assignments){const c=s.cycles.find(c=>c.id===a.cycleId);if(c?.status==='open'&&Date.now()>=Date.parse(c.start)&&a.status==='draft'&&Date.parse(c.reviewDue)-Date.now()<7*86400000&&Date.parse(c.reviewDue)>=Date.now())enqueue(s,a.authorId,'reminder',`reminder:${a.id}:${c.reviewDue}`,`/?view=reviews&review=${a.id}`,{cycleId:c.id,assignmentId:a.id,due:c.reviewDue});}stale(s);
 // Ambiguous delivery after a crash must be reconciled with the provider, never blindly retried.
 for(const n of s.notices)if(n.status==='claimed'&&Date.parse(n.claimedAt||'0')<Date.now()-120000){n.status='failed';n.diagnostic='DELIVERY_UNCERTAIN';delete n.claim;}
 if(!provider.enabled)for(const n of s.notices)if(n.status==='pending'||n.status==='disabled'){n.status='disabled';n.diagnostic=notConfigured;}
 });
 if(!provider.enabled)continue;
 for(let i=0;i<30&&processed<100;i++) {
 const claim=await transaction(tenant.id,s=>{stale(s);const n=s.notices.find(n=>(n.status==='pending'||n.status==='disabled'||(n.status==='failed'&&n.diagnostic==='DELIVERY_REJECTED'&&n.attempts<5))&&Date.parse(n.nextAttempt)<=Date.now());if(!n)return null;n.status='claimed';n.claim=randomUUID();n.claimedAt=new Date(Date.now()).toISOString();return{id:n.id,claim:n.claim};});
 if(!claim)break;
 // Company row lock serializes the final validity check and dispatch against submissions/closure.
 await transaction(tenant.id,async(s,db)=>{stale(s);const n=s.notices.find(n=>n.id===claim.id&&n.claim===claim.claim&&n.status==='claimed');if(!n)return;const p=s.people.find(p=>p.id===n.recipientId&&p.active);if(!p){n.status='stale';return;}let href=n.href;
 if(n.kind==='invite'||n.kind==='reset'){const [token]=await db.select().from(tokens).where(and(eq(tokens.hash,n.key),eq(tokens.companyId,tenant.id),eq(tokens.personId,p.id),eq(tokens.kind,n.kind),eq(tokens.version,p.authVersion),gt(tokens.expires,new Date())));if(!token){n.status='stale';delete n.claim;return;}href=`/login?token=${unseal(token.sealed)}&kind=${n.kind}`;}
 // An attempted row without a format predates the layout change. Uncertain
 // claims never reach dispatch. Use the chosen format again on a safe retry.
 const emailFormat = n.emailFormat ?? (n.attempts === 0 ? 2 : 1);
 if (emailFormat === 2) n.emailFormat = emailFormat;
 n.attempts++;
 try {const m=renderEmail({kind:n.kind,url:`${appOrigin()}${href}`,company:tenant.name,format:emailFormat});await provider.send({to:p.email,subject:m.subject,text:m.text,html:m.html,idempotencyKey:`${tenant.id}:${n.key}`});n.status='sent';n.diagnostic=isDemoRecipient(p.email)?'accepted by SES test simulator':'accepted by provider';}
 catch(error){n.status='failed';n.diagnostic=error instanceof DeliveryError?error.message:'DELIVERY_UNCERTAIN';n.nextAttempt=new Date(Date.now()+Math.min(3600000,30000*2**n.attempts)).toISOString();}delete n.claim;processed++;});
 }
 }return{processed};
}
