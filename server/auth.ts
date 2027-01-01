import { randomUUID } from 'node:crypto';
import { and, eq, ne, sql, gt, inArray } from 'drizzle-orm';
import { getDb, transaction, withCompanyLock, persistState, personById, waitForDbReady, Database } from './db';
import { Actor, AppError, email, id, text, requireThat, emptyState } from './model';
import { companies, DEMO_COMPANY, notices, people, sessions, tokens } from './schema';
import { audit, enqueue, newNotice } from './service';
import { member, hr } from './policy';
import { claimIdentity, identities, recoverIdentity } from './native-auth';
import { enrollPublisher, sendPublisherLink } from './publisher';
import { appOrigin } from './runtime-config';
import { digest, verifyPassword, validatePassword, newSession, throttle, throttleRedemption, issueToken, checkSessionInTransaction } from './session';
// The email address finds the workspace. Only the workspace choice after a correct password sends a company.
async function memberships(address:string,company:unknown) {
 const chosen=company===undefined?undefined:id(company);
 await waitForDbReady();
 const rows=await getDb().select({companyId:companies.id,name:companies.name,person:people.data}).from(people)
   .innerJoin(companies,eq(people.companyId,companies.id))
   .where(and(sql`${people.data}->>'email' = ${address}`,chosen===undefined?undefined:eq(companies.id,chosen)))
   .orderBy(companies.name,companies.id);
 return rows.filter(row=>row.person.active);
}
export async function login(input:Record<string,unknown>) {
 const address=email(input.email),role=typeof input.role==='string'&&input.role?input.role:'';
 const password=typeof input.password==='string'&&input.password.length<=256?input.password:'';
 await throttle('login:'+address);
 await throttle('global-login',300);
 const found=(await memberships(address,input.company)).filter(({person})=>!role||person.role===role);
 requireThat(found.length&&password,'INVALID_CREDENTIALS',401);

 const legacy=found.some(({person})=>!person.managedUid);
 const uid=found.some(({person})=>person.managedUid)
   ?await identities().authenticate(address,password).catch(error=>{
     if(legacy&&error instanceof AppError&&error.code==='INVALID_CREDENTIALS')return undefined;
     throw error;
   }):undefined;
 const proven: typeof found=[];
 for(const row of found) {
   const {managedUid,passwordHash}=row.person;
   if(managedUid?managedUid===uid:await verifyPassword(password,passwordHash))proven.push(row);
 }
 requireThat(proven.length,'INVALID_CREDENTIALS',401);
 if(proven.length>1)throw new AppError('CHOOSE_WORKSPACE',409,proven.map(row=>({id:row.companyId,name:row.name})));
 const [{companyId,person:candidate}]=proven;
 // A legacy sign-in still requires a successful managed credential exchange.
 const managedUid=candidate.managedUid??await claimIdentity(address,password);

 return withCompanyLock(companyId,async db=>{
   const person=await personById(db,companyId,candidate.id);
   requireThat(person?.active&&person.id===candidate.id&&person.email===address&&person.role===candidate.role&&
     person.authVersion===candidate.authVersion&&person.managedUid===candidate.managedUid&&
     person.passwordHash===candidate.passwordHash,'INVALID_CREDENTIALS',401);
   if (!person.managedUid) {
     person.managedUid=managedUid;
     person.passwordHash='';
     person.authVersion++;
     await db.update(people).set({data:person}).where(and(eq(people.companyId,companyId),eq(people.id,person.id)));
   }
   return newSession(db,{companyId,personId:person.id},person.authVersion);
 }).catch(e=>{if(e instanceof AppError&&e.code==='NOT_FOUND')throw new AppError('INVALID_CREDENTIALS',401);throw e;});
}
async function requireNewCompany(db:Database) {
 const existing=await db.select({id:companies.id}).from(companies).where(ne(companies.id,DEMO_COMPANY)).limit(1);
 requireThat(!existing.length,'WORKSPACE_EXISTS',409);
}
export async function setupIsOpen() {
 await waitForDbReady();
 return !(await getDb().select({id:companies.id}).from(companies).where(ne(companies.id,DEMO_COMPANY)).limit(1)).length;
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
 const companyId=randomUUID(),name=text(input.companyName,120),address=email(input.email),fullName=text(input.name,120);
 requireThat(name&&fullName);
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
export async function recover(input:Record<string,unknown>) {
 const address=email(input.email);await throttle('recover:'+address,4);await throttle('global-recover',100);
 let syntheticLink: string|undefined;
 for(const {companyId,person:{id:personId}} of await memberships(address,input.company)) try {
   await withCompanyLock(companyId,async db=>{
     const person=await personById(db,companyId,personId);
     if(!person?.active||person.email!==address)return;
     const issued=await issueToken(db,companyId,person,'reset');
     const notice=newNotice(person.id,'reset',issued.hash,'/login');
     await db.insert(notices).values({companyId,id:notice.id,data:notice});
     if(process.env.APP_ENV==='synthetic'&&process.env.NODE_ENV!=='production'&&!process.env.DATABASE_URL&&address.endsWith('.test'))
       syntheticLink=`/login?token=${issued.value}&kind=reset`;
   });
 } catch(e) {
   if(!(e instanceof AppError&&e.code==='NOT_FOUND'))throw e;
 }
 return {ok:true,...(syntheticLink?{syntheticLink}:{})};
}
export async function redeem(input:Record<string,unknown>) {
 const value=text(input.token,100),kind=text(input.kind,20);requireThat(kind==='invite'||kind==='reset');
 const hash=digest(value);
 const [token]=await getDb().select().from(tokens).where(and(eq(tokens.hash,hash),eq(tokens.kind,kind),gt(tokens.expires,new Date())));
 // Reserve a separate admission quota for requests that resolve to live grants.
 if(token){
   await throttleRedemption(hash);
 }else{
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
