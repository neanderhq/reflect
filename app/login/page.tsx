'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { safeRedirect } from '@/lib/safe-redirect';
import { Layers3 } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type Mode = 'login' | 'recover' | 'setup-link' | 'setup' | 'redeem';
const headings = { login: 'Sign in', recover: 'Recover access', 'setup-link': 'Set up a workspace', setup: 'Create your workspace', redeem: 'Set a password' };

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
        INVALID_CREDENTIALS: 'Check your workspace, email and password. If you already use Reflect with this email, use that password.',
        WORKSPACE_EXISTS: 'This app already has a workspace. Sign in with your staff account.',
        WORKSPACE_ID_RESERVED: 'Choose a different workspace ID.',
        SETUP_NOT_AUTHORIZED: 'Use the email address you published with in Neander.',
        PUBLISHER_LINK_INVALID: 'This sign-in link is invalid or expired. Request a new link.',
        PUBLISH_FIRST: 'Publish in Neander before setting up Reflect.',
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
  return <main className="login-shell">
    <div className="brand"><span className="brand-symbol"><Layers3 size={24}/></span> Reflect</div>
    <Card>
      <CardHeader><CardTitle><h1 ref={title} tabIndex={-1} className="text-2xl font-semibold tracking-tight">{headings[mode]}</h1></CardTitle>
        {mode==='setup-link'&&<p className="text-sm text-muted-foreground">Use the email address you published with in Neander.</p>}
        {mode==='setup'&&<p className="text-sm text-muted-foreground">Use the email that received the link and choose a password for your HR administrator account.</p>}
        {mode==='redeem'&&<p className="text-sm text-muted-foreground">{link.kind==='invite'?'Set your password to join your Reflect workspace.':'Choose a new password for your Reflect account.'}</p>}</CardHeader>
      <CardContent>
        <form className="form-stack" method="post" onSubmit={submit}>
          {mode !== 'redeem' && <>
            {mode !== 'setup-link' && <><Label htmlFor="company">Workspace ID</Label><Input id="company" name="company" required autoComplete="organization"/></>}
            <Label htmlFor="email">Email</Label><Input id="email" name="email" type="email" required autoComplete="username"/>
          </>}
          {mode === 'setup' && <>
            <Label htmlFor="companyName">Company name</Label><Input id="companyName" name="companyName" required/>
            <Label htmlFor="name">Your name</Label><Input id="name" name="name" autoComplete="name" required/>
          </>}
          {mode !== 'recover' && mode !== 'setup-link' && <>
            <Label htmlFor="password">Password</Label><Input id="password" name="password" type="password"
              minLength={12} maxLength={256} required autoComplete={mode === 'login' ? 'current-password' : 'new-password'}/>
          </>}
          {(error || notice) && <div ref={feedback} tabIndex={-1}>
            {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
            {notice && <p role="status">{notice}</p>}
          </div>}
          <Button type="submit" disabled={pending}>{pending ? 'Please wait…' : mode === 'setup-link' ? 'Send sign-in link' : headings[mode]}</Button>
        </form>
        <div className="login-options">
          {mode === 'login'
            ? <><Button variant="link" onClick={() => navigate('recover')}>Forgot password</Button>
              <Button variant="link" onClick={() => navigate('setup-link')}>Set up a new workspace</Button></>
            : <Button variant="link" onClick={() => navigate('login')}>Back to sign in</Button>}
          {mode==='setup'&&<Button variant="link" onClick={() => navigate('setup-link')}>Request a new sign-in link</Button>}
        </div>
      </CardContent>
    </Card>
  </main>;
}
