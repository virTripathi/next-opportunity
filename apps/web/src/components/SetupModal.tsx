import React, { useState } from 'react';
import { UserCheck, ArrowRight } from 'lucide-react';
import { api } from '../api/client';

interface SetupModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLoginSuccess: (user: any) => void;
}

export const SetupModal: React.FC<SetupModalProps> = ({ isOpen, onClose, onLoginSuccess }) => {
  const [isRegisterMode, setIsRegisterMode] = useState(true);
  const [email, setEmail] = useState('alex@developer.local');
  const [password, setPassword] = useState('SuperSecretPassword123!');
  const [name, setName] = useState('Alex Developer');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setErrorMsg(null);

    try {
      if (isRegisterMode) {
        const res = await api.register({ email, password, name });
        onLoginSuccess(res.user);
        onClose();
      } else {
        const res = await api.login({ email, password });
        onLoginSuccess(res.user);
        onClose();
      }
    } catch (err: any) {
      // If single-user lockout is triggered (user already registered)
      if (err.message?.includes('locked for a single user') || err.message?.includes('already exists')) {
        setErrorMsg('Community instance already has an admin registered. Switching to login mode.');
        setIsRegisterMode(false);
      } else {
        setErrorMsg(err.message || 'Authentication failed');
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div style={{
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      background: 'rgba(0, 0, 0, 0.85)',
      backdropFilter: 'blur(12px)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 1000,
      padding: 24,
    }}>
      <div className="glass-panel-elevated animate-fade-in" style={{
        maxWidth: 480,
        width: '100%',
        padding: 32,
        display: 'flex',
        flexDirection: 'column',
        gap: 20,
      }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{
            width: 48,
            height: 48,
            borderRadius: 12,
            background: 'var(--gradient-brand)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: 12,
          }}>
            <UserCheck size={24} color="#fff" />
          </div>
          <h2 style={{ fontSize: '1.4rem' }}>
            {isRegisterMode ? 'Setup Community Instance' : 'Welcome Back'}
          </h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.84rem', marginTop: 4 }}>
            {isRegisterMode
              ? 'Initialize your private single-user administrator account'
              : 'Sign in to access your local candidate intelligence profile'}
          </p>
        </div>

        {errorMsg && (
          <div style={{
            padding: '10px 14px',
            borderRadius: 8,
            background: 'rgba(239, 68, 68, 0.15)',
            border: '1px solid rgba(239, 68, 68, 0.3)',
            color: '#fca5a5',
            fontSize: '0.8rem',
          }}>
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {isRegisterMode && (
            <div>
              <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)', fontWeight: 600 }}>Your Name</label>
              <div style={{ position: 'relative', marginTop: 4 }}>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="input-field"
                  required
                />
              </div>
            </div>
          )}

          <div>
            <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)', fontWeight: 600 }}>Admin Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="input-field"
              style={{ marginTop: 4 }}
              required
            />
          </div>

          <div>
            <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)', fontWeight: 600 }}>Master Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="input-field"
              style={{ marginTop: 4 }}
              required
            />
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="btn btn-primary"
            style={{ width: '100%', marginTop: 8, padding: 12 }}
          >
            {isLoading ? 'Processing...' : isRegisterMode ? 'Complete Local Setup' : 'Sign In'}
            <ArrowRight size={16} />
          </button>
        </form>

        <div style={{ display: 'flex', justifyContent: 'center', gap: 6, fontSize: '0.82rem', color: 'var(--text-dim)' }}>
          <span>{isRegisterMode ? 'Already setup?' : 'First time here?'}</span>
          <button
            type="button"
            onClick={() => { setIsRegisterMode(!isRegisterMode); setErrorMsg(null); }}
            style={{ background: 'transparent', border: 'none', color: '#818cf8', cursor: 'pointer', fontWeight: 600 }}
          >
            {isRegisterMode ? 'Sign in to instance' : 'Run setup wizard'}
          </button>
        </div>
      </div>
    </div>
  );
};
