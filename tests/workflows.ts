import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { and, eq, sql } from 'drizzle-orm';
import { NextRequest } from 'next/server';
import { PDFDocument, PDFArray, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { parse } from 'csv-parse/sync';
import * as schema from '../server/schema';
import { setTestDb, loadState, transaction, type Database } from '../server/db';
import { AppError, type Actor, type Cycle, type Template, type Assignment, type Summary, type Packet, reviewTypes } from '../server/model';
import { operation } from '../server/service';
import { login, setup, invite, recover, redeem, logout } from '../server/auth';
import { actorFromToken, digest, newSession } from '../server/session';
import { configuredMail, disabledMail, runOutbox, DeliveryError, type Mail, type MailProvider } from '../server/notifications';
import { renderEmail } from '../server/email-template';
import { outboxProof } from '../server/scheduler';
import { useIdentityFixture } from './support/identity';
import { GET as getWorkspace, POST as postWorkspace } from '../app/api/workspace/route';
import { GET as getExport } from '../app/api/export/route';
import { GET as getBackup } from '../app/api/backup/route';
import { GET as getTemplate } from '../app/api/people/template/route';
import { POST as jobs } from '../app/api/jobs/route';
import { POST as authRoute } from '../app/api/auth/[action]/route';

export async function pdfText(bytes:Uint8Array) {
 const doc=await PDFDocument.load(bytes);let text='';
 for(const page of doc.getPages()){
 const contents=page.node.Contents();const streams=contents instanceof PDFArray?contents.asArray():[contents];
 for(const ref of streams){const stream=doc.context.lookup(ref);if(!(stream instanceof PDFRawStream))continue;const operators=Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1');
 for(const match of operators.matchAll(/<([\da-fA-F]+)>\s*Tj/g))text+=Buffer.from(match[1],'hex').toString('latin1')+'\n';
 }}return text;
}
async function main(){
 const nativeAccounts=useIdentityFixture();
 // This suite owns embedded fixtures; do not inherit the release verifier's PostgreSQL connection.
 delete process.env.DATABASE_URL;
 await mkdir('.test-data',{recursive:true});const folder=await mkdtemp(join(process.cwd(),'.test-data/workflows-'));
 let client=new PGlite(join(folder,'source'));let db=drizzle(client,{schema});setTestDb(db as unknown as Database);
 const fetchBefore=globalThis.fetch;globalThis.fetch=async()=>{throw new Error('External network forbidden in workflow tests');};
 const dateNow=Date.now;let clock=dateNow();Date.now=()=>clock;
 process.env.APP_ENV='synthetic';process.env.APP_ORIGIN='http://127.0.0.1:3000';process.env.AUTH_TOKEN_KEY='synthetic-token-key-for-tests-32-chars';process.env.SCHEDULER_SECRET='synthetic-scheduler-for-tests-32-chars';delete process.env.NEANDER_EMAIL_FROM;delete process.env.AWS_SES_CONFIGURATION_SET;
 const password='Synthetic-test-password!';const company='workflow-company',other='workflow-isolation';
 const at=(offset:number)=>new Date(clock+offset*86400000).toISOString();
 const command=<T=unknown>(actor:Actor,name:string,input:Record<string,unknown>={})=>operation(actor,name,input) as Promise<T>;
 const state=()=>loadState(db as unknown as Database,company);
 function req(path:string,cookie?:string,input?:unknown){return new NextRequest(`http://127.0.0.1:3000${path}`,{method:input?'POST':'GET',headers:{origin:process.env.APP_ORIGIN!,'x-lattice-request':'1',...(cookie?{cookie:`lattice_session=${cookie}`} : {}),...(input?{'Content-Type':'application/json'}:{})},...(input?{body:JSON.stringify(input)}:{})});}
 const fail=(fn:()=>Promise<unknown>,code:string)=>assert.rejects(fn,(e:unknown)=>e instanceof Error&&e.message===code);
 const snapshot=(cookie:string)=>getWorkspace(req('/api/workspace',cookie)).then(async r=>{assert.equal(r.status,200);return r.json();});
 try{
 await migrate(db,{migrationsFolder:'drizzle'});
 const hrCookie=await setup({code:'fictional-publisher-link',company,companyName:'Workflow company',email:'hr@workflow.test',name:'HR Owner',password});
 const hr=await actorFromToken(hrCookie);
 await fail(()=>setup({code:'fictional-publisher-link',company:other,companyName:'Isolation company',email:'hr@isolation.test',name:'Isolation HR',password}),'WORKSPACE_EXISTS');
 const foreignPerson={id:'existing-isolated-hr',name:'Isolation HR',email:'hr@isolation.test',team:'People',title:'HR Administrator',managerId:null,role:'hr_admin' as const,active:true,passwordHash:'',managedUid:'existing-isolated-uid',authVersion:0};
 nativeAccounts.set(foreignPerson.email,{uid:foreignPerson.managedUid,email:foreignPerson.email,password});
 await db.insert(schema.companies).values({id:other,name:'Isolation company'});
 await db.insert(schema.people).values({companyId:other,id:foreignPerson.id,data:foreignPerson});
 const otherCookie=await login({company:other,email:foreignPerson.email,password});
 const foreign=await actorFromToken(otherCookie);
 const csv='email,full_name,team,title,manager_email,role,active\nmanager@workflow.test,Morgan Manager,Product,Lead,,manager,true\nalex@workflow.test,Alex Author,Product,Specialist,manager@workflow.test,employee,true\nblair@workflow.test,Blair Peer,Product,Specialist,manager@workflow.test,employee,true\ncasey@workflow.test,Casey Peer,Product,Specialist,manager@workflow.test,employee,true\ndrew@workflow.test,Drew Peer,Product,Specialist,manager@workflow.test,employee,true';
 let preview=await command<any>(hr,'people.preview',{csv});assert.equal(preview.errors.length,0);
 await command(hr,'people.apply',{csv,directoryVersion:preview.directoryVersion});await fail(async()=>command(hr,'people.apply',{csv,directoryVersion:preview.directoryVersion}),'REVISION_CONFLICT');
 const duplicate=await command<any>(hr,'people.preview',{csv:csv+'\n'+csv.split('\n')[2]});assert.ok(duplicate.errors.some((x:any)=>x.message==='DUPLICATE_EMAIL'));
 await fail(async()=>command(hr,'people.apply',{csv:csv+'\n'+csv.split('\n')[2],directoryVersion:(await command<any>(hr,'people.preview',{csv})).directoryVersion}),'CSV_VALIDATION_FAILED');
 const revisedCsv=csv.replace('Drew Peer,Product,Specialist','Drew Peer,Product,Senior specialist');const updatePreview=await command<any>(hr,'people.preview',{csv:revisedCsv});await command(hr,'people.apply',{csv:revisedCsv,directoryVersion:updatePreview.directoryVersion});assert.equal((await state()).people.find(x=>x.email==='drew@workflow.test')!.title,'Senior specialist');
 const people=(await state()).people;const person=(email:string)=>people.find(p=>p.email===email+'@workflow.test')!;
 const actors:Record<string,Actor>={hr},cookies:Record<string,string>={hr:hrCookie};
 const invitePerson=(who:string)=>invite(hr,{personId:person(who).id});
 const managerInvite=await invitePerson('manager');
 const limitedInvite=await invitePerson('drew');
 const limitedToken=new URL(limitedInvite.syntheticLink!,'http://local').searchParams.get('token')!;
 for(let attempt=0;attempt<5;attempt++){
   await assert.rejects(()=>redeem({token:limitedToken,kind:'invite',password:''}),(error:unknown)=>
     error instanceof AppError&&error.code!=='RATE_LIMITED'&&error.code!=='TOKEN_INVALID_OR_EXPIRED');
 }
 const redeemThroughRoute=(token:string)=>authRoute(req('/api/auth/redeem',undefined,{token,kind:'invite',password}),{params:Promise.resolve({action:'redeem'})});
 const liveKey=digest('global-redeem-live');
 const liveCount=async()=>(await db.select({count:schema.throttles.count}).from(schema.throttles).where(eq(schema.throttles.key,liveKey)))[0].count;
 const beforeLimited=await liveCount();
 const rejectedRedeem=await redeemThroughRoute(limitedToken);
 assert.equal(rejectedRedeem.status,429);
 assert.equal((await rejectedRedeem.json()).error,'RATE_LIMITED');
 assert.equal(await liveCount(),beforeLimited);

 const freshToken=new URL(managerInvite.syntheticLink!,'http://local').searchParams.get('token')!;
 const freshKey=digest('redeem:'+digest(freshToken));
 await db.update(schema.throttles).set({count:100}).where(eq(schema.throttles.key,liveKey));
 for(let retry=0;retry<5;retry++)assert.equal((await redeemThroughRoute(freshToken)).status,429);
 assert.equal((await db.select().from(schema.throttles).where(eq(schema.throttles.key,freshKey))).length,0);
 await db.update(schema.throttles).set({expires:new Date(0)}).where(eq(schema.throttles.key,liveKey));

 const activate=async(who:string,invitation:Awaited<ReturnType<typeof invite>>)=>{
   assert.ok(invitation.syntheticLink);
   const token=new URL(invitation.syntheticLink,'http://local').searchParams.get('token')!;
   const stored=(await db.select().from(schema.tokens).where(eq(schema.tokens.hash,digest(token))))[0];assert.ok(stored);assert.ok(!stored.sealed.includes(token));
   const redeemed=await redeemThroughRoute(token);
   assert.equal(redeemed.status,200);
   cookies[who]=redeemed.cookies.get('lattice_session')!.value;
   actors[who]=await actorFromToken(cookies[who]);
   return token;
 };
 for(const who of ['manager','alex','blair','casey']){
   const token=await activate(who,who==='manager'?managerInvite:await invitePerson(who));
   await fail(()=>redeem({token,kind:'invite',password}),'TOKEN_INVALID_OR_EXPIRED');
 }
 const expired=await invitePerson('drew');
 const expiredToken=new URL(expired.syntheticLink!,'http://local').searchParams.get('token')!;
 await db.update(schema.tokens).set({expires:new Date(0)}).where(eq(schema.tokens.hash,digest(expiredToken)));
 await fail(()=>redeem({token:expiredToken,kind:'invite',password}),'TOKEN_INVALID_OR_EXPIRED');

 const admissionKey=digest('global-redeem');
 const admission={count:99,expires:new Date(dateNow()+900000)};
 await db.insert(schema.throttles).values({key:admissionKey,...admission})
   .onConflictDoUpdate({target:schema.throttles.key,set:admission});
 const throttleKeys=async()=>(await db.select({key:schema.throttles.key}).from(schema.throttles)).map(row=>row.key).sort();
 const keysBefore=await throttleKeys();
 await fail(()=>redeem({token:'unknown-invite',kind:'invite',password}),'TOKEN_INVALID_OR_EXPIRED');
 const admissionRow=async()=>(await db.select({count:schema.throttles.count,tuple:sql<string>`ctid::text`})
   .from(schema.throttles).where(eq(schema.throttles.key,admissionKey)))[0];
 const saturated=await admissionRow();
 assert.equal(saturated.count,100);
 const limitedRequests=await Promise.all(['unknown-reset','another-unknown-invite'].map(token=>redeemThroughRoute(token)));
 for(const response of limitedRequests){
   assert.equal(response.status,429);
   assert.equal((await response.json()).error,'RATE_LIMITED');
 }
 assert.deepEqual(await admissionRow(),saturated);
 assert.deepEqual(await throttleKeys(),keysBefore);

 const drewToken=await activate('drew',await invitePerson('drew'));
 assert.deepEqual(await admissionRow(),saturated);
 const alex=actors.alex,manager=actors.manager;
 await fail(()=>login({company,email:person('alex').email,role:'manager',password}),'INVALID_CREDENTIALS');
 const throttledLogin=async(email:string)=>authRoute(req('/api/auth/login',undefined,{company,email,password:'wrong-password'}),{params:Promise.resolve({action:'login'})});
 for(let attempt=0;attempt<9;attempt++){const failed=await throttledLogin(person('alex').email);assert.equal(failed.status,401);}
 const limited=await throttledLogin(person('alex').email);assert.equal(limited.status,429);assert.equal((await limited.json()).error,'RATE_LIMITED');
 const response=await authRoute(req('/api/auth/login',undefined,{company,email:person('alex').email,role:'employee',password}),{params:Promise.resolve({action:'login'})});assert.equal(response.status,429);assert.ok((await response.json()).error,'RATE_LIMITED');
 const derived=await authRoute(req('/api/auth/login',undefined,{company,email:person('alex').email,password}),{params:Promise.resolve({action:'login'})});assert.equal(derived.status,429);assert.ok((await derived.json()).error,'RATE_LIMITED');
 const otherLogin=await authRoute(req('/api/auth/login',undefined,{company,email:person('manager').email,password}),{params:Promise.resolve({action:'login'})});assert.equal(otherLogin.status,200);assert.ok(otherLogin.headers.get('set-cookie')?.includes('HttpOnly'));
 const csrfRejected=await postWorkspace(new NextRequest('http://127.0.0.1:3000/api/workspace',{method:'POST',body:JSON.stringify({command:'reminders'}),headers:{cookie:`lattice_session=${hrCookie}`}}));assert.equal(csrfRejected.status,403);
 const reset=await recover({company,email:person('alex').email});const resetToken=new URL(reset.syntheticLink!,'http://local').searchParams.get('token')!;
 cookies.alex=await redeem({token:resetToken,kind:'reset',password});actors.alex=await actorFromToken(cookies.alex);
 // Leave one unresolved attempt for the one-use assertion after both live redemptions.
 await db.update(schema.throttles).set({count:99}).where(eq(schema.throttles.key,admissionKey));
 await fail(()=>redeem({token:drewToken,kind:'invite',password}),'TOKEN_INVALID_OR_EXPIRED');
 assert.equal((await getWorkspace(req('/api/workspace',cookies.manager))).status,200);assert.equal((await getWorkspace(req('/api/workspace',cookies.alex))).status,200);
 assert.deepEqual(await recover({company,email:'absent@workflow.test'}),{ok:true});
 const expiredSession=await newSession(db as unknown as Database,{companyId:company,personId:hr.personId},0);await db.update(schema.sessions).set({expires:new Date(0)}).where(eq(schema.sessions.hash,digest(expiredSession)));assert.equal((await getWorkspace(req('/api/workspace',expiredSession))).status,401);
 await fail(()=>invite(hr,{personId:person('drew').id}),'ALREADY_ACTIVATED');
 const m=nativeAccounts.get(person('manager').email)!;
 m.disabled=true;
 assert.equal((await getWorkspace(req('/api/workspace',cookies.manager))).status,401);
 m.disabled=false;
 const templateResponse=await getTemplate(req('/api/people/template',hrCookie));assert.equal(templateResponse.status,200);assert.equal((await templateResponse.text()).trim(),csv.split('\n')[0]);assert.equal((await getTemplate(req('/api/people/template',cookies.alex))).status,403);
 console.log('PASS 1: setup, server-derived role login, CSRF, encrypted one-use invite/reset, expiry, session revocation, import/duplicate/conflict and CSV template');

 const templates:Template[]=[];
 for(const type of reviewTypes)templates.push(await command<Template>(hr,'template',{name:`${type} template`,role:'all',type,questions:[{text:'Required example',kind:'written',required:true},{text:'Optional rating',kind:'rating',required:false}]}));
 const roleTemplate=await command<Template>(hr,'template',{name:'Employee self template',role:'employee',type:'self',questions:[{text:'Employee-specific example',kind:'written',required:true},{text:'Optional rating',kind:'rating',required:false}]});
 const cycle=await command<Cycle>(hr,'cycle',{name:'Acceptance cycle',start:at(-1),nominationDue:at(1),reviewDue:at(3),releaseDate:at(4),participantIds:people.map(x=>x.id),templateIds:[...templates.map(x=>x.id),roleTemplate.id]});
 await command(actors.alex,'nominate',{cycleId:cycle.id,authorId:person('blair').id});
 await fail(async()=>command(actors.alex,'nominate',{cycleId:cycle.id,authorId:person('blair').id}),'DUPLICATE_NOMINATION');
 const nomination=(await state()).nominations[0];await command(manager,'nomination.decide',{id:nomination.id,approve:true});
 const count=(await state()).assignments.length;await command(hr,'generate',{id:cycle.id});assert.equal((await state()).assignments.length,count);assert.equal(new Set((await state()).assignments.map(a=>a.type)).size,4);
 await command(hr,'template',{name:'New version',family:templates[0].family,role:'all',type:'self',questions:[{text:'Changed question',kind:'written',required:true}]});assert.equal((await state()).cycles[0].templates[0].questions[0].text,'Required example');
 const a=(await state()).assignments.find(a=>a.authorId===person('alex').id&&a.type==='self')!;
 assert.equal(a.questions[0].text,'Employee-specific example');
 const answers={ [a.questions[0].id]:'AUTHOR_ONLY_DRAFT', [a.questions[1].id]:3 };
 await command(actors.alex,'review.save',{id:a.id,revision:0,answers});await fail(async()=>command(actors.alex,'review.save',{id:a.id,revision:0,answers}),'REVISION_CONFLICT');
 // True concurrent attempts from the same revision: one wins, one returns conflict.
 const racing=await Promise.allSettled([command(actors.alex,'review.save',{id:a.id,revision:1,answers}),command(actors.alex,'review.save',{id:a.id,revision:1,answers})]);assert.equal(racing.filter(r=>r.status==='fulfilled').length,1);assert.equal(racing.filter(r=>r.status==='rejected'&&r.reason.message==='REVISION_CONFLICT').length,1);
 for(const cookie of [hrCookie,cookies.manager,cookies.blair,otherCookie])assert.ok(!JSON.stringify(await snapshot(cookie)).includes('AUTHOR_ONLY_DRAFT'));
 for(const cookie of [cookies.manager,hrCookie])for(const format of ['csv','pdf']){const r=await getExport(req(`/api/export?cycle=${cycle.id}&format=${format}`,cookie));assert.equal(r.status,200);const text=format==='pdf'?await pdfText(new Uint8Array(await r.arrayBuffer())):await r.text();assert.ok(!text.includes('AUTHOR_ONLY_DRAFT'));}
 await fail(async()=>command(actors.alex,'review.submit',{id:a.id,revision:2,answers:{}}),'REQUIRED_ANSWER');await fail(async()=>command(actors.alex,'review.submit',{id:a.id,revision:2,answers:{...answers,[a.questions[1].id]:6}}),'INVALID_RATING');
 await command(actors.alex,'review.submit',{id:a.id,revision:2,answers:{...answers,[a.questions[0].id]:'Submitted self example'}});
 await fail(async()=>command(actors.alex,'review.save',{id:a.id,revision:3,answers}),'REVIEW_LOCKED');
 await command(hr,'review.reopen',{id:a.id,revision:3,reason:'Correct an example'});assert.ok((await state()).audits.some(x=>x.action==='review.reopened'&&x.reason==='Correct an example'));
 const reopenedDraftAnswer='Unsubmitted edit to my reopened review';
 await command(actors.alex,'review.save',{id:a.id,revision:4,answers:{...answers,[a.questions[0].id]:reopenedDraftAnswer}});
 const reopenedAuthorAssignments:Assignment[]=(await snapshot(cookies.alex)).assignments;
 assert.equal(reopenedAuthorAssignments.find(x=>x.id===a.id)?.answers[a.questions[0].id],reopenedDraftAnswer);
 const reopenedBackupResponse=await getBackup(req('/api/backup',hrCookie));
 assert.equal(reopenedBackupResponse.status,200);
 const reopenedBackupText=await reopenedBackupResponse.text();
 assert.ok(!reopenedBackupText.includes(reopenedDraftAnswer));
 const reopenedBackupAssignments:Assignment[]=JSON.parse(reopenedBackupText).data.assignments;
 const reopenedBackupAssignment=reopenedBackupAssignments.find(x=>x.id===a.id);
 assert.equal(reopenedBackupAssignment?.status,'draft');
 assert.deepEqual(reopenedBackupAssignment?.answers,{});
 await command(actors.alex,'review.submit',{id:a.id,revision:5,answers:{...answers,[a.questions[0].id]:'Submitted self example'}});
 const c0=(await state()).cycles[0];clock=Date.parse(c0.nominationDue)+1;await fail(async()=>command(manager,'nomination.decide',{id:nomination.id,approve:true}),'PHASE_DEADLINE_PASSED');clock=dateNow();
 await command(hr,'cycle.update',{id:cycle.id,revision:0,start:at(1),nominationDue:at(2),reviewDue:at(3),releaseDate:at(4)});await fail(async()=>command(actors.blair,'review.save',{id:(await state()).assignments.find(a=>a.authorId===person('blair').id)!.id,revision:0,answers:{}}),'PHASE_NOT_STARTED');
 await command(hr,'cycle.update',{id:cycle.id,revision:1,start:at(-1)});
 const draft=(await state()).assignments.find(x=>x.authorId===person('blair').id&&x.type==='self')!;
 const draftAnswer='Notes for my next reflection';
 await command(actors.blair,'review.save',{id:draft.id,revision:draft.revision,answers:{[draft.questions[0].id]:draftAnswer}});
 const backupResponse=await getBackup(req('/api/backup',hrCookie));
 assert.equal(backupResponse.status,200);
 const backupText=await backupResponse.text();
 assert.ok(!backupText.includes(draftAnswer));
 const backupAssignments:Assignment[]=JSON.parse(backupText).data.assignments;
 assert.deepEqual(backupAssignments.find(x=>x.id===draft.id)?.answers,{});
 assert.equal(backupAssignments.find(x=>x.id===a.id)?.answers[a.questions[0].id],'Submitted self example');
 const authorAssignments:Assignment[]=(await snapshot(cookies.blair)).assignments;
 assert.equal(authorAssignments.find(x=>x.id===draft.id)?.answers[draft.questions[0].id],draftAnswer);
 console.log('PASS 2–3: all four review types, approval, idempotent assignments, template snapshots, validation, draft privacy, submit lock, audited reopen and concurrent saves');

 const deadlineState=await state();
 const deadlineDraft=deadlineState.assignments.find(x=>x.id===draft.id);
 assert.ok(deadlineDraft);
 assert.equal(deadlineDraft.status,'draft');
 const beforeDeadlineCheck=clock;
 clock=Date.parse(deadlineState.cycles.find(x=>x.id===cycle.id)!.reviewDue)+1;
 await fail(()=>command(actors.blair,'review.save',{id:deadlineDraft.id,revision:deadlineDraft.revision,answers:deadlineDraft.answers}),'PHASE_DEADLINE_PASSED');
 clock=beforeDeadlineCheck;

 for(const assignment of (await state()).assignments.filter(x=>x.status==='draft')){
 const who=Object.keys(actors).find(k=>actors[k].personId===assignment.authorId)!;
 const values:Record<string,string|number>={[assignment.questions[0].id]:`Submitted ${assignment.type} example`};
 // Known answers 1,3,5; Drew's optional rating is blank. Other roster members are separate teams.
 const score=assignment.subjectId===person('alex').id?1:assignment.subjectId===person('blair').id?3:assignment.subjectId===person('casey').id?5:assignment.subjectId===person('drew').id?null:4;
 if(score!==null)values[assignment.questions[1].id]=score;
 await command(actors[who],'review.submit',{id:assignment.id,revision:assignment.revision,answers:values});
 }
 // Normalize Alex self rating to 1 through the audited author workflow.
 let current=(await state()).assignments.find(x=>x.id===a.id)!;await command(hr,'review.reopen',{id:a.id,revision:current.revision,reason:'Known-answer math fixture'});current=(await state()).assignments.find(x=>x.id===a.id)!;await command(actors.alex,'review.submit',{id:a.id,revision:current.revision,answers:{[a.questions[0].id]:'Submitted self example',[a.questions[1].id]:1}});
 const report=await getExport(req(`/api/export?cycle=${cycle.id}&team=Product&type=self`,cookies.manager));const rows=await report.json();assert.equal(rows[0].average,3);assert.equal(rows[0].ratingCount,3);assert.equal(rows[0].submitted,4);
 const csvExport=parse(await (await getExport(req(`/api/export?cycle=${cycle.id}&team=Product&type=self&format=csv`,cookies.manager))).text(),{columns:true}) as Record<string,string>[];assert.equal(csvExport[0]['Average (1–5)'],'3');assert.equal(csvExport[0]['Rating count'],'3');for(const p of people)assert.ok(!JSON.stringify(csvExport).includes(p.name));
 const pdf=await pdfText(new Uint8Array(await (await getExport(req(`/api/export?cycle=${cycle.id}&team=Product&type=self&format=pdf`,cookies.manager))).arrayBuffer()));assert.match(pdf,/Average: 3 \/ 5 \| Rating count: 3/);for(const p of people)assert.ok(!pdf.includes(p.name));
 for(const format of ['csv','pdf']){const res=await getExport(req(`/api/export?format=${format}`,cookies.alex));assert.equal(res.status,403);}
 let live=(await state()).cycles[0];await command(hr,'cycle.update',{id:cycle.id,revision:live.revision,minGroup:4});const suppressed=await (await getExport(req(`/api/export?cycle=${cycle.id}&team=Product&type=self`,cookies.manager))).json();assert.equal(suppressed[0].average,null);
 for(const format of ['csv','pdf']){const res=await getExport(req(`/api/export?cycle=${cycle.id}&team=Product&type=self&format=${format}`,cookies.manager));const text=format==='pdf'?await pdfText(new Uint8Array(await res.arrayBuffer())):await res.text();assert.ok(text.includes('Suppressed'));assert.ok(!text.includes('Average: 3 / 5'));}
 live=(await state()).cycles[0];const policy=structuredClone(live.policy);policy.self.include=false;
 policy.peer.include=true;
 policy.peer.disclose=false;
 await command(hr,'cycle.update',{id:cycle.id,revision:live.revision,minGroup:3,policy});
 await transaction(company,state=>{
   const reviewed=state.assignments.find(a=>a.type==='peer'&&a.subjectId===person('alex').id&&a.status==='submitted')!;
   assert.ok(reviewed);
   for(const [subject,author,score] of [['blair','casey',3],['casey','drew',5]] as const) {
     const extra=structuredClone(reviewed);
     state.assignments.push({...extra,id:crypto.randomUUID(),subjectId:person(subject).id,authorId:person(author).id,
       answers:{...extra.answers,[extra.questions.find(q=>q.kind==='rating')!.id]:score}});
   }
 });
 const peerExport=`/api/export?cycle=${cycle.id}&team=Product&type=peer`;
 const [managerPeer]=await (await getExport(req(peerExport,cookies.manager))).json();
 assert.equal(managerPeer.submitted,3);
 assert.equal(managerPeer.average,null);
 assert.equal(managerPeer.ratingCount,null);
 const [hrPeerReport]=await (await getExport(req(peerExport,hrCookie))).json();
 assert.equal(hrPeerReport.average,3);
 assert.equal(hrPeerReport.ratingCount,3);
 const [managerPeerCsv]=parse(await (await getExport(req(peerExport+'&format=csv',cookies.manager))).text(),{columns:true}) as Record<string,string>[];
 assert.equal(managerPeerCsv['Average (1–5)'],'Suppressed');
 assert.equal(managerPeerCsv['Rating count'],'Suppressed');
 for(const cookie of [cookies.manager,hrCookie]){
 assert.deepEqual(await (await getExport(req(`/api/export?cycle=${cycle.id}&type=self`,cookie))).json(),[]);
 const text=await pdfText(new Uint8Array(await (await getExport(req(`/api/export?cycle=${cycle.id}&type=self&format=pdf`,cookie))).arrayBuffer()));assert.ok(!text.includes('Acceptance cycle /'));
 const records=parse(await (await getExport(req(`/api/export?cycle=${cycle.id}&type=self&format=csv`,cookie))).text(),{columns:true});assert.equal(records.length,0);
 }
 const managerData=await snapshot(cookies.manager);assert.ok(managerData.feedback.every((f:any)=>f.feedback.filter((x:any)=>x.type==='peer'||x.type==='upward').every((x:any)=>!('authorName' in x))));
 const approvedNomination={...nomination,status:'approved'};
 assert.deepEqual(managerData.nominations.find((item:typeof nomination)=>item.id===nomination.id),approvedNomination);
 const managerFeedback=managerData.feedback.find((item:Pick<Packet,'cycleId'|'subjectId'|'feedback'>)=>item.cycleId===cycle.id&&item.subjectId===person('alex').id) as Pick<Packet,'feedback'>|undefined;
 assert.ok(managerFeedback);
 assert.ok(!managerFeedback.feedback.some(f=>f.type==='peer'));
 assert.ok((await snapshot(cookies.alex)).summaries.length===0);assert.ok((await snapshot(cookies.alex)).packets.length===0);assert.equal((await snapshot(otherCookie)).assignments.length,0);
 await fail(async()=>command(foreign,'review.save',{id:a.id,revision:0,answers:{}}),'NOT_FOUND');
 assert.deepEqual(await (await getExport(req(`/api/export?cycle=${cycle.id}`,otherCookie))).json(),[]);
 assert.deepEqual(await (await getExport(req(`/api/export?cycle=${cycle.id}&search=absent-query`,cookies.manager))).json(),[]);
 console.log('PASS 4/8: real JSON, parsed CSV and decoded PDF enforce inclusion, scope, draft/unreleased privacy, hidden names, blanks and configurable subgroup thresholds');

 let summary=await command<Summary>(manager,'summary',{cycleId:cycle.id,subjectId:person('alex').id,text:'PRIVATE_MANAGER_SUMMARY',rating:3,revision:0});
 await command(hr,'calibrate',{id:summary.id,revision:summary.revision,rating:4,reason:'Evidence across projects'});
 summary=(await state()).summaries[0];assert.equal(summary.originalRating,3);assert.equal(summary.rating,4);const calibration=(await state()).audits.find(x=>x.action==='summary.calibrated')!;assert.deepEqual(calibration.before,{rating:3,originalRating:3,reason:''});assert.deepEqual(calibration.after,{rating:4,originalRating:3,reason:'Evidence across projects'});
 assert.ok(!JSON.stringify(await snapshot(cookies.alex)).includes('PRIVATE_MANAGER_SUMMARY'));
 const releaseArgs={cycleId:cycle.id,cycleRevision:(await state()).cycles[0].revision,subjectId:person('alex').id,revision:summary.revision,expectedVersion:0};
 await fail(()=>command(hr,'release',releaseArgs),'RELEASE_NOT_DUE');
 clock=Date.parse((await state()).cycles[0].releaseDate)+1;
 await fail(async()=>command(actors.blair,'review.save',{id:(await state()).assignments.find(a=>a.authorId===person('blair').id)!.id,revision:1,answers:{}}),'PHASE_DEADLINE_PASSED');
 const closeout=await command<{rows:{subjectId:string;token?:string;omitPeerFeedback?:boolean}[]}>(hr,'cycle.closeout',{cycleId:cycle.id});
 const ready=closeout.rows.find(row=>row.subjectId===person('alex').id);
 assert.ok(ready?.token&&ready.omitPeerFeedback);
 await fail(()=>command(hr,'release.batch',{cycleId:cycle.id,selection:[{subjectId:ready.subjectId,token:ready.token}]}),'PEER_OMISSION_CONFIRMATION_REQUIRED');
 await fail(()=>command(hr,'release',releaseArgs),'PEER_OMISSION_CONFIRMATION_REQUIRED');
 assert.deepEqual((await snapshot(hrCookie)).peerReleaseOmissions,[{cycleId:cycle.id,subjectId:person('alex').id}]);
 const packet=await command<Packet>(hr,'release',{...releaseArgs,confirmPeerOmission:true});
 assert.equal(packet.version,1);
 assert.ok(packet.peerFeedbackOmitted);
 assert.ok(!packet.feedback.some(f=>f.type==='self'||f.type==='peer'));
 const historicalPeer={type:'peer' as const,answers:[{question:'How was the project?',value:'Fictional historical peer feedback'}]};
 const historicalPacket={...packet,feedback:[...packet.feedback,historicalPeer]};
 delete historicalPacket.peerFeedbackOmitted;
 const packetKey=and(eq(schema.packets.companyId,company),eq(schema.packets.id,packet.id));
 await db.update(schema.packets).set({data:historicalPacket}).where(packetKey);
 const readStoredPacket=async()=>(await db.select({data:schema.packets.data}).from(schema.packets).where(packetKey))[0].data;
 assert.deepEqual((await readStoredPacket()).feedback.find(f=>f.type==='peer'),historicalPeer);
 const recipientView=await snapshot(cookies.alex);
 assert.deepEqual(recipientView.nominations,[approvedNomination]);
 const releasedPacket:Packet|undefined=recipientView.packets.find((item:Packet)=>item.id===packet.id);
 assert.ok(releasedPacket);
 assert.ok(!releasedPacket.feedback.some(f=>f.type==='peer'));
 assert.equal(releasedPacket.peerFeedbackOmitted,true);
 const managerReleasedPacket:Packet|undefined=(await snapshot(cookies.manager)).packets.find((item:Packet)=>item.id===packet.id);
 assert.ok(managerReleasedPacket);
 assert.ok(!managerReleasedPacket.feedback.some(f=>f.type==='peer'));
 assert.equal(managerReleasedPacket.peerFeedbackOmitted,true);
 assert.deepEqual(await readStoredPacket(),historicalPacket);
 const hrView=await snapshot(hrCookie);
 const hrPeer=hrView.submittedFeedback.find((item:Assignment)=>item.cycleId===cycle.id&&item.subjectId===packet.subjectId&&item.type==='peer');
 assert.equal(hrPeer?.authorId,person('blair').id);
 assert.equal(hrPeer?.authorName,person('blair').name);
 await command(actors.alex,'acknowledge',{id:packet.id});await command(actors.alex,'acknowledge',{id:packet.id});assert.equal((await state()).acknowledgments.length,1);
 await fail(()=>command(hr,'release',releaseArgs),'PACKET_VERSION_CONFLICT');
 live=(await state()).cycles[0];const named=structuredClone(live.policy);named.peer.disclose=true;
 await command(hr,'cycle.update',{id:cycle.id,revision:live.revision,policy:named});
 const beforeStale=await state();
 const rejectedRelease=await postWorkspace(req('/api/workspace',hrCookie,{command:'release',...releaseArgs,expectedVersion:1,confirmPeerOmission:true}));
 assert.equal(rejectedRelease.status,409);
 assert.equal((await rejectedRelease.json()).error,'REVISION_CONFLICT');
 const afterStale=await state();
 assert.deepEqual(afterStale.packets,beforeStale.packets);
 assert.deepEqual(afterStale.notices,beforeStale.notices);
 const namedPacket=await command<Packet>(hr,'release',{...releaseArgs,cycleRevision:afterStale.cycles[0].revision,expectedVersion:1});
 const [namedFeedback]=namedPacket.feedback.filter(f=>f.type==='peer');
 assert.equal(namedFeedback.authorName,person('blair').name);
 const history=(await snapshot(cookies.alex)).packets as Packet[];
 assert.equal(history.length,2);
 assert.ok(history.find(row=>row.id===packet.id)?.peerFeedbackOmitted);
 assert.equal(history.find(row=>row.id===namedPacket.id)?.feedback.find(f=>f.type==='peer')?.authorName,person('blair').name);
 live=(await state()).cycles[0];const tighten=structuredClone(live.policy);tighten.manager.disclose=false;await command(hr,'cycle.update',{id:live.id,revision:live.revision,policy:tighten});assert.ok((await snapshot(cookies.alex)).packets.every((p:any)=>p.feedback.filter((f:any)=>f.type==='manager').every((f:any)=>!f.authorName)));assert.ok((await state()).packets[0].feedback.find(f=>f.type==='manager')?.authorName);
 await command(manager,'action',{subjectId:person('alex').id,ownerId:person('alex').id,title:'Develop facilitation',due:at(10),notes:'Practice next week',progress:'planned'});let action=(await state()).actions[0];
 await command(actors.alex,'action',{...action,progress:'in_progress'});await fail(async()=>command(actors.alex,'action',{...action,progress:'complete'}),'REVISION_CONFLICT');
 await fail(async()=>command(actors.alex,'action',{subjectId:person('alex').id,ownerId:person('blair').id,title:'Invalid',due:at(1),notes:'',progress:'planned'}),'INVALID_OWNER');
 const choices=(await snapshot(cookies.alex)).actionChoices[0];assert.deepEqual(new Set(choices.owners.map((x:any)=>x.id)),new Set([person('alex').id,person('manager').id]));assert.equal((await snapshot(cookies.blair)).actions.length,0);
 console.log('PASS 5–6: summary/calibration before-after audit, original rating, release dates/versions, acknowledgment, scoped actions and valid owner choices');

 live=(await state()).cycles[0];await command(hr,'cycle.status',{id:cycle.id,revision:live.revision,status:'closed',reason:'End acceptance cycle'});
 const mutations:[string,Record<string,unknown>,Actor][]=[['cycle.update',{id:cycle.id,revision:live.revision+1,reviewDue:at(10)},hr],['release',{cycleId:cycle.id,subjectId:person('alex').id},hr],['generate',{id:cycle.id},hr],['review.reopen',{id:a.id,revision:0,reason:'Blocked'},hr],['calibrate',{id:summary.id,rating:3,revision:summary.revision,reason:'Blocked'},hr],['summary',{cycleId:cycle.id,subjectId:person('alex').id},manager],['nominate',{cycleId:cycle.id,authorId:person('blair').id},actors.alex],['nomination.decide',{id:nomination.id,approve:true},manager],['review.save',{id:a.id,revision:0,answers:{}},actors.alex],['acknowledge',{id:packet.id},actors.alex]];
 for(const [name,input,actor] of mutations)await fail(async()=>command(actor,name,input),'CYCLE_LOCKED');
 await fail(async()=>command(hr,'cycle.status',{id:cycle.id,revision:live.revision+1,status:'archived'}),'REASON_REQUIRED');await command(hr,'cycle.status',{id:cycle.id,revision:live.revision+1,status:'archived',reason:'Test lifecycle transition'});await fail(async()=>command(hr,'cycle.status',{id:cycle.id,revision:live.revision+2,status:'open'}),'RESTORE_STATUS_REQUIRED');
 await command(hr,'cycle.status',{id:cycle.id,revision:live.revision+2,status:'closed',reason:'Test lifecycle transition'});await fail(async()=>command(hr,'cycle.status',{id:cycle.id,revision:live.revision+3,status:'open'}),'REASON_REQUIRED');await fail(async()=>command(hr,'cycle.status',{id:cycle.id,revision:live.revision+3,status:'open',reason:'  '}),'REASON_REQUIRED');await command(hr,'cycle.status',{id:cycle.id,revision:live.revision+3,status:'open',reason:'Follow-up correction'});assert.equal((await state()).packets.length,2);

 const upwardCycle=await command<Cycle>(hr,'cycle',{name:'Manager feedback cycle',start:at(-1),nominationDue:at(1),reviewDue:at(2),releaseDate:at(3),
   participantIds:[manager.personId,actors.alex.personId],templateIds:templates.map(t=>t.id)});
 const managerReviews=(await state()).assignments.filter(a=>a.cycleId===upwardCycle.id&&a.subjectId===manager.personId);
 const upward=managerReviews.find(a=>a.type==='upward');
 assert.ok(upward);
 const upwardText='Weekly planning notes make handoffs smoother.';
 for(const review of managerReviews){
   await command(review.type==='upward'?actors.alex:manager,'review.submit',{id:review.id,revision:review.revision,
     answers:{[review.questions[0].id]:review.type==='upward'?upwardText:'Reviewed the planning process.'}});
 }
 const hrSummaryFeedback:Pick<Packet,'cycleId'|'subjectId'|'feedback'>[]=(await snapshot(hrCookie)).feedback;
 assert.deepEqual(hrSummaryFeedback.find(f=>f.cycleId===upwardCycle.id&&f.subjectId===manager.personId)?.feedback.find(f=>f.type==='upward'),
   {type:'upward',answers:[{question:upward.questions[0].text,value:upwardText}]});
 const upwardSummary=await command<Summary>(hr,'summary',{cycleId:upwardCycle.id,subjectId:manager.personId,text:'Planning summary',rating:4,revision:0});
 clock=Date.parse(upwardCycle.releaseDate)+1;
 const upwardRelease={cycleId:upwardCycle.id,subjectId:manager.personId,revision:upwardSummary.revision};
 const hiddenPacket=await command<Packet>(hr,'release',{...upwardRelease,cycleRevision:0,expectedVersion:0});
 assert.ok(!hiddenPacket.feedback.some(f=>f.type==='upward'));
 const hiddenView=await snapshot(cookies.manager);
 assert.ok(hiddenView.packets.some((p:Packet)=>p.id===hiddenPacket.id));
 assert.ok(!JSON.stringify(hiddenView).includes(upwardText));
 const hrUpward=(await snapshot(hrCookie)).submittedFeedback.find((a:Assignment)=>a.id===upward.id);
 assert.equal(hrUpward?.authorName,person('alex').name);
 assert.equal(hrUpward?.answers[upward.questions[0].id],upwardText);

 const namedUpwardPolicy={...upwardCycle.policy,upward:{include:true,disclose:true}};
 await command(hr,'cycle.update',{id:upwardCycle.id,revision:0,policy:namedUpwardPolicy});
 const namedUpwardPacket=await command<Packet>(hr,'release',{...upwardRelease,cycleRevision:1,expectedVersion:1});
 const managerPacket:Packet|undefined=(await snapshot(cookies.manager)).packets.find((p:Packet)=>p.id===namedUpwardPacket.id);
 assert.deepEqual(managerPacket?.feedback.find(f=>f.type==='upward'),{type:'upward',authorName:person('alex').name,
   answers:[{question:upward.questions[0].text,value:upwardText}]});
 await command(hr,'cycle.update',{id:upwardCycle.id,revision:1,policy:upwardCycle.policy});
 const tightenedView=await snapshot(cookies.manager);
 const existingPacket:Packet|undefined=tightenedView.packets.find((p:Packet)=>p.id===namedUpwardPacket.id);
 assert.ok(existingPacket);
 assert.equal(existingPacket.peerFeedbackOmitted,undefined);
 assert.ok(!JSON.stringify(tightenedView).includes(upwardText));

 const optionalUpward=await command<Template>(hr,'template',{name:'Optional upward feedback',role:'all',type:'upward',
   questions:[{text:'What should the manager keep doing?',kind:'written',required:false}]});
 const twoReportCycle=await command<Cycle>(hr,'cycle',{name:'Two-report feedback cycle',start:at(-1),nominationDue:at(1),reviewDue:at(2),releaseDate:at(2),
   participantIds:[manager.personId,actors.alex.personId,actors.blair.personId],templateIds:[...templates.filter(t=>t.type!=='upward').map(t=>t.id),optionalUpward.id]});
 const twoReportReviews=(await state()).assignments.filter(a=>a.cycleId===twoReportCycle.id&&a.subjectId===manager.personId);
 const firstUpward=twoReportReviews.find(a=>a.type==='upward'&&a.authorId===actors.alex.personId);
 const blankUpward=twoReportReviews.find(a=>a.type==='upward'&&a.authorId===actors.blair.personId);
 const selfReview=twoReportReviews.find(a=>a.type==='self');
 assert.ok(firstUpward&&blankUpward&&selfReview);
 const firstAnswer={question:firstUpward.questions[0].text,value:'Weekly planning makes priorities clear.'};
 const secondAnswer={question:blankUpward.questions[0].text,value:'Written decisions help the team follow through.'};
 await command(manager,'review.submit',{id:selfReview.id,revision:selfReview.revision,answers:{[selfReview.questions[0].id]:'Planning reflection'}});
 await command(actors.alex,'review.submit',{id:firstUpward.id,revision:firstUpward.revision,answers:{[firstUpward.questions[0].id]:firstAnswer.value}});
 const blankSubmission=await command<{revision:number}>(actors.blair,'review.submit',{id:blankUpward.id,revision:blankUpward.revision,answers:{}});
 const twoReportSummary=await command<Summary>(hr,'summary',{cycleId:twoReportCycle.id,subjectId:manager.personId,text:'Team planning summary',rating:4,revision:0});
 const twoReportRelease={cycleId:twoReportCycle.id,subjectId:manager.personId,revision:twoReportSummary.revision};
 clock=Date.parse(twoReportCycle.releaseDate);
 const singleContributionPacket=await command<Packet>(hr,'release',{...twoReportRelease,cycleRevision:0,expectedVersion:0});
 assert.ok(!singleContributionPacket.feedback.some(f=>f.type==='upward'));
 const singleContributionView=await snapshot(cookies.manager);
 assert.ok(singleContributionView.packets.some((p:Packet)=>p.id===singleContributionPacket.id));
 assert.ok(!JSON.stringify(singleContributionView).includes(firstAnswer.value));

 await command(hr,'cycle.update',{id:twoReportCycle.id,revision:0,policy:namedUpwardPolicy});
 const namedSingleContribution=await command<Packet>(hr,'release',{...twoReportRelease,cycleRevision:1,expectedVersion:1});
 assert.deepEqual(namedSingleContribution.feedback.find(f=>f.type==='upward'&&f.authorName===person('alex').name)?.answers,[firstAnswer]);
 assert.deepEqual(namedSingleContribution.feedback.find(f=>f.type==='upward'&&f.authorName===person('blair').name)?.answers,[]);
 await command(hr,'cycle.update',{id:twoReportCycle.id,revision:1,policy:twoReportCycle.policy});
 await command(hr,'review.reopen',{id:blankUpward.id,revision:blankSubmission.revision,reason:'Complete optional feedback'});
 await command(actors.blair,'review.submit',{id:blankUpward.id,revision:blankSubmission.revision+1,answers:{[blankUpward.questions[0].id]:secondAnswer.value}});
 const twoContributionPacket=await command<Packet>(hr,'release',{...twoReportRelease,cycleRevision:2,expectedVersion:2});
 const expectedUpward=[firstAnswer,secondAnswer].map(answer=>({type:'upward',answers:[answer]}));
 assert.deepEqual(new Set(twoContributionPacket.feedback.filter(f=>f.type==='upward')),new Set(expectedUpward));
 const twoReportHistory:Packet[]=(await snapshot(cookies.manager)).packets;
 const historicalSingle=twoReportHistory.find(p=>p.id===namedSingleContribution.id);
 const projectedPair=twoReportHistory.find(p=>p.id===twoContributionPacket.id);
 assert.ok(historicalSingle&&projectedPair);
 assert.ok(!historicalSingle.feedback.some(f=>f.type==='upward'));
 assert.deepEqual(new Set(projectedPair.feedback.filter(f=>f.type==='upward')),new Set(expectedUpward));

 const alexBeforeRename=(await state()).people.find(p=>p.id===actors.alex.personId)!;
 const sharedName=person('blair').name;
 await command(hr,'person.update',{...alexBeforeRename,name:sharedName,revision:alexBeforeRename.revision||0});
 await command(hr,'cycle.update',{id:twoReportCycle.id,revision:2,policy:namedUpwardPolicy});
 const sameNamePacket=await command<Packet>(hr,'release',{...twoReportRelease,cycleRevision:3,expectedVersion:3});
 assert.deepEqual(new Set(sameNamePacket.feedback.filter(f=>f.type==='upward')),
   new Set(expectedUpward.map(f=>({...f,authorName:sharedName}))));
 await command(hr,'cycle.update',{id:twoReportCycle.id,revision:3,policy:twoReportCycle.policy});
 const tightenedPairHistory:Packet[]=(await snapshot(cookies.manager)).packets;
 const tightenedPair=tightenedPairHistory.find(p=>p.id===sameNamePacket.id);
 assert.ok(tightenedPair);
 assert.deepEqual(new Set(tightenedPair.feedback.filter(f=>f.type==='upward')),new Set(expectedUpward));

 const drew=(await state()).people.find(p=>p.id===person('drew').id)!;
 const edits=await Promise.allSettled([command(hr,'person.update',{...drew,name:'Drew first',revision:drew.revision||0}),command(hr,'person.update',{...drew,name:'Drew second',revision:drew.revision||0})]);assert.equal(edits.filter(x=>x.status==='fulfilled').length,1);assert.ok(edits.some(x=>x.status==='rejected'&&x.reason.message==='REVISION_CONFLICT'));

 const supervisorPerson=(await state()).people.find(p=>p.id===drew.id)!;
 await command(hr,'person.update',{...supervisorPerson,role:'manager',managerId:null,revision:supervisorPerson.revision||0});
 const supervisorCookie=await login({company,email:supervisorPerson.email,password});
 const supervisor=await actorFromToken(supervisorCookie);
 const managerPerson=(await state()).people.find(p=>p.id===manager.personId)!;
 await command(hr,'person.update',{...managerPerson,managerId:supervisor.personId,revision:managerPerson.revision||0});
 cookies.manager=await login({company,email:managerPerson.email,password});
 const reportingManager=await actorFromToken(cookies.manager);
 const transferCycle=await command<Cycle>(hr,'cycle',{name:'Three-report feedback cycle',start:at(-2),nominationDue:at(-1),reviewDue:at(0),releaseDate:at(0),
   participantIds:[supervisor.personId,manager.personId,actors.alex.personId,actors.blair.personId,actors.casey.personId],
   templateIds:[...templates.filter(t=>t.type!=='upward').map(t=>t.id),optionalUpward.id]});
 const transferReviews=(await state()).assignments.filter(a=>a.cycleId===transferCycle.id&&a.subjectId===manager.personId);
 const transferSubmissions=[
   {actor:actors.alex,type:'upward',value:'The weekly handoff gives me time to prepare.'},
   {actor:actors.blair,type:'upward',value:'Project notes make decisions easier to find.'},
   {actor:actors.casey,type:'upward',value:''},
   {actor:reportingManager,type:'self',value:'I kept the planning notes current.'},
   {actor:supervisor,type:'manager',value:'The team completed the planning work.'},
 ] as const;
 assert.equal(transferReviews.length,transferSubmissions.length);
 const transferUpward:Packet['feedback']=[];
 for(const {actor,type,value} of transferSubmissions){
   const review=transferReviews.find(a=>a.authorId===actor.personId&&a.type===type);
   assert.ok(review);
   const question=review.questions[0];
   await command(actor,'review.submit',{id:review.id,revision:review.revision,answers:value?{[question.id]:value}:{}});
   if(type==='upward')transferUpward.push({type,answers:value?[{question:question.text,value}]:[]});
 }
 const transferSummary=await command<Summary>(hr,'summary',{cycleId:transferCycle.id,subjectId:manager.personId,text:'Three-report planning summary',rating:4,revision:0});
 const threeReportRelease={cycleId:transferCycle.id,subjectId:manager.personId,revision:transferSummary.revision,cycleRevision:0};
 const preTransferPacket=await command<Packet>(hr,'release',{...threeReportRelease,expectedVersion:0});
 const projectedUpward=(feedback:Packet['feedback'])=>new Set(feedback.filter(f=>f.type==='upward'));
 assert.deepEqual(projectedUpward(preTransferPacket.feedback),new Set(transferUpward));
 const storedTransferPacket=(await state()).packets.find(p=>p.id===preTransferPacket.id);
 assert.ok(storedTransferPacket);
 assert.deepEqual(new Set(storedTransferPacket.feedback.filter(f=>f.type==='upward').map(f=>f.contributorId)),
   new Set([actors.alex.personId,actors.blair.personId,actors.casey.personId]));
 const legacyTransferPacket={...preTransferPacket,id:crypto.randomUUID(),version:2};
 await db.insert(schema.packets).values({companyId:company,id:legacyTransferPacket.id,data:legacyTransferPacket});
 const supervisorReview=async()=>{
   const view=await snapshot(supervisorCookie);
   const live=view.feedback.find((row:Pick<Packet,'cycleId'|'subjectId'|'feedback'>)=>row.cycleId===transferCycle.id&&row.subjectId===manager.personId);
   assert.ok(live);
   return live.feedback as Packet['feedback'];
 };
 const packetFeedback=async(cookie:string,packetId:string)=>{
   const packet=(await snapshot(cookie)).packets.find((p:Packet)=>p.id===packetId);
   assert.ok(packet);
   return packet.feedback as Packet['feedback'];
 };
 assert.deepEqual(projectedUpward(await supervisorReview()),new Set(transferUpward));
 assert.deepEqual(projectedUpward(await packetFeedback(cookies.manager,preTransferPacket.id)),new Set(transferUpward));
 assert.deepEqual(projectedUpward(await packetFeedback(hrCookie,preTransferPacket.id)),new Set(transferUpward));
 assert.equal(projectedUpward(await packetFeedback(cookies.manager,legacyTransferPacket.id)).size,0);
 const transferBackup=await getBackup(req('/api/backup',hrCookie));
 assert.equal(transferBackup.status,200);
 const exportedTransferPacket=(await transferBackup.json()).data.packets.find((p:Packet)=>p.id===preTransferPacket.id);
 assert.ok(exportedTransferPacket);
 assert.deepEqual(projectedUpward(exportedTransferPacket.feedback),new Set(transferUpward));

 const alexCurrent=(await state()).people.find(p=>p.id===person('alex').id)!;await command(hr,'person.update',{...alexCurrent,managerId:null,revision:alexCurrent.revision||0});assert.ok(!(await snapshot(cookies.manager)).packets.some((x:any)=>x.subjectId===person('alex').id));assert.equal((await state()).cycles[0].roster.find(r=>r.id===person('alex').id)!.managerId,person('manager').id);
 assert.equal(projectedUpward(await supervisorReview()).size,0);
 for(const cookie of [cookies.manager,supervisorCookie])assert.equal(projectedUpward(await packetFeedback(cookie,preTransferPacket.id)).size,0);
 const postTransferResponse=await postWorkspace(req('/api/workspace',hrCookie,{command:'release',...threeReportRelease,expectedVersion:2}));
 assert.equal(postTransferResponse.status,200);
 const postTransferPacket:Packet=await postTransferResponse.json();
 assert.equal(projectedUpward(postTransferPacket.feedback).size,0);
 assert.equal(projectedUpward(await packetFeedback(cookies.manager,postTransferPacket.id)).size,0);
 const transferHrView=await snapshot(hrCookie);
 for(const {actor,type,value} of transferSubmissions.filter(row=>row.type==='upward'&&row.value)){
   const review=transferReviews.find(a=>a.authorId===actor.personId&&a.type===type)!;
   const submitted=transferHrView.submittedFeedback.find((a:Assignment)=>a.id===review.id);
   assert.equal(submitted?.answers[review.questions[0].id],value);
 }
 const transferredHistory:Packet[]=(await snapshot(cookies.manager)).packets;
 const packetAfterTransfer=transferredHistory.find(p=>p.id===twoContributionPacket.id);
 assert.ok(packetAfterTransfer);
 assert.ok(!packetAfterTransfer.feedback.some(f=>f.type==='upward'));
 const transferRelease=await postWorkspace(req('/api/workspace',hrCookie,{command:'release',...twoReportRelease,cycleRevision:4,expectedVersion:4}));
 assert.equal(transferRelease.status,200);
 const releasedDuringTransfer:Packet=await transferRelease.json();
 assert.ok(!releasedDuringTransfer.feedback.some(f=>f.type==='upward'));
 const historyDuringTransfer:Packet[]=(await snapshot(cookies.manager)).packets;
 const hiddenDuringTransfer=historyDuringTransfer.find(p=>p.id===releasedDuringTransfer.id);
 assert.ok(hiddenDuringTransfer);
 assert.ok(!hiddenDuringTransfer.feedback.some(f=>f.type==='upward'));

 const transferredAlex=(await state()).people.find(p=>p.id===actors.alex.personId)!;
 await command(hr,'person.update',{...transferredAlex,name:alexBeforeRename.name,managerId:manager.personId,revision:transferredAlex.revision||0});
 const restoredHistory:Packet[]=(await snapshot(cookies.manager)).packets;
 const restoredPacket=restoredHistory.find(p=>p.id===releasedDuringTransfer.id);
 assert.ok(restoredPacket);
 assert.equal(restoredPacket.version,releasedDuringTransfer.version);
 assert.deepEqual(new Set(restoredPacket.feedback.filter(f=>f.type==='upward')),new Set(expectedUpward));
 const deactivated=(await state()).people.find(p=>p.id===person('blair').id)!;await command(hr,'person.update',{...deactivated,active:false,revision:deactivated.revision||0});assert.equal((await getWorkspace(req('/api/workspace',cookies.blair))).status,401);assert.ok((await state()).assignments.some(a=>a.authorId===deactivated.id));
 await fail(async()=>command(hr,'person.update',{...(await state()).people.find(x=>x.id===hr.personId),active:false,revision:0}),'PEOPLE_VALIDATION_FAILED');
 await logout(actors.casey);assert.equal((await getWorkspace(req('/api/workspace',cookies.casey))).status,401);
 console.log('PASS 9–10: complete closed-cycle mutation matrix, audited status transitions, archive/restore history, concurrent HR edits, manager transfers and deactivation preserve reviews');

 // Dedicated near-deadline cycle to exercise reminder dedupe and revalidation.
 clock=dateNow();const currentPeople=(await state()).people.filter(x=>x.active);const reminderCycle=await command<Cycle>(hr,'cycle',{name:'Reminder cycle',start:at(-1),nominationDue:at(1),reviewDue:at(2),releaseDate:at(3),participantIds:currentPeople.map(p=>p.id),templateIds:templates.map(t=>t.id)});
 await runOutbox(disabledMail);assert.ok((await state()).notices.some(n=>n.status==='disabled'&&n.diagnostic==='not delivered / provider not configured'));assert.ok(!(await state()).notices.some(n=>n.status==='sent'));
 assert.equal((await snapshot(hrCookie)).mailEnabled,false);assert.ok((await snapshot(hrCookie)).outbox.length>0);assert.equal((await snapshot(cookies.manager)).outbox.length,0);
 process.env.AWS_REGION='us-east-1';process.env.NEANDER_EMAIL_FROM='reflect@sender.test';process.env.AWS_SES_CONFIGURATION_SET='reflect-native';
 const sample={to:'recipient@receiver.test',...renderEmail({kind:'invite',url:'https://reflect.example.test/login?token=fictional&kind=invite',company:'Pine Workshop'}),idempotencyKey:'stable-key'};
 await configuredMail(async command=>{
   assert.equal(command.input.FromEmailAddress,'reflect@sender.test');
   assert.equal(command.input.ConfigurationSetName,'reflect-native');
   assert.deepEqual(command.input.Destination?.ToAddresses,[sample.to]);
   assert.equal(command.input.Content?.Simple?.Body?.Text?.Data,sample.text);
   assert.equal(command.input.Content?.Simple?.Body?.Html?.Data,sample.html);
   return {MessageId:'fixture-message'};
 }).send(sample);
 // Both new and existing demo seed addresses are login IDs, not deliverable mailboxes.
 const destinations: string[][] = [];
 const provider = configuredMail(async command => {
   destinations.push(command.input.Destination?.ToAddresses ?? []);
   return {MessageId:'fixture-message'};
 });
 for (const to of ['casey@reflect.test', 'CASEY@REFLECT.TEST', 'casey@lattice.test', 'CASEY@LATTICE.TEST', 'casey@reflect.test.example.com', 'casey@lattice.test.example.com']) {
   await provider.send({...sample, to});
 }
 assert.deepEqual(destinations, [
   ['success@simulator.amazonses.com'],
   ['success@simulator.amazonses.com'],
   ['success@simulator.amazonses.com'],
   ['success@simulator.amazonses.com'],
   ['casey@reflect.test.example.com'],
   ['casey@lattice.test.example.com'],
 ]);
 const errorStatus=(status:number)=>async()=>{throw Object.assign(new Error('SES fixture response'),{$metadata:{httpStatusCode:status}});};
 for (const [http,diagnostic] of [[429,'DELIVERY_REJECTED'],[403,'DELIVERY_DENIED'],[500,'DELIVERY_UNCERTAIN']] as const) {
   await assert.rejects(configuredMail(errorStatus(http)).send(sample),new RegExp(diagnostic));
 }
 await assert.rejects(configuredMail(async()=>({})).send(sample),/DELIVERY_UNCERTAIN/);
 const sent:Mail[]=[];const good:MailProvider={enabled:true,send:async mail=>{sent.push(mail);}};
 const beforeDispatch=(await state()).assignments.find(a=>a.cycleId===reminderCycle.id&&a.authorId===hr.personId&&a.type==='self')!;await command(hr,'review.submit',{id:beforeDispatch.id,revision:0,answers:{[beforeDispatch.questions[0].id]:'Submitted before dispatch'}});assert.ok((await state()).notices.filter(n=>n.assignmentId===beforeDispatch.id).length>=2);assert.ok((await state()).notices.filter(n=>n.assignmentId===beforeDispatch.id).every(n=>n.status==='stale'));assert.ok(!(await snapshot(hrCookie)).notices.some((n:any)=>n.href.includes(beforeDispatch.id)));
 const priorAttempt=await transaction(company,s=>{
   const notice=s.notices.find(n=>n.kind==='reminder'&&n.status==='disabled')!;
   assert.ok(notice);
   Object.assign(notice,{attempts:1,status:'failed',diagnostic:'DELIVERY_REJECTED',nextAttempt:at(30)});
   delete notice.emailFormat;
   return structuredClone(notice);
 });
 const rejection:MailProvider={enabled:true,send:async()=>{throw new DeliveryError(true);}};
 await runOutbox(rejection);const failed=(await state()).notices.find(n=>n.status==='failed'&&n.diagnostic==='DELIVERY_REJECTED'&&n.emailFormat===2)!;assert.ok(failed);await command(hr,'outbox.retry',{id:failed.id});
 await command(hr,'outbox.retry',{id:priorAttempt.id});
 await Promise.all([runOutbox(good),runOutbox(good)]);assert.equal(new Set(sent.map(m=>m.idempotencyKey)).size,sent.length);
 const legacy=sent.find(m=>m.idempotencyKey===company+':'+priorAttempt.key)!;
 assert.deepEqual(legacy,{to:(await state()).people.find(p=>p.id===priorAttempt.recipientId)!.email,
   ...renderEmail({kind:priorAttempt.kind,url:process.env.APP_ORIGIN+priorAttempt.href,company:'Workflow company',format:1}),
   idempotencyKey:company+':'+priorAttempt.key});
 assert.match(sent.find(m=>m.idempotencyKey===company+':'+failed.key)!.html,/data-email-preheader/);
 const sentCount=sent.length;await runOutbox(good);assert.equal(sent.length,sentCount);
 let rState=await state();assert.ok(!sent.some(n=>n.idempotencyKey.includes(beforeDispatch.id)));
 // Persist a claimed notice to simulate a process crash, and prove it is not automatically resent.
 await transaction(company,s=>{s.notices.push({id:'crashed-delivery',recipientId:hr.personId,kind:'release',key:'crashed-key',href:'/',status:'claimed',claim:'old',claimedAt:new Date(clock-180000).toISOString(),attempts:1,nextAttempt:at(-1),read:false});});
 await runOutbox(good);assert.equal((await state()).notices.find(n=>n.id==='crashed-delivery')!.diagnostic,'DELIVERY_UNCERTAIN');await fail(async()=>command(hr,'outbox.retry',{id:'crashed-delivery'}),'RETRY_NOT_SAFE');
 assert.equal((await jobs(req('/api/jobs',undefined,{}))).status,403);
 const job=(proof:string)=>new NextRequest('http://127.0.0.1:3000/api/jobs',{method:'POST',headers:{authorization:`Bearer ${proof}`}});
 assert.equal((await jobs(job(process.env.SCHEDULER_SECRET!))).status,403);
 delete process.env.NEANDER_EMAIL_FROM;

 const expiredThrottleKey=digest('expired-throttle-fixture');
 await db.insert(schema.throttles).values({key:expiredThrottleKey,count:1,expires:new Date(0)});

 assert.equal((await jobs(job(outboxProof()!))).status,200);
 const activeKeys=await throttleKeys();
 assert.ok(activeKeys.includes(admissionKey));
 assert.ok(!activeKeys.includes(expiredThrottleKey));
 const closedBeforeDispatch=await command<Cycle>(hr,'cycle',{name:'Close before dispatch',start:at(-1),nominationDue:at(1),reviewDue:at(2),releaseDate:at(3),participantIds:currentPeople.map(p=>p.id),templateIds:templates.map(t=>t.id)});await runOutbox(disabledMail);await command(hr,'cycle.status',{id:closedBeforeDispatch.id,revision:0,status:'closed',reason:'Test lifecycle transition'});const beforeClosedSend=sent.length;await runOutbox(good);assert.equal(sent.length,beforeClosedSend);assert.ok((await state()).notices.filter(n=>n.cycleId===closedBeforeDispatch.id).every(n=>n.status==='stale'));
 rState=await state();const rc=rState.cycles.find(c=>c.id===reminderCycle.id)!;await command(hr,'cycle.status',{id:rc.id,revision:rc.revision,status:'closed',reason:'Test lifecycle transition'});await runOutbox(good);assert.ok((await state()).notices.filter(n=>n.cycleId===rc.id).every(n=>n.status==='sent'||n.status==='stale'));
 console.log('PASS 7: native SES command and conservative failures, missing-provider diagnostics, retry/backoff, parallel dedupe, stale submission/closure and protected job endpoint; no external sends');

 const before=await state();const backup=await client.dumpDataDir('gzip');await writeFile(join(folder,'backup.tar.gz'),Buffer.from(await backup.arrayBuffer()));await client.close();
 client=new PGlite(join(folder,'source'));db=drizzle(client,{schema});setTestDb(db as unknown as Database);assert.deepEqual(await state(),before);
 const restored=new PGlite({dataDir:join(folder,'restored'),loadDataDir:backup});const restoredDb=drizzle(restored,{schema});assert.deepEqual(await loadState(restoredDb as unknown as Database,company),before);assert.equal((await loadState(restoredDb as unknown as Database,other)).people.length,1);
 setTestDb(restoredDb as unknown as Database);assert.equal((await snapshot(otherCookie)).packets.length,0);assert.equal((await getExport(req('/api/export',cookies.manager))).status,200);
 await restored.close();setTestDb(db as unknown as Database);console.log('PASS 10: disk restart and independent full database backup/export/restore preserve state, versions, audits, sessions and company isolation');
 console.log('ALL TEN REQUIREMENT WORKFLOW GROUPS PASSED (direct handlers and real disk-backed PGlite; no browser or hosted claims)');
 }finally{Date.now=dateNow;globalThis.fetch=fetchBefore;await client.close();await rm(folder,{recursive:true,force:true});}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
