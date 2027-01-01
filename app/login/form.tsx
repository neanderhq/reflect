'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { PasswordField, SignInPage } from '../house/auth';
import { AccountField, AccountPage, EmailField, rememberEmail } from '../house/account';
import { accountFooter } from '../house/shell';
import { safeRedirect } from '@/lib/safe-redirect';

type Mode = 'login' | 'choose' | 'recover' | 'setup-link' | 'setup' | 'redeem';
type Workspace = { id: string; name: string };
const messages: Record<string, string> = {
  INVALID_CREDENTIALS: 'The email or password is wrong. Check both and try again.',
  INVALID_EMAIL: 'Enter a valid email address.',
  RATE_LIMITED: 'Too many tries. Wait a few minutes and try again.',
  PASSWORD_LENGTH_12_256: 'Use a password of at least 12 characters.',
  WORKSPACE_EXISTS: 'This app already has a workspace. Ask your HR administrator to invite you.',
  SETUP_NOT_AUTHORIZED: 'Use the email address you published with in Neander.',
  PUBLISHER_LINK_INVALID: 'This link has expired or was already used. Request a new one.',
  PUBLISH_FIRST: 'Publish in Neander before setting up Neander Performance Reviews.',
  PUBLISHER_VERIFICATION_REQUIRED: 'The original publisher needs to verify their account in Neander.',
  TOKEN_INVALID_OR_EXPIRED: 'This link has expired or was already used. Ask HR for a new invitation, or reset your password.',
  MANAGED_SIGN_IN_UNAVAILABLE: 'Sign-in is unavailable right now. Try again shortly.',
  MANAGED_IDENTITY_UNAVAILABLE: 'This account could not be recovered. Contact your workspace administrator.',
};

export default function Login({ setupOpen }: { setupOpen: boolean }) {
  const [mode, setMode] = useState<Mode>('login');
  const [link, setLink] = useState({ token: '', kind: '' });
  const [publisherCode, setPublisherCode] = useState('');
  const [address, setAddress] = useState('');
  const [chosen, setChosen] = useState<{ password: string; workspaces: Workspace[] }>({ password: '', workspaces: [] });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [next, setNext] = useState('/');
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    setNext(safeRedirect(params.get('next'), location.origin));
    const token = params.get('token'), kind = params.get('kind'), code = params.get('oobCode');
    if (code) {
      setPublisherCode(code);
      setMode('setup');
    } else if (token && (kind === 'reset' || kind === 'invite')) {
      setLink({ token, kind });
      setMode('redeem');
    } else return;
    history.replaceState(null, '', '/login');
  }, []);

  async function send(action: string, fields: Record<string, unknown>) {
    setPending(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/auth/' + action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Lattice-Request': '1' },
        body: JSON.stringify(fields),
      });
      const data = await response.json();
      if (data.error === 'CHOOSE_WORKSPACE') {
        setChosen({ password: String(fields.password), workspaces: data.details });
        setMode('choose');
      } else if (!response.ok) {
        setError(data.error === 'RUNTIME_SECRETS_NOT_CONFIGURED' && typeof data.details === 'string' ? data.details
          : messages[data.error] ?? 'That did not work. Check what you entered and try again.');
      } else if (action === 'recover') setNotice('If this address has an account, a reset link is on its way.');
      else if (action === 'setup-link') {
        rememberEmail(String(fields.email));
        setNotice('If this is the publisher’s email, a verification link is on its way.');
      } else {
        rememberEmail();
        location.assign(action === 'login' ? next : action === 'setup' ? '/?setup=complete' : '/');
      }
    } catch {
      setError('We couldn’t reach the server. Check your connection and try again.');
    } finally {
      setPending(false);
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    void send(mode, { ...fields, ...(mode === 'redeem' ? link : {}), ...(mode === 'setup' ? { code: publisherCode } : {}) });
  }
  function navigate(mode: Mode) {
    setNotice('');
    setError('');
    setMode(mode);
  }
  const shared = { busy: pending, error, notice, onSubmit: submit };
  const back = <button type="button" data-action="secondary" onClick={() => navigate('login')}>Back to sign in</button>;
  const email = <EmailField value={address} onChange={event => setAddress(event.target.value)} />;

  if (mode === 'choose') return <AccountPage title="Choose a workspace" description="Your account belongs to more than one." busy={pending} error={error}
    options={<>{chosen.workspaces.map(({ id, name }) => <button key={id} type="button" data-action="primary" disabled={pending}
      onClick={() => void send('login', { email: address, password: chosen.password, company: id })}>{name}</button>)}{back}</>} />;
  if (mode === 'recover') return <AccountPage {...shared} title="Reset your password" description="Enter your account email to get a reset link."
    submit="Send reset link" options={back}>{email}</AccountPage>;
  if (mode === 'setup-link') return <AccountPage {...shared} title="Create your workspace" submit="Send verification email" options={back}
    description="Use the email address you published with in Neander. Your team joins by invitation.">{email}</AccountPage>;
  if (mode === 'setup') return <AccountPage {...shared} title="Create your workspace" description="You’ll be its first HR administrator." submit="Create workspace"
    options={<><button type="button" data-action="secondary" onClick={() => navigate('setup-link')}>Request a new link</button>{back}</>}>
    <EmailField remembered />
    <AccountField id="name" label="Your name" autoComplete="name" maxLength={120} />
    <AccountField id="companyName" label="Company name" autoComplete="organization" maxLength={120} />
    <NewPassword />
  </AccountPage>;
  if (mode === 'redeem') return <AccountPage {...shared} title={link.kind === 'invite' ? 'Join your workspace' : 'Choose a new password'}
    description={link.kind === 'invite' ? 'Choose a password to finish joining.' : 'You’ll be signed in right after.'}
    submit={link.kind === 'invite' ? 'Join workspace' : 'Save password'} options={back}><NewPassword /></AccountPage>;
  return <SignInPage {...shared} minLength={12} maxLength={256} email={address} onEmail={setAddress} recover={() => navigate('recover')}
    footer={setupOpen ? accountFooter : 'No account yet? Ask your HR administrator to invite you.'}
    options={setupOpen && <button type="button" data-action="secondary" onClick={() => navigate('setup-link')}>Create an account</button>} />;
}

function NewPassword() {
  return <PasswordField autoComplete="new-password" minLength={12} maxLength={256} aria-describedby="password-help">
    <p data-auth-hint="" id="password-help">Use at least 12 characters.</p>
  </PasswordField>;
}
