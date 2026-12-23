import { useState, useEffect } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import type { AuthStatusResponse, AuthUser } from '@nextop/shared-types';
import { api } from '../api/client';
import { PublicBrand } from './LandingPage';
import { signupLabel } from './signupLabel';

interface AuthPageProps {
  onSuccess: (user: AuthUser) => void;
  onBack?: () => void;
  mode: 'login' | 'signup' | 'verify';
  status: AuthStatusResponse | null;
  initialError?: string;
}

function PasswordField({
  label,
  login = false,
  confirm = false,
}: {
  label: string;
  login?: boolean;
  confirm?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const id = confirm ? 'confirm' : 'password';
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <div className="password-entry">
        <input
          id={id}
          name={id}
          type={visible ? 'text' : 'password'}
          autoComplete={login ? 'current-password' : 'new-password'}
          required
          aria-describedby={!login && !confirm ? 'password-help' : undefined}
        />
        <button
          type="button"
          aria-label={(visible ? 'Hide ' : 'Show ') + label.toLowerCase()}
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
    </div>
  );
}

const bindingKey = 'nextop-verification';
function getBinding() {
  const stored = localStorage.getItem(bindingKey);
  if (!stored) return;
  const [expires, value] = stored.split(':');
  if (Number(expires) > Date.now()) return value;
  localStorage.removeItem(bindingKey);
}

export function AuthPage({ mode, status, onSuccess, onBack, initialError }: AuthPageProps) {
  const signup = mode === 'signup';
  const verify = mode === 'verify';
  const [token] = useState(() => window.location.hash.slice(1));
  const [binding, setBinding] = useState(() => (verify ? getBinding() : undefined));
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [mismatch, setMismatch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [resent, setResent] = useState(false);
  const allowed = status?.registrationAllowed;
  const title = email
    ? 'Check your inbox'
    : verify
      ? 'Verify your email'
      : !signup
        ? 'Sign in'
        : !status
          ? 'Registration'
          : allowed
            ? signupLabel(status)
            : 'Registration closed';

  useEffect(() => {
    if (!cooldown) return;
    const timer = setTimeout(() => setCooldown(cooldown - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setResent(false);
    const fields = new FormData(event.currentTarget);
    const password = String(fields.get('password') ?? '');
    const address = String(fields.get('email') ?? '')
      .trim()
      .toLowerCase();
    try {
      if (email) {
        if (!binding) throw new Error('Start registration again to request a new link.');
        await api.resendVerification(email, binding);
        localStorage.setItem(bindingKey, Date.now() + 1800000 + ':' + binding);
        setCooldown(60);
        setResent(true);
        return;
      }
      if (verify) {
        const result = await api.verifyEmail({ token, binding, password: password || undefined });
        localStorage.removeItem(bindingKey);
        window.history.replaceState(null, '', '/verify-email');
        onSuccess(result.user);
        return;
      }
      if (!signup) {
        onSuccess((await api.login({ email: address, password })).user);
        return;
      }
      if (!allowed) return;
      if (
        Array.from(password).length < 15 ||
        Array.from(password).length > 128 ||
        new Set(password).size === 1
      )
        throw new Error('Use 15–128 characters and avoid repeated characters.');
      if (password !== fields.get('confirm')) throw new Error('Passwords do not match.');
      const result = await api.register({
        name: String(fields.get('name')).trim(),
        email: address,
        password,
      });
      if ('verificationRequired' in result) {
        localStorage.setItem(bindingKey, Date.now() + 1800000 + ':' + result.binding);
        setBinding(result.binding);
        setEmail(address);
        setCooldown(60);
      } else onSuccess(result.user);
    } catch (err) {
      if (verify) setBinding(undefined);
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="public-site auth-shell">
      <PublicBrand />
      <section>
        <h1>{title}</h1>
        <form
          onSubmit={submit}
          onInput={(event) => {
            if (!signup || email) return;
            const data = new FormData(event.currentTarget);
            setMismatch(
              Boolean(data.get('confirm')) && data.get('confirm') !== data.get('password'),
            );
            setError('');
          }}
        >
          {email ? (
            <>
              <p>
                Check <strong>{email}</strong> for the next step. Verification links expire after 30
                minutes.
              </p>
              {resent && <p role="status">New email accepted for delivery.</p>}
              <button className="public-action" disabled={busy || cooldown > 0}>
                Resend verification email{cooldown > 0 ? ' (' + cooldown + 's)' : ''}
              </button>
              <a href="/register">Change email address</a>
            </>
          ) : verify ? (
            <>
              {token ? (
                <>
                  {!binding && <PasswordField login label="Registration password" />}
                  <button className="public-action" disabled={busy}>
                    {busy ? 'Verifying…' : 'Confirm registration'}
                  </button>
                </>
              ) : (
                <p role="alert">Open the verification link from your email.</p>
              )}
              <a href="/register">Start registration again</a>
            </>
          ) : signup && !allowed ? (
            <p>
              {status
                ? 'New registrations are unavailable.'
                : !initialError && 'Checking registration…'}
            </p>
          ) : (
            <>
              {signup && (
                <div>
                  <label htmlFor="name">Full name</label>
                  <input id="name" name="name" autoComplete="name" required maxLength={100} />
                </div>
              )}
              <div>
                <label htmlFor="email">Email address</label>
                <input
                  id="email"
                  type="email"
                  name="email"
                  autoComplete="email"
                  required
                  maxLength={255}
                />
              </div>
              <PasswordField label="Password" login={!signup} />
              {signup && (
                <>
                  <small id="password-help">
                    Use 15–128 characters. A unique passphrase works well.
                  </small>
                  <PasswordField label="Confirm password" confirm />
                </>
              )}
              <button className="public-action" disabled={busy}>
                {busy
                  ? 'Please wait…'
                  : !signup
                    ? 'Log in'
                    : status?.hostedBeta
                      ? 'Verify email'
                      : status?.hasAdmin
                        ? 'Create account'
                        : 'Complete Admin Setup'}
              </button>
            </>
          )}
          {mismatch && !error && <p role="alert">Passwords do not match.</p>}
          {(error || initialError) && <p role="alert">{error || initialError}</p>}
        </form>
        {signup || verify ? (
          <p>
            Already registered? <a href="/login">Log in</a>
          </p>
        ) : status && allowed ? (
          <p>
            New to Nextop? <a href="/register">{signupLabel(status)}</a>
          </p>
        ) : null}
        <a
          href="/extension"
          onClick={
            onBack
              ? (event) => {
                  event.preventDefault();
                  onBack();
                }
              : undefined
          }
        >
          Download Chrome Extension
        </a>
      </section>
    </main>
  );
}
