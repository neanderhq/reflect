import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('staging certification signs in and requests recovery by email after publisher setup', async t => {
  const origin = 'https://reflect.example.test';
  const email = 'publisher@example.test';
  const directory = await mkdtemp(join(tmpdir(), 'reflect-certify-'));
  const result = join(directory, 'result.json');
  const originalEnv = process.env;
  const originalArgv = process.argv;
  t.after(async () => {
    process.env = originalEnv;
    process.argv = originalArgv;
    await rm(directory, { recursive: true, force: true });
  });
  process.env = {
    ...originalEnv,
    NEANDER_CERTIFICATION_ORIGIN: origin,
    NEANDER_CERTIFICATION_INBOX: email,
    NEANDER_CERTIFICATION_MAIL_TOKEN: 'fixture-mail-token',
  };
  process.argv = [process.execPath, '.neander/certify.mjs', result];

  const setupLink = new URL('https://identity.example.test/action');
  setupLink.searchParams.set('continueUrl', `${origin}/login`);
  setupLink.searchParams.set('oobCode', 'fixture-code');
  const messages = [];
  const send = (id, subject, text) => messages.push({ id, subject, text, to: [{ address: email }] });
  const session = value => Response.json({ ok: true }, { headers: { 'Set-Cookie': value } });
  let password;
  const steps = [
    ['GET', '/ready', undefined, () => new Response('')],
    ['GET', '/api/workspace', undefined, () => new Response(null, { status: 401 })],
    ['POST', '/api/auth/setup-link', undefined, body => {
      assert.equal(body.email, email);
      send('setup', 'Verify your email', setupLink.href);
      return Response.json({ ok: true });
    }],
    ['POST', '/api/auth/setup', undefined, body => {
      assert.equal(body.email, email);
      assert.equal(body.code, 'fixture-code');
      assert.ok(body.companyName);
      assert.ok(body.password);
      assert.equal(Object.hasOwn(body, 'company'), false);
      password = body.password;
      return session('lattice_session=setup');
    }],
    ['POST', '/api/auth/logout', 'lattice_session=setup', () => Response.json({ ok: true })],
    ['POST', '/api/auth/login', undefined, body => {
      assert.deepEqual(body, { email, password });
      return session('lattice_session=login');
    }],
    ['GET', '/api/workspace', 'lattice_session=login', () => Response.json({ directoryVersion: 'fixture', mailEnabled: true })],
    ['POST', '/api/auth/recover', undefined, body => {
      assert.deepEqual(body, { email });
      send('reset', 'Reset your Neander Performance Reviews password', `${origin}/login?token=fixture`);
      return Response.json({ ok: true });
    }],
    ['POST', '/api/auth/logout', 'lattice_session=login', () => Response.json({ ok: true })],
  ];

  t.mock.method(globalThis, 'fetch', async (url, request) => {
    if (url.origin === 'https://api.mail.tm') {
      if (url.pathname === '/messages') {
        return Response.json({ 'hydra:member': messages.map(({ id, subject }) => ({ id, subject })) });
      }
      const message = messages.find(({ id }) => url.pathname === `/messages/${id}`);
      assert.ok(message, `Unexpected mailbox request ${url.pathname}`);
      return Response.json(message);
    }
    assert.equal(url.origin, origin);
    const step = steps.shift();
    assert.ok(step, `Unexpected application request ${url.pathname}`);
    const [method, path, cookie, respond] = step;
    assert.deepEqual([request.method, url.pathname, request.headers.Cookie], [method, path, cookie]);
    return respond(request.body ? JSON.parse(request.body) : undefined);
  });

  await import('../.neander/certify.mjs');

  assert.equal(steps.length, 0);
  const evidence = JSON.parse(await readFile(result, 'utf8'));
  assert.deepEqual(evidence.auth, evidence.database);
  assert.equal(evidence.auth.status, 'passed');
  assert.deepEqual(evidence.email, { status: 'passed', reference: 'message:reset' });
  assert.deepEqual(evidence.scheduling, { status: 'passed', reference: 'scheduled-recovery:reset' });
  assert.deepEqual(evidence.functions, { status: 'passed', reference: 'outbox-delivery:reset' });
});
