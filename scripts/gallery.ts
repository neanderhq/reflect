// Capture the real standalone app with a disposable database and managed-auth emulator.
import assert from 'node:assert/strict';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { access, appendFile, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { chromium, expect, type Browser, type Page } from '@playwright/test';
import { syntheticState } from '../server/synthetic';
import { galleryClock as clock, galleryClockArgs } from './gallery-clock';
import { seedTemplate } from './seed-template';
import { sparePort, startAuthFixture } from './service-fixtures';
import { openView, signIn, recordRow } from './verify-workspace-interactions';

const exec = promisify(execFile);
const frame = { width: 1440, height: 1000 };
const advice = 'How can I make project updates clearer?';
const historyCycle = { id: 'spring-history', name: 'Spring review history' };
const password = 'Reflect-gallery-fixture-2026!';
const output = resolve('.neander/screenshots');
const childEnv = {
  NODE_ENV: 'production' as const,
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  TMPDIR: process.env.TMPDIR,
  LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH,
  TZ: 'UTC',
  NEXT_TELEMETRY_DISABLED: '1',
};

async function postgresBin() {
  if (process.env.REFLECT_POSTGRES_BIN) return resolve(process.env.REFLECT_POSTGRES_BIN);
  try {
    const { stdout } = await exec('pg_config', ['--bindir']);
    await access(join(stdout.trim(), 'initdb'));
    return stdout.trim();
  } catch {
    const root = '/usr/lib/postgresql';
    const versions = await readdir(root).catch(() => []);
    for (const version of versions.sort((a, b) => Number(b) - Number(a))) {
      const bin = join(root, version, 'bin');
      if (await access(join(bin, 'initdb')).then(() => true, () => false)) return bin;
    }
    throw new Error('PostgreSQL tools are required. Set REFLECT_POSTGRES_BIN to the directory containing initdb and pg_ctl.');
  }
}

async function ready(child: ChildProcess, origin: string, signal: AbortSignal) {
  for (let attempt = 0; attempt < 120; attempt++) {
    signal.throwIfAborted();
    assert.equal(child.exitCode, null, 'The standalone app exited during startup');
    try {
      const response = await fetch(origin + '/api/health', { signal: AbortSignal.timeout(1000) });
      const health = await response.json();
      if (response.ok && Object.values(health.runtime).every(Boolean)) return;
    } catch {
      // Keep polling while Next starts.
    }
    await delay(250, undefined, { signal });
  }
  throw new Error('The standalone app did not become ready');
}

function galleryState(hash: string) {
  // The workspace orders review rows by ID. Use stable IDs in fixture order.
  let sequence = 1000;
  const id = () => '00000000-0000-4000-8000-' + String(--sequence).padStart(12, '0');
  const state = syntheticState(hash, clock.getTime(), id);
  const history = state.cycles.find(cycle => cycle.id === historyCycle.id)!;
  history.status = 'closed';
  state.adviceRequests.push({
    id: id(), requesterId: 'alex', recipientId: 'blair', question: advice,
    createdAt: clock.toISOString(), status: 'pending',
  });
  return state;
}

async function capture(browser: Browser, origin: string, signal: AbortSignal) {
  const shotPage = async () => {
    const page = await browser.newPage({
      viewport: frame, deviceScaleFactor: 1, locale: 'en-US', timezoneId: 'UTC',
      reducedMotion: 'reduce', colorScheme: 'light', serviceWorkers: 'block',
    });
    await page.route('**/*', route => new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort());
    page.setDefaultTimeout(15000);
    await page.clock.setFixedTime(clock);
    return page;
  };
  const images = new Map<string, Buffer>();
  const shot = async (page: Page, name: string) => {
    signal.throwIfAborted();
    // An open modal makes the background navigation inert.
    if (name === 'development-goal-from-results' || name === 'cycle-closeout' || name === 'private-advice') {
      await expect(page.getByRole('dialog')).toBeVisible();
    } else {
      await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
    }
    await expect(page.locator('input[type=password]')).toHaveCount(0);
    // Next.js announces navigation in a shadow-root alert. Keep checking all application alerts.
    const appAlerts = page.getByRole('alert');
    await expect.poll(() => appAlerts.evaluateAll(nodes => nodes.filter(node => {
      const root = node.getRootNode();
      return !(root instanceof ShadowRoot && root.host.localName === 'next-route-announcer');
    }).map(node => node.textContent))).toEqual([]);
    const visible = await page.locator('body').innerText();
    assert.doesNotMatch(visible, /Opening your workspace|Retry connection|Could not load/);
    assert.ok(!visible.includes(password), 'A fixture credential is visible');
    for (const email of visible.match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi) ?? []) {
      assert.match(email, /^(hr|manager|alex|blair|casey|drew)@reflect\.test$/);
    }
    await page.evaluate(async () => {
      await Promise.all([400, 500, 600].map(weight => document.fonts.load(weight + ' 16px Inter')));
      await document.fonts.ready;
      if (!document.fonts.check('400 16px Inter')) throw new Error('Inter did not load');
    });
    const png = await page.screenshot({ animations: 'disabled', caret: 'hide', scale: 'css' });
    assert.equal(png.readUInt32BE(16), frame.width, name + ' width');
    assert.equal(png.readUInt32BE(20), frame.height, name + ' height');
    assert.ok(!images.has(name) && ![...images.values()].some(image => image.equals(png)), 'Duplicate gallery image: ' + name);
    images.set(name, png);
    console.log('Captured ' + name);
  };

  const hr = await shotPage();
  await signIn(hr, origin, 'hr@reflect.test', password);
  await expect(hr.getByText('Write your self reflection', { exact: true })).toBeVisible();
  const deadlines = hr.getByRole('region', { name: 'Active cycles' });
  await expect(deadlines.getByText('Autumn growth reviews', { exact: true })).toBeVisible();
  await expect(deadlines.getByText(historyCycle.name, { exact: true })).toHaveCount(0);
  await shot(hr, 'cover');

  const change = async (command: string, values: Record<string, unknown>) => {
    const response = await hr.request.post(origin + '/api/workspace', {
      headers: { origin, 'X-Lattice-Request': '1' }, data: { command, ...values },
    });
    assert.equal(response.status(), 200, 'Prepare the fictional closeout: ' + command);
  };
  await change('cycle.status', {
    id: historyCycle.id, revision: 0, status: 'open', reason: 'Review first-release readiness',
  });

  const employee = await shotPage();
  await signIn(employee, origin, 'alex@reflect.test', password);
  await openView(employee, 'Results', 'Results');
  await recordRow(employee, /Alex Chen/).press('Enter');
  await expect(employee.getByText('Alex delivered clear, thoughtful work.')).toBeVisible();
  await employee.getByRole('button', { name: 'Create development goal' }).press('Enter');
  const goal = employee.getByRole('dialog', { name: 'Create development goal' });
  await goal.getByLabel('What will success look like?').fill('Run two check-ins and leave each one with an owner and a next step.');
  await goal.getByLabel('First action').fill('Prepare the agenda for the next project check-in');
  await goal.getByLabel('Action due date').fill('2027-01-10');
  const goalTitle = goal.getByLabel('Goal title');
  await goalTitle.fill('Lead clearer project check-ins');
  await goalTitle.blur();
  await expect(goal.getByLabel('Action owner')).toHaveText('Alex Chen');
  await expect(goal.getByRole('button', { name: 'Save goal' })).toBeEnabled();
  await shot(employee, 'development-goal-from-results');

  for (const subjectId of ['blair', 'casey']) {
    await change('summary', {
      cycleId: historyCycle.id, subjectId, text: 'Fictional evidence for the closeout check.', rating: 3, revision: 0,
    });
  }
  await hr.reload();
  await openView(hr, 'Cycles', 'Review cycles');
  const cycle = historyCycle.name;
  const readyParticipants = ['Blair Patel', 'Casey Rossi'];
  await recordRow(hr, cycle).press('Enter');
  for (const name of readyParticipants) {
    await expect(hr.getByRole('row', { name: new RegExp(name) })).toContainText('3 / 5');
  }
  await hr.getByRole('button', { name: 'Cycle closeout — ' + cycle }).press('Enter');
  const queue = hr.getByRole('dialog', { name: 'Cycle closeout · ' + cycle });
  await expect(queue.getByText('Ready', { exact: true })).toHaveCount(2);
  await expect(queue.getByText('Manager summary is missing').first()).toBeVisible();
  await expect(queue.getByText('Version 1', { exact: true })).toBeVisible();
  for (const name of readyParticipants) {
    const checkbox = queue.getByRole('checkbox', { name });
    await checkbox.check();
    await expect(checkbox).toBeChecked();
  }
  await expect(queue.getByRole('button', { name: 'Review release (2)' })).toBeEnabled();
  await shot(hr, 'cycle-closeout');
  await hr.keyboard.press('Escape');
  await expect(queue).toBeHidden();
  await hr.keyboard.press('Escape');
  await expect(hr.getByRole('dialog')).toBeHidden();

  const recipient = await shotPage();
  await signIn(recipient, origin, 'blair@reflect.test', password);
  await openView(recipient, /^Advice/, 'Private advice');
  await expect(recipient.getByText(advice, { exact: true })).toBeVisible();
  await recordRow(recipient, advice).press('Enter');
  await expect(recipient.getByRole('button', { name: 'Reply', exact: true })).toBeVisible();
  await shot(recipient, 'private-advice');
  await openView(hr, /^Advice/, 'Private advice');
  await expect(hr.getByText(advice, { exact: true })).toHaveCount(0);

  await openView(hr, 'People', 'People');
  await expect(hr.getByRole('row', { name: /Alex Chen/ })).toBeVisible();
  await expect(hr.getByRole('table').locator('tbody tr')).toHaveCount(6);
  await shot(hr, 'people');

  await openView(hr, /^My reviews/, 'Reviews');
  await expect(hr.getByRole('row', { name: /Your self reflection.*Autumn growth reviews.*Draft/ })).toBeVisible();
  await expect(hr.getByRole('row', { name: /Your self reflection.*Spring review history.*Submitted/ })).toBeVisible();
  await shot(hr, 'reviews');
  return images;
}

async function main() {
  const postgres = await postgresBin();
  const directory = await mkdtemp(join(tmpdir(), 'reflect-gallery-'));
  const data = join(directory, 'data');
  const pgArgs = ['-D', data];
  const pg = (args: string[]) => exec(join(postgres, 'pg_ctl'), [...pgArgs, ...args], { env: childEnv, timeout: 40000 });
  const databaseUrl = 'postgresql://reflect@localhost/postgres?host=' + encodeURIComponent(directory);
  const shutdown = new AbortController();
  const interrupt = () => shutdown.abort();
  process.once('SIGINT', interrupt);
  process.once('SIGTERM', interrupt);
  let app: ChildProcess | undefined;
  let auth: Awaited<ReturnType<typeof startAuthFixture>> | undefined;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  let initialized = false;
  try {
    const build = await exec('pnpm', ['build'], { env: childEnv, signal: shutdown.signal, timeout: 240000 });
    console.log(build.stdout.trim());
    await exec(join(postgres, 'initdb'), [...pgArgs, '-U', 'reflect', '--auth=trust', '--no-locale', '--encoding=UTF8'],
      { env: childEnv, timeout: 40000 });
    initialized = true;
    // No TCP listener. Only processes with access to this temporary directory can connect.
    const socketDirectory = directory.replaceAll('\\', '\\\\').replaceAll("'", "''");
    await appendFile(join(data, 'postgresql.conf'), `\nlisten_addresses = ''\nunix_socket_directories = '${socketDirectory}'\n`);
    await pg(['-l', join(directory, 'postgres.log'), '-w', 'start']);
    await exec(process.execPath, ['.neander/migrate.mjs'], { env: { ...childEnv, DATABASE_URL: databaseUrl }, timeout: 40000 });
    assert.deepEqual(await seedTemplate(databaseUrl, password, galleryState), { created: true });

    auth = await startAuthFixture(undefined, galleryClockArgs);
    const port = await sparePort();
    const origin = 'http://127.0.0.1:' + port;
    app = spawn(process.execPath, [...galleryClockArgs, 'server.js'], {
      cwd: '.next/standalone',
      env: {
        ...childEnv, ...auth.environment, NODE_ENV: 'production', HOSTNAME: '127.0.0.1', PORT: String(port),
        DATABASE_URL: databaseUrl, APP_ORIGIN: origin,
        AUTH_TOKEN_KEY: 'reflect-gallery-only-auth-token-key',
        SCHEDULER_SECRET: 'reflect-gallery-only-scheduler-secret',
      },
      stdio: ['ignore', 'inherit', 'inherit'],
    });
    await ready(app, origin, shutdown.signal);
    browser = await chromium.launch({ args: ['--font-render-hinting=none'] });
    const images = await capture(browser, origin, shutdown.signal);
    await mkdir(output, { recursive: true });
    for (const [name, png] of images) await writeFile(join(output, name + '.png'), png);
  } finally {
    try {
      const cleanup = await Promise.allSettled([
        browser?.close(),
        auth?.close(),
        (async () => {
          if (app && app.exitCode === null && app.signalCode === null) {
            const exited = once(app, 'exit');
            app.kill();
            await exited;
          }
        })(),
      ]);
      const failure = cleanup.find(result => result.status === 'rejected');
      if (failure?.status === 'rejected') throw failure.reason;
    } finally {
      try {
        if (initialized) {
          const running = await pg(['status']).then(() => true, () => false);
          if (running) await pg(['-m', 'immediate', '-w', 'stop']);
        }
      } finally {
        await rm(directory, { recursive: true, force: true });
        process.removeListener('SIGINT', interrupt);
        process.removeListener('SIGTERM', interrupt);
      }
    }
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
