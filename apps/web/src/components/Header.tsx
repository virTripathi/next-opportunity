import React from 'react';
import { Sparkles, Compass, FileText, UserCheck, Sliders, ShieldCheck } from 'lucide-react';

interface HeaderProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  onOpenLicense: () => void;
  apiConnected: boolean;
  edition: string;
}

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  setActiveTab,
  onOpenLicense,
  apiConnected,
  edition,
}) => {
  const navItems = [
    { id: 'radar', label: 'Ranked Radar', icon: Compass },
    { id: 'cv', label: 'CV Intelligence', icon: FileText },
    { id: 'profile', label: 'Candidate Profile', icon: UserCheck },
    { id: 'preferences', label: 'Preferences & Sources', icon: Sliders },
  ];

  return (
    <header style={{
      position: 'sticky',
      top: 0,
      zIndex: 50,
      background: 'rgba(7, 10, 18, 0.85)',
      backdropFilter: 'blur(16px)',
      borderBottom: '1px solid var(--border-subtle)',
      padding: '14px 24px',
    }}>
      <div style={{
        maxWidth: 1400,
        margin: '0 auto',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 16,
      }}>
        {/* Brand */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{
            width: 38,
            height: 38,
            borderRadius: 10,
            background: 'var(--gradient-brand)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 0 16px rgba(99, 102, 241, 0.5)',
          }}>
            <Sparkles size={20} color="#fff" />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{
                fontFamily: 'var(--font-display)',
                fontWeight: 800,
                fontSize: '1.2rem',
                letterSpacing: '-0.02em',
                background: 'linear-gradient(90deg, #fff 40%, #a5b4fc 100%)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
              }}>
                Next-Opportunity
              </span>
              <span
                onClick={onOpenLicense}
                style={{
                  cursor: 'pointer',
                  padding: '2px 8px',
                  borderRadius: 6,
                  fontSize: '0.68rem',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  background: edition === 'pro' ? 'rgba(168, 85, 247, 0.2)' : 'rgba(99, 102, 241, 0.15)',
                  color: edition === 'pro' ? '#c084fc' : '#818cf8',
                  border: edition === 'pro' ? '1px solid rgba(168, 85, 247, 0.4)' : '1px solid rgba(99, 102, 241, 0.3)',
                }}
              >
                {edition === 'pro' ? '★ Pro Edition' : 'Community Edition'}
              </span>
            </div>
            <p style={{ fontSize: '0.75rem', color: 'var(--text-dim)', marginTop: -2 }}>
              Local-First AI Job Discovery & Personalization
            </p>
          </div>
        </div>

        {/* Center Navigation Tabs */}
        <nav style={{
          display: 'flex',
          background: 'rgba(14, 20, 36, 0.8)',
          padding: 4,
          borderRadius: 12,
          border: '1px solid var(--border-subtle)',
          gap: 4,
        }}>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '8px 16px',
                  borderRadius: 8,
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  border: 'none',
                  transition: 'all 0.2s ease',
                  background: isActive ? 'var(--gradient-brand)' : 'transparent',
                  color: isActive ? '#fff' : 'var(--text-muted)',
                  boxShadow: isActive ? '0 2px 10px rgba(99, 102, 241, 0.4)' : 'none',
                }}
              >
                <Icon size={16} />
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Right Status Actions */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: '0.78rem',
            padding: '5px 10px',
            borderRadius: 8,
            background: apiConnected ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.1)',
            color: apiConnected ? '#34d399' : '#f87171',
            border: apiConnected ? '1px solid rgba(16, 185, 129, 0.25)' : '1px solid rgba(239, 68, 68, 0.25)',
          }}>
            <span style={{
              width: 7,
              height: 7,
              borderRadius: '50%',
              backgroundColor: apiConnected ? '#10b981' : '#ef4444',
              boxShadow: apiConnected ? '0 0 8px #10b981' : '0 0 8px #ef4444',
            }} />
            {apiConnected ? 'API Connected' : 'Offline Mode'}
          </div>

          <button
            onClick={onOpenLicense}
            className="btn btn-secondary btn-sm"
            style={{ fontSize: '0.78rem', display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <ShieldCheck size={14} color="#818cf8" />
            Licensing
          </button>
        </div>
      </div>
    </header>
  );
};
