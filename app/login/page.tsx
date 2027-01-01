'use client';
import AppMarkImage from "next/image";

import { SignInPage } from "../house/auth";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { safeRedirect } from '@/lib/safe-redirect';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type Mode = 'login' | 'recover' | 'setup-link' | 'setup' | 'redeem';
const headings = { login: 'Welcome back', recover: 'Recover access', 'setup-link': 'Set up a workspace', setup: 'Create your workspace', redeem: 'Set a password' };
const submitLabels = { ...headings, login: 'Sign in', 'setup-link': 'Send sign-in link' };
const descriptions = {
  login: 'Sign in to your Neander Performance Reviews workspace.',
  recover: 'Enter your workspace ID and email to get a reset link.',
  'setup-link': 'Use the email address you published with in Neander.',
  setup: 'Use the email that received the link and choose a password for your HR administrator account.',
  redeem: '',
};

export default function Login() {
  const title = useRef<HTMLHeadingElement>(null);
  const focusLogin = useRef(false);
  const feedback = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<Mode>('login');
  const [link, setLink] = useState({ token: '', kind: '' });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [next, setNext] = useState('/');
  const [publisherCode, setPublisherCode] = useState('');
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const target = params.get('next');
    setNext(safeRedirect(target, location.origin));
    const token = params.get('token');
    const kind = params.get('kind');
    const code = params.get('oobCode');
    if (code) {
      setPublisherCode(code);
      setMode('setup');
      history.replaceState(null, '', '/login');
    } else if (token && (kind === 'reset' || kind === 'invite')) {
      setLink({ token, kind });
      setMode('redeem');
      history.replaceState(null, '', '/login');
    }
  }, []);

  useEffect(() => {
    if (mode !== 'login' || focusLogin.current) title.current?.focus();
    focusLogin.current = false;
  }, [mode]);
  useEffect(() => { if (error || notice) feedback.current?.focus(); }, [error, notice]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError('');
    setNotice('');
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const response = await fetch('/api/auth/' + mode, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Lattice-Request': '1' },
        body: JSON.stringify({ ...fields, ...(mode === 'redeem' ? link : {}), ...(mode === 'setup' ? { code: publisherCode } : {}) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error === 'RUNTIME_SECRETS_NOT_CONFIGURED' ? (data.details ?? data.error) : (data.error ?? 'Request failed'));
      if (mode === 'recover') setNotice('If the account exists and email delivery is configured, you will receive a reset link.');
      else if (mode === 'setup-link') setNotice('If this is the publisher’s email, you’ll receive a sign-in link.');
      else location.assign(mode === 'login' ? next : mode === 'setup' ? '/?setup=complete' : '/');
    } catch (cause) {
      const code = cause instanceof Error ? cause.message : 'Request failed.';
      const messages: Record<string,string> = {
        INVALID_CREDENTIALS: 'Check your workspace, email and password. If you already use Neander Performance Reviews with this email, use that password.',
        WORKSPACE_EXISTS: 'This app already has a workspace. Sign in with your staff account.',
        WORKSPACE_ID_RESERVED: 'Choose a different workspace ID.',
        SETUP_NOT_AUTHORIZED: 'Use the email address you published with in Neander.',
        PUBLISHER_LINK_INVALID: 'This sign-in link is invalid or expired. Request a new link.',
        PUBLISH_FIRST: 'Publish in Neander before setting up Neander Performance Reviews.',
        PUBLISHER_VERIFICATION_REQUIRED: 'The original publisher needs to verify their account in Neander.',
        TOKEN_INVALID_OR_EXPIRED: 'This link has expired or was already used. Request a new invitation from HR or reset your password if your account is active.',
        MANAGED_SIGN_IN_UNAVAILABLE: 'Managed sign-in is unavailable. Try again shortly.',
        MANAGED_IDENTITY_UNAVAILABLE: 'This account could not be recovered. Contact your workspace administrator.',
      };
      setError(messages[code] || code.replaceAll('_', ' ').toLowerCase());
    } finally {
      setPending(false);
    }
  }
  function navigate(next: Mode) {
    focusLogin.current = next === 'login';
    setNotice('');
    setError('');
    setPublisherCode('');
    setMode(next);
  }
  const field = (id: string, label: string, input: ReactNode, aside?: ReactNode) => <div className="login-field">
    <div className="login-label-row"><Label htmlFor={id}>{label}</Label>{aside}</div>{input}
  </div>;
  if (String(mode) === 'login') return <SignInPage workspace minLength={12} maxLength={256}
    busy={pending} error={error} notice={notice} onSubmit={submit} recover={() => navigate('recover')}
    options={<button type="button" data-action="secondary" onClick={() => navigate('setup-link')}>Set up a new workspace</button>} />;
  return <main className="login-shell">
    <div className="login-column">
      <div className="login-brand"><span data-ui="brand-mark" data-auth="" aria-hidden="true"><AppMarkImage unoptimized data-brand-mark="" src="/product-mark.svg?v=1703ea174cae" width={28} height={28} alt="" /></span><span data-ui="brand-name">Neander Performance Reviews</span></div>
      <Card className="login-card">
        <div className="login-header">
          <h1 ref={title} tabIndex={-1}>{headings[mode]}</h1>
          <p>{mode==='redeem'?(link.kind==='invite'?'Set your password to join your Neander Performance Reviews workspace.':'Choose a new password for your Neander Performance Reviews account.'):descriptions[mode]}</p>
        </div>
        <form className="login-form" method="post" onSubmit={submit}>
          {mode !== 'redeem' && <>
            {mode !== 'setup-link' && field('company', 'Workspace ID', <Input id="company" name="company" required autoComplete="organization"/>)}
            {field('email', 'Email', <Input id="email" name="email" type="email" required autoComplete="username"/>)}
          </>}
          {mode === 'setup' && <>
            {field('companyName', 'Company name', <Input id="companyName" name="companyName" required/>)}
            {field('name', 'Your name', <Input id="name" name="name" autoComplete="name" required/>)}
          </>}
          {mode !== 'recover' && mode !== 'setup-link' && field('password', 'Password',
            <Input id="password" name="password" type="password" minLength={12} maxLength={256} required autoComplete={mode === 'login' ? 'current-password' : 'new-password'}/>,
            mode === 'login' && <button type="button" className="login-forgot" onClick={() => navigate('recover')}>Forgot password?</button>)}
          {(error || notice) && <div ref={feedback} tabIndex={-1}>
            {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
            {notice && <p role="status">{notice}</p>}
          </div>}
          <Button type="submit" className="login-submit" disabled={pending}>{pending ? 'Please wait…' : submitLabels[mode]}</Button>
        </form>
        <div className="login-options">
          {mode === 'login'
            ? <Button variant="secondary" onClick={() => navigate('setup-link')}>Set up a new workspace</Button>
            : <Button variant="secondary" onClick={() => navigate('login')}>Back to sign in</Button>}
          {mode==='setup'&&<Button variant="ghost" onClick={() => navigate('setup-link')}>Request a new sign-in link</Button>}
        </div>
      </Card>
      <p className="login-footer">Thoughtful feedback. Clear next steps.</p>
    </div>
  </main>;
}
