import React, { useState } from 'react';
import {
  Compass,
  Sun,
  Moon,
  ChevronDown,
  UserCircle,
  LogOut,
  Briefcase,
  Send,
  Download,
} from 'lucide-react';
import { useTheme } from '../theme/ThemeContext';
import { Button } from './ui/button';

interface NavbarProps {
  activeTab: string;
  originTab?: string;
  setActiveTab: (tab: string) => void;
  savedCount: number;
  user: any;
  authStatus?: { registrationAllowed: boolean; hasAdmin: boolean; edition: string } | null;
  onOpenAuth: (mode?: 'login' | 'signup') => void;
  onLogout: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  originTab = 'radar',
  setActiveTab,
  savedCount,
  user,
  authStatus,
  onOpenAuth,
  onLogout,
}) => {
  const { theme, toggleTheme } = useTheme();
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);

  const navItems = user
    ? [
        { id: 'radar', label: 'Jobs', icon: Compass, count: null },
        {
          id: 'tracker',
          label: 'Tracker',
          icon: Briefcase,
          count: savedCount > 0 ? savedCount : null,
        },
        { id: 'outreach', label: 'Outreach', icon: Send, count: null },
        { id: 'extension', label: 'Extension', icon: Download, count: null },
      ]
    : [{ id: 'extension', label: 'Extension', icon: Download, count: null }];

  return (
    <nav className="vira-navbar">
      <div
        style={{
          maxWidth: 1380,
          margin: '0 auto',
          padding: '12px 24px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <button
            type="button"
            onClick={() => setActiveTab('radar')}
            style={{
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              background: 'transparent',
              border: 'none',
              padding: 0,
            }}
          >
            <span
              style={{
                fontFamily: "'Outfit', sans-serif",
                fontWeight: 700,
                fontSize: '1.1rem',
                letterSpacing: '-0.02em',
                color: 'var(--text-main)',
              }}
            >
              Next Opportunity
            </span>
          </button>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive =
              activeTab === item.id || (activeTab === 'job-detail' && originTab === item.id);
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`nav-pill ${isActive ? 'active' : ''}`}
              >
                <Icon size={15} />
                <span>{item.label}</span>
                {item.count !== null && (
                  <span
                    style={{
                      fontSize: '0.7rem',
                      padding: '1px 6px',
                      borderRadius: 9999,
                      backgroundColor: isActive
                        ? 'var(--accent-button-bg, #4f46e5)'
                        : 'rgba(99, 102, 241, 0.12)',
                      color: isActive ? '#ffffff' : 'var(--accent-primary)',
                      fontWeight: 700,
                    }}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {user ? (
            <div style={{ position: 'relative' }}>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
                style={{
                  padding: '5px 10px',
                  gap: 8,
                  borderRadius: 'var(--vira-radius-full, 9999px)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: '50%',
                    backgroundColor: 'var(--accent-button-bg, #4f46e5)',
                    color: '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                  }}
                >
                  {user.name ? user.name[0].toUpperCase() : 'U'}
                </div>
                <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                  {user.name || user.email.split('@')[0]}
                </span>
                <ChevronDown size={13} color="var(--text-dim)" />
              </Button>

              {isUserMenuOpen && (
                <>
                  <div
                    style={{ position: 'fixed', inset: 0, zIndex: 60 }}
                    onClick={() => setIsUserMenuOpen(false)}
                  />
                  <div
                    style={{
                      position: 'absolute',
                      top: '115%',
                      right: 0,
                      zIndex: 70,
                      background: 'var(--bg-card)',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 'var(--vira-radius-sm)',
                      boxShadow: 'var(--vira-shadow-lg)',
                      minWidth: 180,
                      padding: 6,
                    }}
                  >
                    <button
                      onClick={() => {
                        setActiveTab('profile');
                        setIsUserMenuOpen(false);
                      }}
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: '8px 12px',
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--text-main)',
                        borderRadius: 6,
                        cursor: 'pointer',
                        fontSize: '0.84rem',
                        textAlign: 'left',
                      }}
                    >
                      <UserCircle size={15} color="var(--accent-primary)" />
                      <span>Profile</span>
                    </button>

                    <button
                      onClick={() => {
                        toggleTheme();
                        setIsUserMenuOpen(false);
                      }}
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: '8px 12px',
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--text-main)',
                        borderRadius: 6,
                        cursor: 'pointer',
                        fontSize: '0.84rem',
                        textAlign: 'left',
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        {theme === 'light' ? (
                          <Moon size={15} color="var(--accent-primary)" />
                        ) : (
                          <Sun size={15} color="#d97706" />
                        )}
                        <span>{theme === 'light' ? 'Dark Mode' : 'Light Mode'}</span>
                      </span>
                    </button>

                    <div
                      style={{
                        height: 1,
                        backgroundColor: 'var(--border-subtle)',
                        margin: '4px 6px',
                      }}
                    />

                    <button
                      onClick={() => {
                        onLogout();
                        setIsUserMenuOpen(false);
                      }}
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: '8px 12px',
                        border: 'none',
                        background: 'transparent',
                        color: '#ef4444',
                        borderRadius: 6,
                        cursor: 'pointer',
                        fontSize: '0.84rem',
                        textAlign: 'left',
                      }}
                    >
                      <LogOut size={15} />
                      <span>Log Out</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : (
            <Button
              variant="default"
              size="sm"
              onClick={() => onOpenAuth(!authStatus?.hasAdmin ? 'signup' : 'login')}
              style={{
                borderRadius: 'var(--vira-radius-full, 9999px)',
                padding: '6px 14px',
                fontSize: '0.82rem',
              }}
            >
              <UserCircle size={15} />
              <span>
                {!authStatus
                  ? 'Log in'
                  : !authStatus.hasAdmin
                    ? 'Setup Admin'
                    : !authStatus.registrationAllowed
                      ? 'Log In'
                      : 'Log in or sign up'}
              </span>
            </Button>
          )}
        </div>
      </div>
    </nav>
  );
};
