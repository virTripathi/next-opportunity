import React, { useState } from 'react';
import {
  Compass,
  UserCheck,
  Sun,
  Moon,
  ChevronDown,
  Check,
  UserCircle,
  LogOut,
  Briefcase,
  Send,
} from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { useTheme } from '../theme/ThemeContext';
import { Button } from './ui/button';

interface NavbarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  savedCount: number;
  user: any;
  authStatus?: { registrationAllowed: boolean; hasAdmin: boolean; edition: string } | null;
  onOpenAuth: (mode?: 'login' | 'signup') => void;
  onLogout: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  savedCount,
  user,
  authStatus,
  onOpenAuth,
  onLogout,
}) => {
  const { t, language, setLanguage, languages } = useLanguage();
  const { theme, toggleTheme } = useTheme();
  const [isLangMenuOpen, setIsLangMenuOpen] = useState(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);

  const navItems = [
    { id: 'radar', label: t.navRadar, icon: Compass, count: null },
    { id: 'tracker', label: 'Tracker', icon: Briefcase, count: savedCount > 0 ? savedCount : null },
    { id: 'outreach', label: 'Outreach', icon: Send, count: null },
    { id: 'profile', label: t.navPreferences, icon: UserCheck, count: null },
  ];

  const currentLangObj = languages.find((l) => l.code === language) || languages[0];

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
          <div
            onClick={() => setActiveTab('radar')}
            style={{
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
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
          </div>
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
            const isActive = activeTab === item.id;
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
                        ? 'var(--accent-primary)'
                        : 'rgba(99, 102, 241, 0.12)',
                      color: isActive ? '#fff' : 'var(--accent-primary)',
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
          <div style={{ position: 'relative' }}>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setIsLangMenuOpen(!isLangMenuOpen)}
              style={{ padding: '6px 10px', fontSize: '0.8rem', gap: 6 }}
              aria-label={`${currentLangObj.code.toUpperCase()} — Select Language`}
            >
              <span aria-hidden="true">{currentLangObj.flag}</span>
              <span style={{ fontWeight: 600 }}>{currentLangObj.code.toUpperCase()}</span>
              <ChevronDown size={13} color="var(--text-dim)" />
            </Button>

            {isLangMenuOpen && (
              <>
                <div
                  style={{ position: 'fixed', inset: 0, zIndex: 60 }}
                  onClick={() => setIsLangMenuOpen(false)}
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
                    minWidth: 160,
                    padding: 4,
                  }}
                >
                  {languages.map((l) => (
                    <button
                      key={l.code}
                      onClick={() => {
                        setLanguage(l.code);
                        setIsLangMenuOpen(false);
                      }}
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '8px 12px',
                        border: 'none',
                        background: language === l.code ? 'rgba(99, 102, 241, 0.1)' : 'transparent',
                        color: language === l.code ? 'var(--accent-primary)' : 'var(--text-main)',
                        borderRadius: 6,
                        cursor: 'pointer',
                        fontSize: '0.84rem',
                        fontWeight: language === l.code ? 600 : 400,
                        textAlign: 'left',
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span>{l.flag}</span>
                        <span>{l.label}</span>
                      </span>
                      {language === l.code && <Check size={14} color="var(--accent-primary)" />}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          <Button
            variant="secondary"
            size="sm"
            onClick={toggleTheme}
            style={{ padding: '6px 10px', gap: 6 }}
            title={theme === 'light' ? t.themeToggleDark : t.themeToggleLight}
          >
            {theme === 'light' ? (
              <>
                <Sun size={15} color="#d97706" />
                <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>Light</span>
              </>
            ) : (
              <>
                <Moon size={15} color="var(--accent-primary-light)" />
                <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>Dark</span>
              </>
            )}
          </Button>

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
                    backgroundColor: 'var(--accent-primary)',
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
                    <div
                      style={{
                        padding: '8px 12px',
                        borderBottom: '1px solid var(--border-subtle)',
                        marginBottom: 4,
                      }}
                    >
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
                        Signed in as
                      </div>
                      <div
                        style={{
                          fontSize: '0.82rem',
                          fontWeight: 600,
                          color: 'var(--text-main)',
                          textOverflow: 'ellipsis',
                          overflow: 'hidden',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {user.email}
                      </div>
                    </div>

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
