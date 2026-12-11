// Disposable verification infrastructure. The built app uses the normal provider SDKs.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, open, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { handler } from '../lambda/outbox.mjs';

const require = createRequire(import.meta.url);

async function listen(server: ReturnType<typeof createServer>) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return address.port;
}

async function sparePort() {
  const server = createServer();
  const port = await listen(server);
  await new Promise<void>(resolve => server.close(() => resolve()));
  return port;
}

export async function startAuthFixture(runtimeHost = '127.0.0.1', publisherEmail = 'hannah@pine.test') {
  const directory = await mkdtemp(join(tmpdir(), 'reflect-auth-'));
  const [authPort, hub, logging] = await Promise.all([sparePort(), sparePort(), sparePort()]);
  const projectId = 'demo-reflect-' + randomUUID().slice(0,8);
  const config = join(directory,'firebase.json');
  const logPath = join(directory,'auth.log');
  await writeFile(config,JSON.stringify({emulators:{
    auth:{host:'127.0.0.1',port:authPort},hub:{host:'127.0.0.1',port:hub},
    logging:{host:'127.0.0.1',port:logging},ui:{enabled:false},singleProjectMode:true,
  }}));
  const log = await open(logPath,'wx+',0o600);
  const processHandle = spawn(process.execPath,[
    require.resolve('firebase-tools/lib/bin/firebase.js'),'emulators:start','--only','auth','--project',projectId,'--config',config,
  ],{cwd:directory,env:{...process.env,CI:'true',FIREBASE_CLI_DISABLE_UPDATE_CHECK:'true'},stdio:['ignore',log.fd,log.fd]});
  const previous = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const publisher = createServer((request,response)=>{
    if(request.method!=='POST'||request.url!=='/cloud/auth/first-publisher'){response.writeHead(404).end();return;}
    response.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({email:publisherEmail}));
  });
  const publisherPort = await listen(publisher);
  const dispose = async () => {
    await new Promise<void>(resolve=>publisher.close(()=>resolve()));
    if (processHandle.exitCode === null) { processHandle.kill('SIGINT'); await once(processHandle,'exit'); }
    await log.close();
    await rm(directory,{recursive:true,force:true});
    if (previous === undefined) delete process.env.FIREBASE_AUTH_EMULATOR_HOST;
    else process.env.FIREBASE_AUTH_EMULATOR_HOST = previous;
  };
  let admin: App | undefined;
  try {
    const host = '127.0.0.1:' + authPort;
    let ready = false;
    for (let attempt=0;attempt<100;attempt++) {
      if (processHandle.exitCode !== null) {
        const buffer = Buffer.alloc(1800);
        const {size} = await log.stat();
        const {bytesRead} = await log.read(buffer,0,buffer.length,Math.max(0,size-buffer.length));
        throw new Error(buffer.toString('utf8',0,bytesRead));
      }
      try { if ((await fetch(`http://${host}/emulator/v1/projects/${projectId}/config`)).ok) { ready=true; break; } } catch {}
      await delay(200);
    }
    assert.ok(ready,'Official Firebase Auth emulator must start');
    process.env.FIREBASE_AUTH_EMULATOR_HOST=host;
    admin=initializeApp({projectId},projectId);
    const tenants=getAuth(admin).tenantManager();
    const tenant=await tenants.createTenant({displayName:'Reflect test tenant',emailSignInConfig:{enabled:true,passwordRequired:false}});
    return {
      environment:{
        NEANDER_AUTH_PROJECT_ID:projectId, NEANDER_AUTH_TENANT_ID:tenant.tenantId, NEANDER_AUTH_API_KEY:'fixture-public-api-key',
        FIREBASE_AUTH_EMULATOR_HOST:runtimeHost+':'+authPort,
        NEANDER_AUTH_FIRST_PUBLISHER_URL:`http://${runtimeHost}:${publisherPort}/cloud/auth/first-publisher`,
      },
      async publisherCode(email: string) {
        const response=await fetch(`http://${host}/emulator/v1/projects/${projectId}/tenants/${tenant.tenantId}/oobCodes`);
        assert.ok(response.ok);
        const {oobCodes}=await response.json() as {oobCodes:{email:string;requestType:string;oobCode:string}[]};
        return oobCodes.findLast(link=>link.email===email&&link.requestType==='EMAIL_SIGNIN')?.oobCode;
      },
      auth:tenants.authForTenant(tenant.tenantId),
      async close() { if (admin) await deleteApp(admin); await dispose(); },
    };
  } catch (error) {
    if (admin) await deleteApp(admin);
    await dispose();
    throw error;
  }
}

type Message = { Destination: { ToAddresses: string[] }; Content: { Simple: { Subject: {Data: string}; Body: {Text: {Data:string;Charset:string};Html: {Data:string;Charset:string}} } } };
type Schedule = { ScheduleExpression: string; State: string; Target: { Arn: string; RoleArn: string; Input: string } };

export async function startAwsFixture(runtimeHost = '127.0.0.1') {
  const inbox: Message[]=[];
  let schedule: Schedule | undefined;
  let writes=0;
  const server=createServer(async (request,response)=>{
    const parts: Buffer[]=[];
    for await (const part of request) parts.push(Buffer.from(part));
    const raw=Buffer.concat(parts).toString('utf8');
    const url=new URL(request.url ?? '/', 'http://fixture.invalid');
    const output=(status:number,value:unknown)=>{
      response.writeHead(status,{'content-type':'application/json'});
      response.end(JSON.stringify(value));
    };
    if (url.pathname==='/v2/email/outbound-emails' && request.method==='POST') {
      const mail=JSON.parse(raw);
      if (mail.FromEmailAddress!=='reflect@sender.test' || mail.ConfigurationSetName!=='reflect-fixture') {
        output(400,{message:'Wrong managed sender'}); return;
      }
      inbox.push(mail);
      output(200,{MessageId:'reflect-fixture-'+inbox.length}); return;
    }
    if (url.pathname==='/schedules/reflect-outbox') {
      if (request.method==='GET') {
        output(schedule?200:404,schedule ?? {__type:'ResourceNotFoundException',Message:'Missing'});return;
      }
      if (request.method==='POST' || request.method==='PUT') {
        schedule=JSON.parse(raw);writes++;
        output(200,{ScheduleArn:'arn:aws:scheduler:us-east-1:123456789012:schedule/reflect-fixture/reflect-outbox'});return;
      }
    }
    output(404,{message:'Unexpected native service request'});
  });
  const port=await listen(server);
  const appOrigin=process.env.APP_ORIGIN;
  return {
    inbox,
    get writes(){return writes;},
    environment:{
      AWS_ENDPOINT_URL:`http://${runtimeHost}:${port}`, AWS_REGION:'us-east-1',
      AWS_ACCESS_KEY_ID:'REFLECT_FIXTURE', AWS_SECRET_ACCESS_KEY:'reflect_fixture_key_not_live',
      NEANDER_EMAIL_FROM:'reflect@sender.test', AWS_SES_CONFIGURATION_SET:'reflect-fixture',
      AWS_SCHEDULER_GROUP:'reflect-fixture',AWS_SCHEDULER_EXECUTION_ROLE_ARN:'arn:aws:iam::123456789012:role/reflect-fixture',
      REFLECT_OUTBOX_FUNCTION_ARN:'arn:aws:lambda:us-east-1:123456789012:function:reflect-fixture',
    },
    async tick(origin = appOrigin) {
      for (let i=0;i<80&&!schedule;i++) await delay(100);
      assert.ok(schedule,'The production app must create a managed Scheduler target');
      assert.equal(schedule.ScheduleExpression,'rate(1 minute)');
      assert.equal(schedule.State,'ENABLED');
      assert.match(schedule.Target.Arn,/function:reflect-fixture$/);
      assert.match(schedule.Target.RoleArn,/role\/reflect-fixture$/);
      const before=process.env.REFLECT_JOBS_URL;
      process.env.REFLECT_JOBS_URL=origin+'/api/jobs';
      try { await handler(JSON.parse(schedule.Target.Input)); }
      finally {
        if (before===undefined) delete process.env.REFLECT_JOBS_URL;
        else process.env.REFLECT_JOBS_URL=before;
      }
    },
    link(email:string,subject:string) {
      const mail=inbox.findLast(item=>item.Destination.ToAddresses.includes(email)&&item.Content.Simple.Subject.Data===subject);
      assert.ok(mail,`No fixture email delivered to ${email} with subject ${subject}`);
      const {Text,Html}=mail.Content.Simple.Body;
      assert.equal(Text.Charset,'UTF-8');
      assert.equal(Html.Charset,'UTF-8');
      assert.doesNotMatch(Text.Data+Html.Data,/PINE_PRIVATE_DRAFT/);
      const action=Html.Data.match(/<a\b[^>]*\bhref="([^"]+)"/);
      assert.ok(action,'Missing HTML action in fixture email');
      const link=action[1].replaceAll('&amp;','&');
      assert.ok(Text.Data.split('\n').some(line=>line.endsWith(': '+link)),'Plain-text action differs from HTML');
      return link;
    },
    async close(){await new Promise<void>(resolve=>server.close(()=>resolve()));},
  };
}
