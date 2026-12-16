import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { NextRequest } from 'next/server';
import * as schema from '../server/schema';
import { setTestDb, loadState, persistState, type Database } from '../server/db';
import { useIdentityFixture } from './support/identity';
import { setup } from '../server/auth';
import { operation } from '../server/service';
import { actorFromToken, newSession } from '../server/session';
import { restoreExport, type CompanyExport } from '../server/backup';
import { emptyState, type Cycle, type Packet, type Person } from '../server/model';
import type { workspace } from '../server/policy';
import { GET as getBackup } from '../app/api/backup/route';
import { GET as getWorkspace } from '../app/api/workspace/route';

test('HR company export restores into an empty database without secrets', async()=>{
 useIdentityFixture();
 process.env.APP_ENV='synthetic';process.env.APP_ORIGIN='http://127.0.0.1:3000';process.env.AUTH_TOKEN_KEY='synthetic-token-key-for-tests-32-chars';process.env.SCHEDULER_SECRET='synthetic-scheduler-for-tests-32-chars';delete process.env.DATABASE_URL;
 const folder=await mkdtemp(join(tmpdir(),'lattice-backup-'));
 const source=new PGlite(join(folder,'source'));const db=drizzle(source,{schema});await migrate(db,{migrationsFolder:'drizzle'});setTestDb(db as unknown as Database);
 try{
  const cookie=await setup({code:'fictional-publisher-link',company:'backup-co',companyName:'Backup Co',email:'hr@backup.test',name:'HR Owner',password:'Synthetic-test-password!'});
  const actor=await actorFromToken(cookie);
  await operation(actor,'template',{name:'Self 2026',type:'self',role:'all',questions:[{kind:'written',text:'Results?',required:true}]});
  const res=await getBackup(new NextRequest('http://127.0.0.1:3000/api/backup',{headers:{origin:'http://127.0.0.1:3000',cookie:`lattice_session=${cookie}`}}));
  assert.equal(res.status,200);
  const text=await res.text();assert.ok(!text.includes('passwordHash')&&!text.includes('managedUid'),'identity bindings and legacy password hashes must not be exported');
  const dump=JSON.parse(text) as CompanyExport;
  assert.equal(dump.company.name,'Backup Co');assert.equal(dump.counts.people,1);assert.equal(dump.counts.templates,1);
  const before=await loadState(db as unknown as Database,'backup-co');
  assert.ok(before.audits.some(a=>a.action==='backup.exported'),'export is audited');
  const unauth=await getBackup(new NextRequest('http://127.0.0.1:3000/api/backup',{headers:{origin:'http://127.0.0.1:3000'}}));assert.equal(unauth.status,401);
  const target=new PGlite(join(folder,'target'));const tdb=drizzle(target,{schema});await migrate(tdb,{migrationsFolder:'drizzle'});
  const counts=await restoreExport(tdb as unknown as Database,dump);
  assert.deepEqual(counts,dump.counts);
  const restored=await loadState(tdb as unknown as Database,'backup-co');
  assert.equal(restored.people[0].email,'hr@backup.test');assert.equal(restored.people[0].passwordHash,'');
  assert.deepEqual(restored.templates,before.templates);assert.equal(restored.audits.length,dump.counts.audits);
  await assert.rejects(()=>restoreExport(tdb as unknown as Database,dump),/COMPANY_EXISTS/);
  await target.close();
 } finally { await source.close(); await rm(folder,{recursive:true,force:true}); }
});

test('anonymous upward feedback is gated at release and after recovery', async()=>{
 process.env.APP_ORIGIN='http://127.0.0.1:3000';
 const source=new PGlite(),target=new PGlite();
 const sourceDb=drizzle(source,{schema}),targetDb=drizzle(target,{schema});
 const db=sourceDb as unknown as Database,restoredDb=targetDb as unknown as Database;
 const companyId='upward-feedback-fixture';
 const state=emptyState();
 const person=(id:string,role:Person['role'],managerId:string|null=null):Person=>({
  id,name:id,email:`${id}@example.test`,role,managerId,team:'Fixture',title:'Fixture',active:true,passwordHash:'',authVersion:0,
 });
 const hr=person('hr','hr_admin'),supervisor=person('supervisor','manager');
 const manager=person('manager','manager',supervisor.id);
 const first=person('first-report','employee',manager.id),second=person('second-report','employee',manager.id);
 state.people=[hr,supervisor,manager,first,second];
 const date='2020-01-01T00:00:00.000Z';
 for(const [id,disclose,reports] of [
  ['singleton',false,[first]],['pair',false,[first,second]],['named',true,[first]],
 ] as const){
  const cycle:Cycle={id,name:id,status:'open',start:date,nominationDue:date,reviewDue:date,releaseDate:date,revision:0,templates:[],
   roster:[hr,supervisor,manager,...reports].map(({id,name,team,managerId,role})=>({id,name,team,managerId,role})),
   policy:{self:{include:true,disclose:true},manager:{include:true,disclose:true},peer:{include:true,disclose:false},upward:{include:true,disclose}},
  };
  state.cycles.push(cycle);
  for(const report of reports)state.assignments.push({
   id:randomUUID(),cycleId:id,subjectId:manager.id,authorId:report.id,type:'upward',status:'submitted',revision:1,
   questions:[{id:'example',text:'Example?',kind:'written',required:true}],answers:{example:`${id} feedback from ${report.id}`},
  });
  state.summaries.push({id:randomUUID(),cycleId:id,subjectId:manager.id,text:'Fixture summary',originalRating:3,rating:3,calibrationReason:'',revision:1});
 }
 const legacy:Packet={id:randomUUID(),cycleId:'singleton',subjectId:manager.id,version:1,releasedAt:date,summary:'Fixture summary',
  originalRating:3,rating:3,calibrationReason:'',feedback:[{type:'upward',answers:[{question:'Example?',value:'Legacy fixture feedback'}]}],
 };
 state.packets.push(legacy);
 const request=(path:string,cookie:string)=>new NextRequest(`http://127.0.0.1:3000${path}`,{
  headers:{origin:'http://127.0.0.1:3000',cookie:`lattice_session=${cookie}`},
 });
 const snapshot=async(cookie:string):Promise<ReturnType<typeof workspace>>=>{
  const response=await getWorkspace(request('/api/workspace',cookie));
  assert.equal(response.status,200);
  return await response.json();
 };
 const packetFeedback=(view:ReturnType<typeof workspace>,id:string)=>{
  const packet=view.packets.find(packet=>packet.id===id);
  assert.ok(packet);
  return packet.feedback;
 };
 const session=(database:Database,p:Person)=>newSession(database,{companyId,personId:p.id},p.authVersion);
 try{
  await migrate(sourceDb,{migrationsFolder:'drizzle'});
  await migrate(targetDb,{migrationsFolder:'drizzle'});
  await db.insert(schema.companies).values({id:companyId,name:'Feedback Fixture'});
  await persistState(db,companyId,emptyState(),state);
  setTestDb(db);
  const hrCookie=await session(db,hr),managerCookie=await session(db,manager),supervisorCookie=await session(db,supervisor);
  const actor=await actorFromToken(hrCookie);
  const release=async(cycleId:string,expectedVersion=0)=>await operation(actor,'release',{
   cycleId,cycleRevision:0,subjectId:manager.id,revision:1,expectedVersion,
  }) as Packet;
  const singleton=await release('singleton',1),pair=await release('pair'),named=await release('named');
  assert.deepEqual(singleton.feedback,[]);
  assert.equal(pair.feedback.length,2);
  assert.ok(pair.feedback.every(item=>item.type==='upward'&&!('authorName' in item)&&!('contributorId' in item)));
  assert.equal(named.feedback[0]?.authorName,first.name);
  const managerView=await snapshot(managerCookie);
  assert.deepEqual(packetFeedback(managerView,legacy.id),[]);
  assert.deepEqual(packetFeedback(managerView,singleton.id),[]);
  assert.deepEqual(packetFeedback(managerView,pair.id),pair.feedback);
  assert.deepEqual(packetFeedback(managerView,named.id),named.feedback);
  assert.ok(!JSON.stringify(managerView).includes('singleton feedback from'));
  const supervisorView=await snapshot(supervisorCookie);
  assert.deepEqual(supervisorView.feedback.find(row=>row.cycleId==='singleton'&&row.subjectId===manager.id)?.feedback,[]);
  const hrView=await snapshot(hrCookie);
  assert.equal(hrView.submittedFeedback.find(item=>item.cycleId==='singleton')?.answers.example,'singleton feedback from first-report');
  assert.deepEqual(packetFeedback(hrView,pair.id),pair.feedback);

  const backup=await getBackup(request('/api/backup',hrCookie));
  assert.equal(backup.status,200);
  await restoreExport(restoredDb,JSON.parse(await backup.text()) as CompanyExport);
  setTestDb(restoredDb);
  const restored=await loadState(restoredDb,companyId);
  const restoredManager=restored.people.find(p=>p.id===manager.id)!;
  const restoredCookie=await session(restoredDb,restoredManager);
  assert.deepEqual(packetFeedback(await snapshot(restoredCookie),pair.id),pair.feedback);
  const changed=structuredClone(restored);
  changed.people.find(p=>p.id===second.id)!.managerId=supervisor.id;
  await persistState(restoredDb,companyId,restored,changed);
  assert.deepEqual(packetFeedback(await snapshot(restoredCookie),pair.id),[]);
 }finally{
  await target.close();
  await source.close();
 }
});
