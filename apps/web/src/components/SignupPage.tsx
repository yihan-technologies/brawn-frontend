import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, Copy, Download, KeyRound, RadioTower, ShieldCheck } from 'lucide-react';
import {
  parseEmailInviteContext,
  parseMagicInviteHash,
  parseOpenSignupContext,
  previewMagicInvite,
  redeemMagicInvite,
  type MagicInviteContext,
  type MagicInvitePreview,
  type RedeemMagicResult,
} from '@brawn/live';
import { copyText } from '../lib/clipboard';
import { useToast } from '../lib/toast';
import { EmailInviteSignup } from './EmailInviteSignup';

/**
 * Public signup dispatcher. Magic links keep their bearer token in the hash;
 * email invitations arrive as `?invite=` plus the same network-locator hash.
 */
export function SignupPage({ onDone }: { onDone: () => void }) {
  const emailContext = useMemo(
    () => parseEmailInviteContext(window.location.search, window.location.hash),
    [],
  );
  if (emailContext) return <EmailInviteSignup context={emailContext} onDone={onDone} />;
  const openContext = parseOpenSignupContext(window.location.search, window.location.hash);
  if (openContext) return <EmailInviteSignup context={openContext} onDone={onDone} mode="open" />;
  return <MagicSignupPage onDone={onDone} />;
}

/**
 * Unauthenticated public-key signup. The magic token and network locator are
 * read directly from location.hash, so they never reach an HTTP server or log.
 */
function MagicSignupPage({ onDone }: { onDone: () => void }) {
  const { notify } = useToast();
  const context = useMemo<MagicInviteContext | null>(() => parseMagicInviteHash(window.location.hash), []);
  const [preview, setPreview] = useState<MagicInvitePreview | null>(null);
  const [loading, setLoading] = useState(Boolean(context));
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(context ? '' : 'This signup link is incomplete or invalid.');
  const [result, setResult] = useState<RedeemMagicResult | null>(null);
  const [savedBundle, setSavedBundle] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!context) return;
    let cancelled = false;
    setLoading(true);
    previewMagicInvite(context)
      .then((value) => {
        if (cancelled) return;
        if (!value.valid) {
          setError('This invitation expired, was revoked, or has already been used.');
          return;
        }
        setPreview(value);
      })
      .catch((previewError) => {
        if (!cancelled) setError(previewError instanceof Error ? previewError.message : 'Could not validate this signup link.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [context]);

  async function submit(): Promise<void> {
    if (!context) return;
    const clean = username.trim();
    if (!/^[A-Za-z0-9]{1,30}$/.test(clean)) {
      setError('Username must be 1–30 letters or digits.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const redeemed = await redeemMagicInvite(context, clean);
      setResult(redeemed);
      notify('Account created. Save the recovery bundle before leaving this page.', 'success');
    } catch (redeemError) {
      setError(redeemError instanceof Error ? redeemError.message : 'Could not create the account.');
    } finally {
      setBusy(false);
    }
  }

  async function copyBundle(): Promise<void> {
    if (!result) return;
    const ok = await copyText(result.recoveryBundle);
    if (ok) {
      setCopied(true);
      setSavedBundle(true);
      window.setTimeout(() => setCopied(false), 1800);
      notify('Recovery bundle copied. Store it like a password.', 'success');
    } else {
      setError('Could not copy the bundle. Select the text and copy it manually.');
    }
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
    setSavedBundle(true);
  }

  if (result) {
    return (
      <main className="signup-page" aria-label="Account created">
        <div className="signup-card signup-card--wide">
          <span className="signup-icon" aria-hidden="true"><Check size={24} /></span>
          <p className="eyebrow">Public-key account created</p>
          <h1>Your keys stay with you.</h1>
          <p className="signup-lede">
            The key manager created Comunitis account <code>{result.accountId}</code> for your public key. It never received your
            private keys. Save the recovery bundle now — it is not stored anywhere else.
          </p>

          <div className="callout callout--warning">
            <ShieldCheck size={17} aria-hidden="true" />
            <div>
              <strong>Workspace access is granted separately</strong>
              <p>
                This one-time link is consumed. A workspace owner or admin must assign your Brawn member role before you can open
                channels. Once they do, connect using the recovery bundle saved below.
              </p>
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
              <button type="button" className="secondary-button" onClick={downloadBundle}>
                <Download size={15} /> Download bundle
              </button>
            </div>
          </div>

          <div className="signup-footer">
            <button type="button" className="primary-button" disabled={!savedBundle} onClick={onDone}>
              I saved my bundle — continue
            </button>
            <span className="settings-muted">Keep this page open until the bundle is saved.</span>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="signup-page" aria-label="Create account from magic link">
      <div className="signup-card">
        <button type="button" className="text-button signup-back" onClick={onDone}>
          <ArrowLeft size={14} /> Back to Brawn
        </button>
        <span className="signup-icon" aria-hidden="true"><KeyRound size={24} /></span>
        <p className="eyebrow">Single-use public-key signup</p>
        <h1>{preview?.community ? `Join ${preview.community}` : 'Create your Comunitis account'}</h1>
        <p className="signup-lede">
          Your browser generates fresh signing and account keys. Only public keys and proofs are sent to the key manager; the magic
          link is consumed once.
        </p>

        {loading ? (
          <div className="signup-loading"><span className="loading-dot" aria-hidden="true" /> Checking this one-time link…</div>
        ) : error && !preview ? (
          <div className="callout callout--warning">
            <ShieldCheck size={17} aria-hidden="true" />
            <div>
              <strong>This link cannot be used</strong>
              <p>{error}</p>
            </div>
          </div>
        ) : (
          <>
            {preview?.scope ? (
              <div className="signup-scope">
                <span>Invitation scope</span>
                <code>{preview.scope}</code>
              </div>
            ) : null}
            <label className="field">
              <span>Comunitis username</span>
              <input
                className="text-input"
                autoComplete="username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder="1–30 letters or digits"
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void submit();
                }}
              />
            </label>
            {error ? <p className="form-error" role="alert">{error}</p> : null}
            <button type="button" className="primary-button signup-submit" disabled={busy || !username.trim()} onClick={() => void submit()}>
              <RadioTower size={16} /> {busy ? 'Creating keys and account…' : 'Create account with this key'}
            </button>
            <p className="signup-disclaimer">
              The link is single-use and is claimed by the first browser key that starts signup. If it leaks, revoke it in workspace
              settings before use. This creates an account; it does not sign you in automatically.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
