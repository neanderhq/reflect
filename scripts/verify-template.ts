// Real production image + disposable PostgreSQL; no live deployment/provider access.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, writeFile, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool } from 'pg';
import { chromium, expect, type APIResponse } from '@playwright/test';
import { seedTemplate, DEMO_COMPANY } from './seed-template';
import { verifyWorkspaceInteractions } from './verify-workspace-interactions';
import { verifyFollowUp } from './verify-follow-up';
import { startAuthFixture, startAwsFixture } from './service-fixtures';
import { verifyCompanyLaunch } from './verify-company-launch';

const exec = promisify(execFile);
async function main() {
  const image = process.env.NEANDER_TEMPLATE_IMAGE;
  const databaseUrl = process.env.NEANDER_TEMPLATE_TEST_DATABASE_URL;
  const password = process.env.DEMO_PASSWORD;
  assert.ok(image && databaseUrl && password, 'Use the shared verifier with a disposable PostgreSQL database');
  assert.equal(process.env.DATABASE_URL, databaseUrl);
  const origin = new URL(process.env.APP_ORIGIN!);
  assert.ok(origin.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(origin.hostname));
  const name = `reflect-check-${randomUUID().slice(0, 12)}`;
  const directory = await mkdtemp(join(tmpdir(), 'reflect-check-'));
  const bundle = join(directory, 'neander_environment');
  const publisherAdapter = join(directory, 'publisher.cjs');
  const runtimeDatabase = new URL(databaseUrl);
  assert.ok(['127.0.0.1','localhost','[::1]'].includes(runtimeDatabase.hostname), 'Verification may only create a database on its local disposable PostgreSQL service');
  if (process.platform === 'darwin' && ['127.0.0.1', 'localhost'].includes(runtimeDatabase.hostname)) runtimeDatabase.hostname = 'host.docker.internal';
  const environment = { DATABASE_URL: runtimeDatabase.href, APP_ORIGIN: origin.origin,
    AUTH_TOKEN_KEY: process.env.AUTH_TOKEN_KEY!,
    SCHEDULER_SECRET: process.env.SCHEDULER_SECRET!, DEMO_PASSWORD: password };
  const administrator = new Pool({connectionString:databaseUrl});
  const emptyName = 'reflect_empty_' + randomUUID().replaceAll('-','').slice(0,16);
  const runtimeHost = process.platform === 'darwin' ? 'host.docker.internal' : '127.0.0.1';
  let browser;
  let started=false;
  let emptyCreated=false;
  let auth: Awaited<ReturnType<typeof startAuthFixture>> | undefined;
  let aws: Awaited<ReturnType<typeof startAwsFixture>> | undefined;
  async function ready() {
    for (let attempt = 0; attempt < 120; attempt++) {
      try {
        const response = await fetch(`${origin.origin}/api/health`);
        const data = await response.json();
        if (response.ok && Object.values(data.runtime).every(Boolean)) return;
      } catch {}
      await delay(500);
    }
    throw new Error('Production image did not become ready');
  }
  async function stop() {
    if (!started) return;
    await exec('docker',['rm','--force',name],{timeout:30000});
    started=false;
  }
  async function launch(bindings: Record<string,string>, mounts: string[] = []) {
    await writeFile(bundle,Object.entries({...environment, ...bindings}).map(([key,value])=>key+'='+value).join('\n')+'\n',{mode:0o644});
    const networking = process.platform === 'linux' ? ['--network', 'host', '--env', `PORT=${origin.port || 80}`] : ['--publish', `127.0.0.1:${origin.port || 80}:8080`];
    await exec('docker',['run','--detach','--name',name,'--mount',`type=bind,src=${bundle},dst=/run/secrets/neander_environment,readonly`,...mounts,...networking,image!],{timeout:60000});
    started=true;
  }
  try {
    auth=await startAuthFixture(runtimeHost);
    await launch(auth.environment);
    await ready();
    assert.deepEqual(await seedTemplate(), { created: false });
    await exec('pnpm', ['exec', 'playwright', 'install', ...(process.platform === 'linux' ? ['--with-deps'] : []), 'chromium'], { timeout: 180000, maxBuffer: 8 * 1024 * 1024 });
    browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(`${origin.origin}/login`);
    await expect(page).toHaveTitle(/Reflect/);
    await page.getByLabel('Workspace ID').fill(DEMO_COMPANY);
    await page.getByLabel('Email', { exact: true }).fill('hr@reflect.test');
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
    const snapshot = async () => {
      const response = await context.request.get(`${origin.origin}/api/workspace`);
      assert.equal(response.status(), 200, await response.text());
      return response.json();
    };
    const before = await snapshot();
    assert.equal(before.people.length, 6);
    assert.equal(before.cycles.length, 2);
    assert.ok(before.assignments.length > 0 && before.packets.length > 0);
    assert.equal(before.me.role, 'hr_admin');
    const capture = process.env.REFLECT_CAPTURE_DIRECTORY;
    if (capture) { await mkdir(join(capture, 'screenshots'), { recursive: true }); await page.screenshot({ path: join(capture, 'thumbnail.png') }); }
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'People', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'People', exact: true })).toBeVisible();
    if (capture) await page.screenshot({ path: join(capture, 'screenshots/people.png') });
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: /^My reviews/ }).click();
    await expect(page.getByRole('heading', { name: 'Reviews', exact: true })).toBeVisible();
    if (capture) await page.screenshot({ path: join(capture, 'screenshots/reviews.png') });
    const action = before.actions[0];
    const title = `Template persistence ${randomUUID().slice(0, 8)}`;
    const response = await context.request.post(`${origin.origin}/api/workspace`, { headers: { origin: origin.origin, 'X-Lattice-Request': '1' }, data: { command: 'action', ...action, title } });
    assert.equal(response.status(), 200, await response.text());
    assert.deepEqual(await seedTemplate(), { created: false });
    await exec('docker', ['restart', name], { timeout: 60000 });
    await ready();
    const after = await snapshot();
    assert.equal(after.actions.find((item: { id: string }) => item.id === action.id).title, title);
    assert.equal(after.people.length, before.people.length);
    const anonymous = await fetch(`${origin.origin}/api/workspace`);
    assert.equal(anonymous.status, 401);
    for (const [email, role] of [['manager@reflect.test', 'manager'], ['alex@reflect.test', 'employee']]) {
      const isolated = await browser.newContext();
      const login: APIResponse = await isolated.request.post(`${origin.origin}/api/auth/login`, { headers: { origin: origin.origin, 'X-Lattice-Request': '1' }, data: { company: DEMO_COMPANY, email, password } });
      assert.equal(login.status(), 200, await login.text());
      const data = await (await isolated.request.get(`${origin.origin}/api/workspace`)).json();
      assert.equal(data.me.role, role);
      const backup = await isolated.request.get(`${origin.origin}/api/backup`);
      assert.equal(backup.status(), 403);
      await isolated.close();
    }
    console.log('PASS: production image, fictional data, HR UI, role-scoped access, retry-preserving seed and edit persistence after restart');
    await verifyWorkspaceInteractions(browser, origin.origin, password);
    await verifyFollowUp(browser, origin.origin, password, capture);
    console.log('PASS: report filter ordering, 375px directory and navigation, keyboard focus restoration, review validation and persisted draft submission');

    await stop();
    await administrator.query(`CREATE DATABASE "${emptyName}"`);
    emptyCreated=true;
    const emptyDatabase=new URL(databaseUrl);
    emptyDatabase.pathname='/'+emptyName;
    await exec(process.execPath,['.neander/migrate.mjs'],{env:{...process.env,DATABASE_URL:emptyDatabase.href},timeout:60000});
    runtimeDatabase.pathname='/'+emptyName;
    aws=await startAwsFixture(runtimeHost);
    // Exercise the real standalone server's mounted-adapter lookup with a local fixture.
    const runtimeOrigin = 'https://runtime.example.test';
    await writeFile(publisherAdapter, `exports.requestFirstPublisher = () => fetch(${JSON.stringify(auth.environment.NEANDER_AUTH_FIRST_PUBLISHER_URL)}, { method: 'POST', redirect: 'error' });\n`, {mode:0o644});
    await launch({
      ...auth.environment, ...aws.environment, DATABASE_URL:runtimeDatabase.href,
      NEANDER_AUTH_FIRST_PUBLISHER_URL: runtimeOrigin + '/cloud/auth/first-publisher',
      NEANDER_AUTH_CREDENTIAL_MODE: 'app-pass',
      NEANDER_PUBLISHED_RUNTIME_URL: runtimeOrigin,
    }, ['--mount', `type=bind,src=${publisherAdapter},dst=/run/secrets/publisher.cjs,readonly`]);
    await ready();
    await verifyCompanyLaunch(browser,origin.origin,password,auth,aws,async()=>{
      await exec('docker',['restart',name],{timeout:60000});
      await ready();
    },capture);
  } finally {
    try {
      await browser?.close();
      await stop();
      if (emptyCreated) await administrator.query(`DROP DATABASE "${emptyName}" WITH (FORCE)`);
    } finally {
      await administrator.end();
      await aws?.close();
      await auth?.close();
      await rm(directory,{recursive:true,force:true});
    }
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
