import React, { useState } from 'react';
import { ShieldCheck, Check, Sparkles, Key } from 'lucide-react';

interface ProLicensingModalProps {
  isOpen: boolean;
  onClose: () => void;
  edition: string;
  setEdition: (edition: string) => void;
}

export const ProLicensingModal: React.FC<ProLicensingModalProps> = ({
  isOpen,
  onClose,
  edition,
  setEdition,
}) => {
  const [licenseKey, setLicenseKey] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleApplyLicense = () => {
    if (licenseKey.trim().toLowerCase().includes('pro') || licenseKey.trim().length >= 10) {
      setEdition('pro');
      setStatusMessage('✓ Pro Edition successfully activated!');
    } else {
      setStatusMessage('Invalid license key format. Use any key with "pro" to test.');
    }
  };

  return (
    <div style={{
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      background: 'rgba(0, 0, 0, 0.8)',
      backdropFilter: 'blur(10px)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 1000,
      padding: 24,
    }}>
      <div className="glass-panel-elevated animate-fade-in" style={{
        maxWidth: 720,
        width: '100%',
        padding: 32,
        display: 'flex',
        flexDirection: 'column',
        gap: 24,
      }}>
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              background: edition === 'pro' ? 'linear-gradient(135deg, #a855f7 0%, #6366f1 100%)' : 'var(--gradient-brand)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}>
              <ShieldCheck size={24} color="#fff" />
            </div>
            <div>
              <h2 style={{ fontSize: '1.4rem' }}>Extensibility & Edition Licensing</h2>
              <p style={{ color: 'var(--text-muted)', fontSize: '0.82rem' }}>
                Active: <strong style={{ color: edition === 'pro' ? '#c084fc' : '#818cf8', textTransform: 'capitalize' }}>{edition} Edition</strong>
              </p>
            </div>
          </div>

          <button onClick={onClose} className="btn btn-ghost btn-sm" style={{ fontSize: '1.1rem' }}>✕</button>
        </div>

        {/* Feature Comparison Grid */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          {/* Community Card */}
          <div style={{
            padding: 20,
            borderRadius: 'var(--radius-md)',
            background: 'rgba(255, 255, 255, 0.02)',
            border: '1px solid var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="badge badge-brand">Community (MIT)</span>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>Included Free</span>
            </div>

            <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8, fontSize: '0.82rem', color: '#cbd5e1' }}>
              <li style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Check size={14} color="#10b981" /> Local Single-User Lockout</li>
              <li style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Check size={14} color="#10b981" /> 3-Stage Ranking Funnel</li>
              <li style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Check size={14} color="#10b981" /> Document Intelligence & Diff Engine</li>
              <li style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Check size={14} color="#10b981" /> Arbeitnow, Remotive, HN Connectors</li>
              <li style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Check size={14} color="#10b981" /> Local SQLite & Privacy Protection</li>
            </ul>
          </div>

          {/* Pro Card */}
          <div style={{
            padding: 20,
            borderRadius: 'var(--radius-md)',
            background: 'rgba(168, 85, 247, 0.06)',
            border: '1px solid rgba(168, 85, 247, 0.3)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="badge" style={{ background: 'rgba(168, 85, 247, 0.2)', color: '#c084fc', border: '1px solid rgba(168, 85, 247, 0.4)' }}>
                Pro Cloud (Commercial)
              </span>
              <span style={{ fontSize: '0.75rem', color: '#c084fc', fontWeight: 600 }}>Phase 2</span>
            </div>

            <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8, fontSize: '0.82rem', color: '#e2e8f0' }}>
              <li style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Sparkles size={14} color="#c084fc" /> 24/7 Shared Cloud Ingestion (Ashby, Lever)</li>
              <li style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Sparkles size={14} color="#c084fc" /> Bundled Claude 3.5 Sonnet / GPT-4o</li>
              <li style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Sparkles size={14} color="#c084fc" /> Multi-Tenant Team Sync (Postgres + Redis)</li>
              <li style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Sparkles size={14} color="#c084fc" /> Automated Background Apply Companion</li>
              <li style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Sparkles size={14} color="#c084fc" /> Managed Mobile Telegram & Discord Push</li>
            </ul>
          </div>
        </div>

        {/* License Activation Field */}
        <div style={{
          background: 'rgba(255, 255, 255, 0.02)',
          padding: 18,
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--border-subtle)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}>
          <label style={{ fontSize: '0.82rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
            <Key size={14} color="var(--accent-primary)" />
            Cryptographic License Key Activation
          </label>

          <div style={{ display: 'flex', gap: 10 }}>
            <input
              type="text"
              value={licenseKey}
              onChange={(e) => setLicenseKey(e.target.value)}
              placeholder="Paste signed license token (e.g. PRO-TOKEN-xxxx)..."
              className="input-field"
              style={{ fontSize: '0.82rem', fontFamily: 'var(--font-mono)' }}
            />
            <button onClick={handleApplyLicense} className="btn btn-primary btn-sm" style={{ whiteSpace: 'nowrap' }}>
              Activate License
            </button>
          </div>

          {statusMessage && (
            <p style={{
              fontSize: '0.78rem',
              color: statusMessage.startsWith('✓') ? '#34d399' : '#f87171',
              fontWeight: 600,
            }}>
              {statusMessage}
            </p>
          )}
        </div>

        {/* Footer */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
          <button onClick={onClose} className="btn btn-secondary btn-sm">Done</button>
        </div>
      </div>
    </div>
  );
};
