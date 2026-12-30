import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Copy, Download, KeyRound, Mail, ShieldCheck } from 'lucide-react';
import {
  EmailInviteSession,
  type MagicInviteContext,
  type RedeemMagicResult,
} from '@brawn/live';
import { copyText } from '../lib/clipboard';
import { useToast } from '../lib/toast';

/** Email-bound key-manager invitation signup: verify email, then create local keys. */
export function EmailInviteSignup({
  context,
  onDone,
  mode = 'invite',
}: {
  context: MagicInviteContext;
  onDone: () => void;
  mode?: 'invite' | 'open';
}) {
  const { notify } = useToast();
  const sessionRef = useRef<EmailInviteSession | null>(null);
  const [session, setSession] = useState<EmailInviteSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [step, setStep] = useState<'email' | 'code' | 'done'>('email');
  const [challenge, setChallenge] = useState<{ id: string; text?: string; image?: string } | null>(null);
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState('');
  const [result, setResult] = useState<RedeemMagicResult | null>(null);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (mode === 'open' ? EmailInviteSession.openDirect(context) : EmailInviteSession.open(context))
      .then(async (opened) => {
        if (cancelled) {
          await opened.close();
          return;
        }
        sessionRef.current = opened;
        setSession(opened);
        if (opened.status.captcha_enabled && opened.status.provider !== 'turnstile') {
          setChallenge(await opened.captcha('text'));
        }
      })
      .catch((openError) => {
        if (!cancelled) setError(openError instanceof Error ? openError.message : 'Could not open this invitation.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      void sessionRef.current?.close();
    };
  }, [context, mode]);

  async function sendCode(): Promise<void> {
    if (!session) return;
    setBusy('code');
    setError('');
    try {
      const enabled = session.status.captcha_enabled;
      if (enabled && !challenge && session.status.provider !== 'turnstile') {
        const next = await session.captcha('text');
        setChallenge(next);
        setError('Answer the new challenge and try again.');
        return;
      }
      const captcha = enabled && challenge ? { id: challenge.id, answer: captchaAnswer.trim() } : {};
      if (mode === 'open') await session.sendDirectCode(email, captcha);
      else await session.sendCode(captcha);
      setStep('code');
      notify(`Verification code sent to ${session.invitedEmail}.`, 'success');
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : 'Could not send the verification code.');
    } finally {
      setBusy('');
    }
  }

  async function verify(): Promise<void> {
    if (!session) return;
    if (!/^\d{6}$/.test(code.trim())) {
      setError('Enter the six-digit code from the email.');
      return;
    }
    if (!/^[A-Za-z0-9]{1,30}$/.test(username.trim())) {
      setError('Username must be 1–30 letters or digits.');
      return;
    }
    setBusy('verify');
    setError('');
    try {
      const next = await session.verifyAndCreate(code, username);
      setResult(next);
      setSaved(false);
      setStep('done');
      notify('Account created. Save the recovery bundle before leaving.', 'success');
    } catch (verifyError) {
      setError(verifyError instanceof Error ? verifyError.message : 'Could not create the account.');
    } finally {
      setBusy('');
    }
  }

  async function copyBundle(): Promise<void> {
    if (!result) return;
    if (await copyText(result.recoveryBundle)) {
      setCopied(true);
      setSaved(true);
      window.setTimeout(() => setCopied(false), 1800);
    } else setError('Select the bundle text and copy it manually.');
  }

  function downloadBundle(): void {
    if (!result) return;
    const blob = new Blob([result.recoveryBundle], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `brawn-account-${result.username}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setSaved(true);
  }

  if (step === 'done' && result) {
    return (
      <main className="signup-page" aria-label="Account created">
        <div className="signup-card signup-card--wide">
          <span className="signup-icon" aria-hidden="true"><Check size={24} /></span>
          <p className="eyebrow">Account created</p>
          <h1>Save your key, then meet your team.</h1>
          <p className="signup-lede">
            {session?.invitedEmail} is verified and Comunitis account <code>{result.accountId}</code> is linked to your public key.
          </p>
          <div className="callout callout--warning">
            <ShieldCheck size={17} aria-hidden="true" />
            <div>
              <strong>Workspace access is granted by an owner or admin</strong>
              <p>Once your Brawn role is assigned, connect with this bundle. The invitation itself is single-use and has been consumed.</p>
            </div>
          </div>
          <div className="signup-bundle">
            <div className="signup-bundle__head">
              <strong>Recovery bundle</strong>
              <span className="status-pill status-pill--warn">contains private keys</span>
            </div>
            <textarea className="text-input mono-input signup-bundle__text" readOnly value={result.recoveryBundle} aria-label="Recovery bundle" onFocus={(event) => event.currentTarget.select()} />
            <div className="signup-actions">
              <button type="button" className="secondary-button" onClick={() => void copyBundle()}>
                {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? 'Copied' : 'Copy bundle'}
              </button>
              <button type="button" className="secondary-button" onClick={downloadBundle}><Download size={15} /> Download bundle</button>
            </div>
          </div>
          <div className="signup-footer">
            <button type="button" className="primary-button" disabled={!saved} onClick={onDone}>I saved my bundle — continue</button>
          </div>
        </div>
      </main>
    );
  }

  const needsTurnstile = session?.status.captcha_enabled && session.status.provider === 'turnstile';

  return (
    <main className="signup-page" aria-label="Accept email invitation">
      <div className="signup-card">
        <button type="button" className="text-button signup-back" onClick={onDone}>
          <ArrowLeft size={14} /> Back to Brawn
        </button>
        <span className="signup-icon" aria-hidden="true"><Mail size={24} /></span>
        <p className="eyebrow">{mode === 'open' ? 'Create an account' : 'Email invitation'}</p>
        <h1>{session ? (mode === 'open' ? `Join ${session.community}` : `Join ${session.community}`) : 'Checking your invitation'}</h1>
        {loading ? (
          <div className="signup-loading"><span className="loading-dot" aria-hidden="true" /> Validating the single-use link…</div>
        ) : !session ? (
          <div className="callout callout--warning">
            <ShieldCheck size={17} aria-hidden="true" />
            <div>
              <strong>This invitation cannot be used</strong>
              <p>{error || 'The link is invalid or incomplete.'}</p>
            </div>
          </div>
        ) : (
          <>
            <p className="signup-lede">
              {mode === 'open'
                ? 'Verify your email address, then create your Comunitis account keys locally.'
                : <>This single-use invitation is for <strong>{session.invitedEmail}</strong>. Verify that address, then create your account keys locally.</>}
            </p>
            {error ? <p className="form-error" role="alert">{error}</p> : null}
            {step === 'email' ? (
              <>
                {mode === 'open' ? (
                  <label className="field">
                    <span>Email address</span>
                    <input className="text-input" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" />
                  </label>
                ) : null}
                {session.status.captcha_enabled ? (
                  <div className="signup-scope">
                    <span>Verification challenge</span>
                    {needsTurnstile ? (
                      <p className="form-error">This workspace requires Cloudflare Turnstile, which the Brawn signup page does not embed yet.</p>
                    ) : challenge ? (
                      <>
                        <code>{challenge.text ?? 'Use the challenge image in the Comunitis dashboard.'}</code>
                        <input className="text-input" value={captchaAnswer} onChange={(event) => setCaptchaAnswer(event.target.value)} aria-label="Challenge answer" placeholder="Answer" />
                      </>
                    ) : (
                      <span>Loading challenge…</span>
                    )}
                  </div>
                ) : null}
                <button type="button" className="primary-button signup-submit" disabled={busy === 'code' || needsTurnstile || (mode === 'open' && !email.trim()) || (session.status.captcha_enabled && !captchaAnswer.trim())} onClick={() => void sendCode()}>
                  <Mail size={16} /> {busy === 'code' ? 'Sending code…' : 'Email me a verification code'}
                </button>
              </>
            ) : (
              <>
                <div className="settings-form-grid">
                  <label className="field">
                    <span>Six-digit code</span>
                    <input className="text-input mono-input" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value)} placeholder="123456" />
                  </label>
                  <label className="field">
                    <span>Comunitis username</span>
                    <input className="text-input" autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} placeholder="1–30 letters or digits" />
                  </label>
                </div>
                <button type="button" className="primary-button signup-submit" disabled={busy === 'verify'} onClick={() => void verify()}>
                  <KeyRound size={16} /> {busy === 'verify' ? 'Creating keys and account…' : 'Verify and create account'}
                </button>
                <p className="signup-disclaimer">
                  The code expires in 10 minutes. Your browser generates a fresh signing key and account key; the private halves never
                  leave it.
                </p>
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}
