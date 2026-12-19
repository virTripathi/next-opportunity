import React, { useState, useEffect } from 'react';
import { Eye, EyeOff, ArrowLeft } from 'lucide-react';
import { api } from '../api/client';
import { navigateTo } from '../router/router';
import { BrandMark } from './BrandMark';
import { Button } from './ui/button';
import { Input } from './ui/input';

interface AuthPageProps {
  onSuccess: (user: any) => void;
  onBack?: () => void;
  initialMode?: 'login' | 'signup';
  registrationAllowed?: boolean;
  hasAdmin?: boolean;
  edition?: 'community' | 'pro';
  deferStatusFetch?: boolean;
  initialError?: string;
}

export const AuthPage: React.FC<AuthPageProps> = ({
  onSuccess,
  onBack,
  initialMode = 'login',
  registrationAllowed,
  hasAdmin = true,
  edition,
  deferStatusFetch = false,
  initialError,
}) => {
  const [canRegister, setCanRegister] = useState<boolean>(registrationAllowed ?? true);
  const [resolvedEdition, setResolvedEdition] = useState<'community' | 'pro'>(
    edition ?? 'community',
  );
  const [mode, setMode] = useState<'login' | 'signup'>(() => {
    if (registrationAllowed === false) return 'login';
    if (!hasAdmin) return 'signup';
    return initialMode;
  });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(initialError || null);

  useEffect(() => {
    if (initialError) {
      setErrorMsg(initialError);
    }
  }, [initialError]);

  useEffect(() => {
    if (edition) {
      setResolvedEdition(edition);
    }
    if (registrationAllowed !== undefined) {
      setCanRegister(registrationAllowed);
      if (!registrationAllowed) {
        setMode('login');
      } else if (!hasAdmin) {
        setMode('signup');
      }
    } else if (!deferStatusFetch) {
      api
        .getAuthStatus()
        .then((status) => {
          setResolvedEdition(status.edition);
          setCanRegister(status.registrationAllowed);
          if (!status.registrationAllowed) {
            setMode('login');
          } else if (!status.hasAdmin) {
            setMode('signup');
          }
        })
        .catch(() => {});
    }
  }, [registrationAllowed, hasAdmin, edition, deferStatusFetch]);

  // Keep resolvedEdition referenced cleanly if future edition-specific controls are added
  void resolvedEdition;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) {
      setErrorMsg('Please enter your email address');
      return;
    }
    if (!password) {
      setErrorMsg('Please enter your password');
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);

    try {
      if (mode === 'signup') {
        const res = await api.register({
          email,
          password,
          name: name.trim() || email.split('@')[0],
        });
        onSuccess(res.user);
      } else {
        const res = await api.login({ email, password });
        onSuccess(res.user);
      }
    } catch (err: any) {
      if (
        err.message?.includes('single user') ||
        err.message?.includes('Registration is disabled')
      ) {
        setMode('login');
        setCanRegister(false);
        setErrorMsg(
          'Community Edition is locked for a single user. Please log in with the administrator account.',
        );
      } else if (
        err.message?.includes('already exists') ||
        err.message?.includes('already registered')
      ) {
        setMode('login');
        setErrorMsg('An account with this email already exists. Please log in.');
      } else if (
        err.message?.includes('Invalid credentials') ||
        err.message?.includes('not found')
      ) {
        setErrorMsg('Invalid email or password.');
      } else {
        setErrorMsg(err.message || 'Authentication request failed. Please try again.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '32px 16px',
        backgroundColor: 'var(--bg-page)',
      }}
    >
      <div
        style={{
          maxWidth: 420,
          width: '100%',
          backgroundColor: 'var(--bg-card, #ffffff)',
          borderRadius: 'var(--vira-radius, 0.75rem)',
          border: '1px solid var(--border-subtle, #e2e8f0)',
          boxShadow: 'var(--shadow-card, 0 1px 3px rgba(15, 23, 42, 0.05))',
          padding: '32px',
          position: 'relative',
        }}
      >
        {/* Back Link */}
        {onBack && (
          <button
            onClick={onBack}
            style={{
              position: 'absolute',
              top: 24,
              left: 24,
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              background: 'transparent',
              border: 'none',
              color: 'var(--text-dim, #64748b)',
              cursor: 'pointer',
              fontSize: '0.82rem',
              fontWeight: 500,
            }}
          >
            <ArrowLeft size={16} /> Back
          </button>
        )}

        {/* Wordmark & Heading */}
        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          <div style={{ marginBottom: 2 }}>
            <BrandMark size={24} wordmarkSize="1.05rem" centered />
          </div>

          <h1
            style={{
              fontSize: '1.5rem',
              fontWeight: 700,
              color: 'var(--text-main, #0f172a)',
              marginTop: 8,
              letterSpacing: '-0.02em',
            }}
          >
            {!hasAdmin && mode === 'signup'
              ? 'Administrator setup'
              : mode === 'signup'
                ? 'Create account'
                : 'Sign in'}
          </h1>
          <p style={{ fontSize: '0.84rem', color: 'var(--text-dim, #475569)', marginTop: 4 }}>
            {!hasAdmin && mode === 'signup'
              ? 'Create the initial administrator account'
              : mode === 'signup'
                ? 'Enter your details to get started'
                : 'Enter your account credentials'}
          </p>
        </div>

        {/* Mode Switcher Tabs (Only displayed when registration is available) */}
        {canRegister && (
          <div
            style={{
              display: 'flex',
              backgroundColor: 'var(--bg-card-subtle, #f1f5f9)',
              borderRadius: 'var(--vira-radius-sm, 8px)',
              padding: 3,
              marginBottom: 20,
              border: '1px solid var(--border-subtle, #e2e8f0)',
            }}
          >
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErrorMsg(null);
              }}
              style={{
                flex: 1,
                padding: '7px 14px',
                border: 'none',
                borderRadius: 6,
                fontSize: '0.84rem',
                fontWeight: 600,
                cursor: 'pointer',
                backgroundColor: mode === 'login' ? 'var(--bg-card, #ffffff)' : 'transparent',
                color: mode === 'login' ? 'var(--text-main, #0f172a)' : 'var(--text-dim, #64748b)',
                boxShadow: mode === 'login' ? '0 1px 2px rgba(15, 23, 42, 0.08)' : 'none',
                transition: 'all 0.15s ease',
              }}
            >
              Log In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setErrorMsg(null);
              }}
              style={{
                flex: 1,
                padding: '7px 14px',
                border: 'none',
                borderRadius: 6,
                fontSize: '0.84rem',
                fontWeight: 600,
                cursor: 'pointer',
                backgroundColor: mode === 'signup' ? 'var(--bg-card, #ffffff)' : 'transparent',
                color: mode === 'signup' ? 'var(--text-main, #0f172a)' : 'var(--text-dim, #64748b)',
                boxShadow: mode === 'signup' ? '0 1px 2px rgba(15, 23, 42, 0.08)' : 'none',
                transition: 'all 0.15s ease',
              }}
            >
              Create Account
            </button>
          </div>
        )}

        {/* Error Notice */}
        {errorMsg && (
          <div
            role="alert"
            style={{
              padding: '10px 14px',
              borderRadius: 'var(--vira-radius-sm, 10px)',
              backgroundColor: 'rgba(239, 68, 68, 0.1)',
              border: '1px solid rgba(239, 68, 68, 0.25)',
              color: 'var(--status-red-text, #b91c1c)',
              fontSize: '0.8rem',
              marginBottom: 16,
              lineHeight: 1.4,
            }}
          >
            {errorMsg}
          </div>
        )}

        {/* Form Inputs */}
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {mode === 'signup' && (
            <div>
              <label
                htmlFor="auth-full-name"
                style={{
                  fontSize: '0.76rem',
                  fontWeight: 600,
                  color: 'var(--text-dim)',
                  marginBottom: 4,
                  display: 'block',
                }}
              >
                Full Name
              </label>
              <Input
                id="auth-full-name"
                name="name"
                type="text"
                autoComplete="name"
                placeholder="Full name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
          )}

          <div>
            <label
              htmlFor="auth-email"
              style={{
                fontSize: '0.76rem',
                fontWeight: 600,
                color: 'var(--text-dim)',
                marginBottom: 4,
                display: 'block',
              }}
            >
              Email address
            </label>
            <Input
              id="auth-email"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoFocus
            />
          </div>

          <div>
            <label
              htmlFor="auth-password"
              style={{
                fontSize: '0.76rem',
                fontWeight: 600,
                color: 'var(--text-dim)',
                marginBottom: 4,
                display: 'block',
              }}
            >
              {mode === 'signup' ? 'Create Password' : 'Password'}
            </label>
            <div style={{ position: 'relative' }}>
              <Input
                id="auth-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                style={{ paddingRight: 44 }}
              />
              <button
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword(!showPassword)}
                style={{
                  position: 'absolute',
                  right: 4,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  width: 36,
                  height: 36,
                  borderRadius: 6,
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-dim)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <Button
            type="submit"
            disabled={isLoading}
            style={{
              width: '100%',
              padding: '0.75rem',
              fontSize: '0.95rem',
              borderRadius: 'var(--vira-radius-sm, 8px)',
              marginTop: 4,
            }}
          >
            {isLoading
              ? 'Processing...'
              : !hasAdmin && mode === 'signup'
                ? 'Complete Admin Setup'
                : mode === 'signup'
                  ? 'Sign Up'
                  : 'Log In'}
          </Button>
        </form>

        <div style={{ marginTop: 18, textAlign: 'center' }}>
          <a
            href="/extension"
            onClick={(e) => {
              e.preventDefault();
              onBack?.();
              navigateTo('extension');
            }}
            style={{
              fontSize: '0.82rem',
              color: 'var(--accent-text, #4338ca)',
              textDecoration: 'none',
              fontWeight: 500,
            }}
          >
            Download Chrome Extension
          </a>
        </div>
      </div>
    </main>
  );
};
