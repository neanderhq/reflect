import { randomUUID } from 'node:crypto';
import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { AppError, requireThat } from './model';
import { createTenantPasswordUser, TenantEnrollmentError } from './tenant-password-user';

type Identity = { uid: string; email?: string; disabled?: boolean; tokensValidAfterTime?: string };
type IdentityService = {
  authenticate(address: string, password: string): Promise<string>;
  find(address: string): Promise<Identity | undefined>;
  create(address: string, password: string): Promise<Identity>;
  changePassword(uid: string, password: string): Promise<void>;
  account(uid: string): Promise<Identity | undefined>;
};

const code = (error: unknown) => (error as { code?: string })?.code;
let fixture: IdentityService | undefined;
export function setTestIdentity(service: IdentityService) {
  if (process.env.NODE_ENV === 'production') throw new Error('Test identity cannot serve the production app');
  fixture = service;
}
export const nativeAuthConfigured = () => Boolean(process.env.NEANDER_AUTH_PROJECT_ID && process.env.NEANDER_AUTH_TENANT_ID && process.env.NEANDER_AUTH_API_KEY);

async function optional(find: () => Promise<Identity>) {
  try { return await find(); }
  catch (error) { if (code(error) === 'auth/user-not-found') return undefined; throw error; }
}

export function identities(): IdentityService {
  if (fixture) return fixture;
  requireThat(nativeAuthConfigured(), 'MANAGED_SIGN_IN_UNAVAILABLE', 503);
  const projectId = process.env.NEANDER_AUTH_PROJECT_ID!;
  const tenantId = process.env.NEANDER_AUTH_TENANT_ID!;
  const emulator = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const credential = applicationDefault();
  const app = getApps().find(app => app.name === 'reflect') ?? initializeApp({ projectId, credential }, 'reflect');
  const auth = getAuth(app).tenantManager().authForTenant(tenantId);
  return {
    async authenticate(address, password) {
      const origin = emulator ? `http://${emulator}/identitytoolkit.googleapis.com` : 'https://identitytoolkit.googleapis.com';
      const url = new URL('/v1/accounts:signInWithPassword', origin + '/');
      if (emulator) url.pathname = '/identitytoolkit.googleapis.com' + url.pathname;
      url.searchParams.set('key', process.env.NEANDER_AUTH_API_KEY!);
      const response = await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: address, password, tenantId, returnSecureToken: true }),
        signal: AbortSignal.timeout(8000), redirect: 'error',
      });
      const result = await response.json();
      if (!response.ok) {
        const message = String(result.error?.message ?? '');
        if (/^(INVALID_LOGIN_CREDENTIALS|INVALID_PASSWORD|EMAIL_NOT_FOUND|USER_DISABLED)(:|$)/.test(message)) {
          throw new AppError('INVALID_CREDENTIALS', 401);
        }
        throw new AppError('MANAGED_SIGN_IN_UNAVAILABLE', 503);
      }
      requireThat(typeof result.idToken === 'string','MANAGED_SIGN_IN_UNAVAILABLE',503);
      const token = await auth.verifyIdToken(result.idToken, true).catch(error => {
        if (['auth/user-disabled','auth/id-token-revoked','auth/user-not-found'].includes(code(error) ?? '')) throw new AppError('INVALID_CREDENTIALS',401);
        throw new AppError('MANAGED_SIGN_IN_UNAVAILABLE',503);
      });
      requireThat(token.email?.toLowerCase() === address, 'INVALID_CREDENTIALS', 401);
      return token.uid;
    },
    find: address => optional(() => auth.getUserByEmail(address)),
    account: uid => optional(() => auth.getUser(uid)),
    async create(address, password) {
      if (emulator) return auth.createUser({ email: address, password });
      try {
        return await createTenantPasswordUser(
          { uid: randomUUID(), email: address, password },
          async () => (await credential.getAccessToken()).access_token,
        );
      } catch (error) {
        if (error instanceof TenantEnrollmentError) {
          const enrolled = await optional(() => auth.getUserByEmail(address));
          if (enrolled) return enrolled;
        }
        throw new AppError('MANAGED_SIGN_IN_UNAVAILABLE', 503);
      }
    },
    async changePassword(uid,password) { await auth.updateUser(uid,{password}); },
  };
}

export async function claimIdentity(address: string, password: string) {
  const service = identities();
  if (!(await service.find(address))) {
    try { await service.create(address, password); }
    catch (error) { if (code(error) !== 'auth/email-already-exists') throw error; }
  }
  // A concurrent registration or a prior interrupted write can only be linked
  // by someone who proves the native password.
  return service.authenticate(address, password);
}

export async function recoverIdentity(address: string, password: string, boundUid?: string) {
  const service = identities();
  const account = await service.find(address);
  requireThat(!account?.disabled && (!boundUid || account?.uid === boundUid), 'MANAGED_IDENTITY_UNAVAILABLE', 409);
  if (!account) return claimIdentity(address, password);
  await service.changePassword(account.uid, password);
  return service.authenticate(address, password);
}

export async function verifyNativeSession(uid: string, issuedAt: Date) {
  const account = await identities().account(uid);
  const validAfter = Date.parse(account?.tokensValidAfterTime ?? '');
  requireThat(account && !account.disabled && !(validAfter > issuedAt.getTime()), 'SESSION_REVOKED', 401);
}
