import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { and, eq, ne, sql, gt, inArray } from 'drizzle-orm';
import { getDb, transaction, loadState, persistState, uniqueEmail, waitForDbReady, Database } from './db';
import { Actor, AppError, email, id, text, requireThat, emptyState } from './model';
import { companies, DEMO_COMPANY, people, sessions, tokens } from './schema';
import { audit, enqueue, stale } from './service';
import { member, hr } from './policy';
import { claimIdentity, identities, recoverIdentity } from './native-auth';
import { enrollPublisher, sendPublisherLink } from './publisher';
import { appOrigin } from './runtime-config';
import { digest, verifyPassword, validatePassword, newSession, throttle, throttlePair, throttleRedemption, issueToken, checkSessionInTransaction } from './session';
function trustedClient(headers?:Headers) {
 // Enable only when the ingress strips and overwrites this header with the client IP.
 if(process.env.AUTH_TRUST_PROXY_CLIENT_IP!=='1')return;
 const address=headers?.get('x-reflect-client-ip');
 if(!address||address.length>45||!/^[0-9a-fA-F:.]+$/.test(address))return;
 const family=isIP(address);
 if(!family)return;
 const canonical=new URL(`http://[${family===4?'::ffff:':''}${address}]`).hostname.slice(1,-1);
 if(canonical.startsWith('::ffff:'))return canonical;
 // Group IPv6 addresses by /64 so devices rotating addresses share a quota.
 const [start,end]=canonical.split('::');
 const left=start?start.split(':'):[];
 const right=end?end.split(':'):[];
 const groups=end===undefined?left:[...left,...Array<string>(8-left.length-right.length).fill('0'),...right];
 return groups.slice(0,4).join(':');
}
function clientBucket(action:string,headers?:Headers) {
 const client=trustedClient(headers);
 return client?`${action}:client:${client}`:undefined;
}
export async function login(input:Record<string,unknown>,headers?:Headers) {
 const address=email(input.email),companyId=id(input.company),role=typeof input.role==='string'&&input.role?input.role:'';
 const password=typeof input.password==='string'&&input.password.length<=256?input.password:'';
 await throttlePair('login:'+companyId+':'+address,10,clientBucket('login',headers)??'global-login',300);
 return transaction(companyId,async(s,db)=>{
   const p=s.people.find(p=>p.email===address);
   requireThat(p?.active&&(!role||p.role===role)&&password,'INVALID_CREDENTIALS',401);
   if (p.managedUid) {
     requireThat(await identities().authenticate(address,password)===p.managedUid,'INVALID_CREDENTIALS',401);
   } else {
     // Legacy verification is a one-time transfer. Even the first session
     // requires a successful managed credential exchange.
     requireThat(await verifyPassword(password,p.passwordHash),'INVALID_CREDENTIALS',401);
     p.managedUid=await claimIdentity(address,password);
     p.passwordHash='';
     p.authVersion++;
   }
   return newSession(db,{companyId,personId:p.id},p.authVersion);
 }).catch(e=>{if(e instanceof AppError&&e.code==='NOT_FOUND')throw new AppError('INVALID_CREDENTIALS',401);throw e;});
}
async function requireNewCompany(db:Database) {
 const existing=await db.select({id:companies.id}).from(companies).where(ne(companies.id,DEMO_COMPANY)).limit(1);
 requireThat(!existing.length,'WORKSPACE_EXISTS',409);
}
export async function setupLink(input:Record<string,unknown>) {
 const address=email(input.email);
 await throttle('setup-link:'+address,5);
 await throttle('global-setup-link',100);
 await requireNewCompany(getDb());
 const origin=appOrigin();
 requireThat(origin,'MANAGED_SIGN_IN_UNAVAILABLE',503);
 await sendPublisherLink(address,origin);
 return {ok:true};
}
export async function setup(input:Record<string,unknown>) {
 const companyId=id(input.company),name=text(input.companyName,120),address=email(input.email),fullName=text(input.name,120);
 requireThat(name&&fullName);
 requireThat(companyId!==DEMO_COMPANY,'WORKSPACE_ID_RESERVED',400);
 const code=text(input.code,2048);
 requireThat(code,'PUBLISHER_LINK_INVALID',401);
 await throttle('setup:'+address,8);
 await throttle('global-setup',150);
 const password=validatePassword(input.password);
 await waitForDbReady();
 return getDb().transaction(async raw=>{
   const db=raw as unknown as Database;
   await db.execute(sql`select pg_advisory_xact_lock(417362)`);
   await requireNewCompany(db);
   const managedUid=await enrollPublisher(address,password,code);
   await db.insert(companies).values({id:companyId,name});
   const s=emptyState();
   const p={id:randomUUID(),name:fullName,email:address,team:'People',title:'HR Administrator',managerId:null,role:'hr_admin' as const,active:true,passwordHash:'',managedUid,authVersion:0};
   s.people.push(p);audit(s,p,'workspace.created',companyId);
   await persistState(db,companyId,emptyState(),s);
   return newSession(db,{companyId,personId:p.id},0);
 });
}
export async function invite(actor:Actor,input:Record<string,unknown>) {
 await throttle('invite:'+actor.companyId+':'+actor.personId,30);
 return transaction(actor.companyId,async(s,db)=>{await checkSessionInTransaction(actor,db,s);const p=member(s,actor.personId);hr(p);const person=s.people.find(x=>x.id===input.personId&&x.active);requireThat(person,'NOT_FOUND',404);requireThat(!person.managedUid&&!person.passwordHash,'ALREADY_ACTIVATED',409);const issued=await issueToken(db,actor.companyId,person,'invite');enqueue(s,person.id,'invite',issued.hash,'/login');audit(s,p,'invite.created',person.id);return {ok:true,...(process.env.APP_ENV==='synthetic'&&process.env.NODE_ENV!=='production'&&!process.env.DATABASE_URL&&person.email.endsWith('.test')?{syntheticLink:`/login?token=${issued.value}&kind=invite`}:{})};});
}
export async function recover(input:Record<string,unknown>,headers?:Headers) {
 const address=email(input.email),companyId=id(input.company);
 await throttlePair('recover:'+companyId+':'+address,4,clientBucket('recover',headers)??'global-recover',100);
 try{return await transaction(companyId,async(s,db)=>{const p=s.people.find(x=>x.email===address&&x.active);if(!p)return{ok:true};const issued=await issueToken(db,companyId,p,'reset');enqueue(s,p.id,'reset',issued.hash,'/login');return{ok:true,...(process.env.APP_ENV==='synthetic'&&process.env.NODE_ENV!=='production'&&!process.env.DATABASE_URL&&address.endsWith('.test')?{syntheticLink:`/login?token=${issued.value}&kind=reset`}:{})};});}catch(e){if(e instanceof AppError&&e.code==='NOT_FOUND')return{ok:true};throw e;}
}
export async function redeem(input:Record<string,unknown>,headers?:Headers) {
 const value=text(input.token,100),kind=text(input.kind,20);requireThat(kind==='invite'||kind==='reset');
 await waitForDbReady();
 const hash=digest(value);
 const [token]=await getDb().select().from(tokens).where(and(eq(tokens.hash,hash),eq(tokens.kind,kind),gt(tokens.expires,new Date())));
 // Reserve a separate admission quota for requests that resolve to live grants.
 if(token){
   await throttleRedemption(hash);
 }else{
   const client=clientBucket('redeem',headers);
   if(client)await throttle(client,100);
   await throttle('global-redeem',100);
 }
 const password=validatePassword(input.password);
 requireThat(token,'TOKEN_INVALID_OR_EXPIRED',400);
 return transaction(token.companyId,async(s,db)=>{
   const [consumed]=await db.delete(tokens).where(and(
     eq(tokens.hash,hash),eq(tokens.companyId,token.companyId),eq(tokens.kind,kind),gt(tokens.expires,new Date()),
   )).returning();
   requireThat(consumed,'TOKEN_INVALID_OR_EXPIRED',400);
   const p=member(s,consumed.personId);
   requireThat(consumed.version!==null&&consumed.version===p.authVersion,'TOKEN_INVALID_OR_EXPIRED',400);
   await db.delete(tokens).where(and(
     eq(tokens.companyId,token.companyId),
     eq(tokens.personId,p.id),
     inArray(tokens.kind,['invite','reset']),
   ));
   p.managedUid=kind==='reset'?await recoverIdentity(p.email,password,p.managedUid):await claimIdentity(p.email,password);
   p.passwordHash='';
   p.authVersion++;
   await db.delete(sessions).where(and(eq(sessions.companyId,token.companyId),eq(sessions.personId,p.id)));
   audit(s,p,'password.changed',p.id);
   for(const n of s.notices.filter(n=>n.recipientId===p.id&&(n.kind==='invite'||n.kind==='reset')))n.status='stale';
   return newSession(db,{companyId:token.companyId,personId:p.id},p.authVersion);
 });
}
export async function logout(actor:Actor) {await waitForDbReady();await getDb().delete(sessions).where(eq(sessions.hash,actor.sessionHash!));}
