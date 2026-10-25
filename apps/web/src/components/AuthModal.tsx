import React, { useState, useEffect } from 'react';
import { X, Sparkles, Eye, EyeOff } from 'lucide-react';
import { api } from '../api/client';
import { Button } from './ui/button';
import { Input } from './ui/input';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (user: any) => void;
  initialMode?: 'login' | 'signup';
  registrationAllowed?: boolean;
  hasAdmin?: boolean;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  initialMode = 'login',
  registrationAllowed,
  hasAdmin = true,
}) => {
  const [canRegister, setCanRegister] = useState<boolean>(registrationAllowed ?? true);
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
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    if (registrationAllowed !== undefined) {
      setCanRegister(registrationAllowed);
      if (!registrationAllowed) {
        setMode('login');
      } else if (!hasAdmin) {
        setMode('signup');
      }
    } else {
      api.getAuthStatus()
        .then((status) => {
          setCanRegister(status.registrationAllowed);
          if (!status.registrationAllowed) {
            setMode('login');
          } else if (!status.hasAdmin) {
            setMode('signup');
          }
        })
        .catch(() => {});
    }
  }, [isOpen, registrationAllowed, hasAdmin]);

  if (!isOpen) return null;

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
        const res = await api.register({ email, password, name: name.trim() || email.split('@')[0] });
        onSuccess(res.user);
        onClose();
      } else {
        const res = await api.login({ email, password });
        onSuccess(res.user);
        onClose();
      }
    } catch (err: any) {
      if (err.message?.includes('single user') || err.message?.includes('Registration is disabled')) {
        setMode('login');
        setCanRegister(false);
        setErrorMsg('Community Edition is locked for a single user. Please log in with the administrator account.');
      } else if (err.message?.includes('already exists') || err.message?.includes('already registered')) {
        setMode('login');
        setErrorMsg('An account with this email already exists. Please log in.');
      } else if (err.message?.includes('Invalid credentials') || err.message?.includes('not found')) {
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
      className="ui-dialog-overlay"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.65)',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
        padding: '1rem',
        animation: 'fadeIn 0.2s ease-out',
      }}
    >
      <div
        className="ui-dialog-content"
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: 'var(--bg-card, rgba(255, 255, 255, 0.95))',
          borderRadius: 'var(--vira-radius, 1rem)',
          border: '1px solid var(--border-subtle, rgba(124, 58, 237, 0.2))',
          boxShadow: 'var(--vira-shadow-lg, 0 8px 40px rgba(124, 58, 237, 0.2))',
          backdropFilter: 'blur(20px)',
          WebkitBackdropFilter: 'blur(20px)',
          width: '100%',
          maxWidth: '460px',
          padding: '24px 28px',
          position: 'relative',
          animation: 'slideUp 0.25s cubic-bezier(0.4, 0, 0.2, 1) both',
        }}
      >
        {/* Top Close Button */}
        <button
          onClick={onClose}
          className="ui-btn-ghost"
          style={{
            position: 'absolute',
            top: 18,
            right: 18,
            padding: 6,
            borderRadius: '50%',
            color: 'var(--text-dim, #6b7280)',
            cursor: 'pointer',
            border: 'none',
            background: 'transparent',
          }}
          title="Close"
        >
          <X size={18} />
        </button>

        {/* Brand Icon */}
        <div style={{ textAlign: 'center', marginTop: 4, marginBottom: 12 }}>
          <div style={{
            width: 44,
            height: 44,
            borderRadius: '50%',
            background: 'linear-gradient(135deg, var(--vira-accent, #7c3aed) 0%, var(--vira-accent-light, #a855f7) 100%)',
            color: '#ffffff',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 4px 16px var(--vira-accent-glow, rgba(124, 58, 237, 0.25))',
          }}>
            <Sparkles size={22} />
          </div>

          <h2 style={{
            fontSize: '1.4rem',
            fontWeight: 700,
            color: 'var(--text-main, #000000)',
            marginTop: 12,
            letterSpacing: '-0.02em',
          }}>
            {!hasAdmin
              ? 'Setup Community Instance'
              : mode === 'signup'
              ? 'Create an account'
              : 'Log in'}
          </h2>
          <p style={{ fontSize: '0.82rem', color: 'var(--text-dim, #6b7280)', marginTop: 2 }}>
            {!hasAdmin
              ? 'Initialize your private single-user administrator account'
              : 'Access your private, local-first career intelligence'}
          </p>
        </div>

        {/* Mode Switcher Tabs (Only displayed when registration is available) */}
        {canRegister ? (
          <div style={{
            display: 'flex',
            backgroundColor: 'var(--bg-card-subtle, rgba(243, 244, 246, 0.8))',
            borderRadius: 'var(--vira-radius-full, 9999px)',
            padding: 3,
            marginBottom: 18,
            border: '1px solid var(--border-subtle, rgba(124, 58, 237, 0.12))',
          }}>
            <button
              type="button"
              onClick={() => { setMode('login'); setErrorMsg(null); }}
              style={{
                flex: 1,
                padding: '6px 12px',
                border: 'none',
                borderRadius: 'var(--vira-radius-full, 9999px)',
                fontSize: '0.82rem',
                fontWeight: 600,
                cursor: 'pointer',
                backgroundColor: mode === 'login' ? 'var(--bg-card, #ffffff)' : 'transparent',
                color: mode === 'login' ? 'var(--vira-accent, #7c3aed)' : 'var(--text-dim, #6b7280)',
                boxShadow: mode === 'login' ? '0 1px 3px rgba(0, 0, 0, 0.1)' : 'none',
                transition: 'all 0.15s ease',
              }}
            >
              Log In
            </button>
            <button
              type="button"
              onClick={() => { setMode('signup'); setErrorMsg(null); }}
              style={{
                flex: 1,
                padding: '6px 12px',
                border: 'none',
                borderRadius: 'var(--vira-radius-full, 9999px)',
                fontSize: '0.82rem',
                fontWeight: 600,
                cursor: 'pointer',
                backgroundColor: mode === 'signup' ? 'var(--bg-card, #ffffff)' : 'transparent',
                color: mode === 'signup' ? 'var(--vira-accent, #7c3aed)' : 'var(--text-dim, #6b7280)',
                boxShadow: mode === 'signup' ? '0 1px 3px rgba(0, 0, 0, 0.1)' : 'none',
                transition: 'all 0.15s ease',
              }}
            >
              Create Account
            </button>
          </div>
        ) : (
          <div style={{
            marginBottom: 18,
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
          }}>
            <span>Community Edition • Single User Instance</span>
          </div>
        )}

        {/* Error Notice */}
        {errorMsg && (
          <div style={{
            padding: '10px 14px',
            borderRadius: 'var(--vira-radius-sm, 10px)',
            backgroundColor: 'rgba(239, 68, 68, 0.1)',
            border: '1px solid rgba(239, 68, 68, 0.25)',
            color: '#ef4444',
            fontSize: '0.8rem',
            marginBottom: 14,
            lineHeight: 1.4,
          }}>
            {errorMsg}
          </div>
        )}

        {/* Minimal Form Inputs */}
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {mode === 'signup' && (
            <div>
              <label style={{ fontSize: '0.74rem', fontWeight: 600, color: 'var(--text-dim)', marginBottom: 4, display: 'block' }}>
                Full Name
              </label>
              <Input
                type="text"
                placeholder="Full name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
          )}

          <div>
            <label style={{ fontSize: '0.74rem', fontWeight: 600, color: 'var(--text-dim)', marginBottom: 4, display: 'block' }}>
              Email address
            </label>
            <Input
              type="email"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoFocus
            />
          </div>

          <div>
            <label style={{ fontSize: '0.74rem', fontWeight: 600, color: 'var(--text-dim)', marginBottom: 4, display: 'block' }}>
              {mode === 'signup' ? 'Create Password' : 'Password'}
            </label>
            <div style={{ position: 'relative' }}>
              <Input
                type={showPassword ? 'text' : 'password'}
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                style={{ paddingRight: 38 }}
              />
              <button
                type="button"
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

          <p style={{ fontSize: '0.73rem', color: 'var(--text-dim, #6b7280)', lineHeight: 1.45, marginTop: 2 }}>
            Your credentials and profiles are stored strictly on your local machine.
          </p>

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
