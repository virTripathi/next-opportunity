import React, { useState, useEffect } from 'react';
import { Sparkles, Eye, EyeOff, ArrowLeft } from 'lucide-react';
import { api } from '../api/client';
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
    <div
      style={{
        minHeight: 'calc(100vh - 70px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '32px 16px',
        backgroundColor: 'var(--bg-page)',
      }}
    >
      <div
        style={{
          maxWidth: 480,
          width: '100%',
          backgroundColor: 'var(--bg-card, rgba(255, 255, 255, 0.95))',
          borderRadius: 'var(--vira-radius, 1rem)',
          border: '1px solid var(--border-subtle, rgba(124, 58, 237, 0.2))',
          boxShadow: 'var(--vira-shadow-lg, 0 8px 40px rgba(124, 58, 237, 0.2))',
          backdropFilter: 'blur(20px)',
          WebkitBackdropFilter: 'blur(20px)',
          padding: '32px',
          position: 'relative',
          animation: 'slideUp 0.3s cubic-bezier(0.4, 0, 0.2, 1) both',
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
              color: 'var(--text-dim, #6b7280)',
              cursor: 'pointer',
              fontSize: '0.82rem',
              fontWeight: 500,
            }}
          >
            <ArrowLeft size={16} /> Back
          </button>
        )}

        {/* Brand Icon */}
        <div style={{ textAlign: 'center', marginTop: 12, marginBottom: 16 }}>
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: '50%',
              background:
                'linear-gradient(135deg, var(--vira-accent, #7c3aed) 0%, var(--vira-accent-light, #a855f7) 100%)',
              color: '#ffffff',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 4px 16px var(--vira-accent-glow, rgba(124, 58, 237, 0.25))',
            }}
          >
            <Sparkles size={24} />
          </div>

          <h2
            style={{
              fontSize: '1.5rem',
              fontWeight: 700,
              color: 'var(--text-main, #000000)',
              marginTop: 14,
              letterSpacing: '-0.02em',
            }}
          >
            {!hasAdmin
              ? resolvedEdition === 'pro'
                ? 'Initialize Workspace'
                : 'Setup Community Instance'
              : mode === 'signup'
                ? 'Create an account'
                : 'Log in'}
          </h2>
          <p style={{ fontSize: '0.84rem', color: 'var(--text-dim, #6b7280)', marginTop: 4 }}>
            {!hasAdmin
              ? 'Initialize your administrator account'
              : resolvedEdition === 'pro'
                ? 'Sign in with your account credentials'
                : 'Local-first zero-leakage job discovery platform'}
          </p>
        </div>

        {/* Mode Switcher Tabs (Only displayed when registration is available) */}
        {canRegister ? (
          <div
            style={{
              display: 'flex',
              backgroundColor: 'var(--bg-card-subtle, rgba(243, 244, 246, 0.8))',
              borderRadius: 'var(--vira-radius-full, 9999px)',
              padding: 3,
              marginBottom: 20,
              border: '1px solid var(--border-subtle, rgba(124, 58, 237, 0.12))',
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
                borderRadius: 'var(--vira-radius-full, 9999px)',
                fontSize: '0.84rem',
                fontWeight: 600,
                cursor: 'pointer',
                backgroundColor: mode === 'login' ? 'var(--bg-card, #ffffff)' : 'transparent',
                color:
                  mode === 'login' ? 'var(--vira-accent, #7c3aed)' : 'var(--text-dim, #6b7280)',
                boxShadow: mode === 'login' ? '0 1px 3px rgba(0, 0, 0, 0.1)' : 'none',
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
                borderRadius: 'var(--vira-radius-full, 9999px)',
                fontSize: '0.84rem',
                fontWeight: 600,
                cursor: 'pointer',
                backgroundColor: mode === 'signup' ? 'var(--bg-card, #ffffff)' : 'transparent',
                color:
                  mode === 'signup' ? 'var(--vira-accent, #7c3aed)' : 'var(--text-dim, #6b7280)',
                boxShadow: mode === 'signup' ? '0 1px 3px rgba(0, 0, 0, 0.1)' : 'none',
                transition: 'all 0.15s ease',
              }}
            >
              Create Account
            </button>
          </div>
        ) : (
          <div
            style={{
              marginBottom: 20,
              padding: '7px 12px',
              borderRadius: 'var(--vira-radius-sm, 8px)',
              backgroundColor: 'var(--bg-card-subtle, rgba(243, 244, 246, 0.8))',
              border: '1px solid var(--border-subtle, rgba(124, 58, 237, 0.12))',
              fontSize: '0.78rem',
              color: 'var(--text-dim, #6b7280)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            <span>Community Edition • Single User Instance</span>
          </div>
        )}

        {/* Error Notice */}
        {errorMsg && (
          <div
            style={{
              padding: '10px 14px',
              borderRadius: 'var(--vira-radius-sm, 10px)',
              backgroundColor: 'rgba(239, 68, 68, 0.1)',
              border: '1px solid rgba(239, 68, 68, 0.25)',
              color: '#ef4444',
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
                style={{ paddingRight: 38 }}
              />
              <button
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword(!showPassword)}
                style={{
                  position: 'absolute',
                  right: 10,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-dim)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          {resolvedEdition !== 'pro' && (
            <p
              style={{
                fontSize: '0.74rem',
                color: 'var(--text-dim, #6b7280)',
                lineHeight: 1.45,
                marginTop: 2,
              }}
            >
              Your credentials and profiles are stored strictly on your local machine.
            </p>
          )}

          <Button
            type="submit"
            disabled={isLoading}
            style={{
              width: '100%',
              padding: '0.75rem',
              fontSize: '0.95rem',
              borderRadius: 'var(--vira-radius-sm, 10px)',
              marginTop: 4,
            }}
          >
            {isLoading
              ? 'Processing...'
              : !hasAdmin
                ? 'Complete Admin Setup'
                : mode === 'signup'
                  ? 'Sign Up'
                  : 'Log In'}
          </Button>
        </form>
      </div>
    </div>
  );
};
