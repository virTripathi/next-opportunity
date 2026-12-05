import React, { useState } from 'react';
import {
  Compass,
  FileText,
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
  onStartOnboarding?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  savedCount,
  user,
  authStatus,
  onOpenAuth,
  onLogout,
  onStartOnboarding,
}) => {
  const { t, language, setLanguage, languages } = useLanguage();
  const { theme, toggleTheme } = useTheme();
  const [isLangMenuOpen, setIsLangMenuOpen] = useState(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);

  const navItems = [
    { id: 'radar', label: t.navRadar, icon: Compass, count: null },
    { id: 'tracker', label: 'Tracker', icon: Briefcase, count: savedCount > 0 ? savedCount : null },
    { id: 'outreach', label: 'Outreach', icon: Send, count: null },
    { id: 'cv', label: t.navCV, icon: FileText, count: null },
    { id: 'preferences', label: t.navPreferences, icon: UserCheck, count: null },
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
        {/* Brand in Outfit */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div
            onClick={() => setActiveTab('radar')}
            style={{
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <span
              className="brand-gradient-text"
              style={{
                fontFamily: "'Outfit', sans-serif",
                fontSize: '1.65rem',
                fontWeight: 800,
                lineHeight: 1,
                letterSpacing: '-0.03em',
              }}
            >
              NEXT
            </span>
            <span
              style={{
                fontWeight: 700,
                fontSize: '1rem',
                letterSpacing: '-0.02em',
                color: 'var(--text-main)',
              }}
            >
              Opportunity
            </span>
          </div>
        </div>

        {/* Center Minimal Navigation Pills */}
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
                      backgroundColor: isActive ? 'var(--vira-accent)' : 'rgba(124, 58, 237, 0.1)',
                      color: isActive ? '#fff' : 'var(--vira-accent)',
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

        {/* Right Controls: Language Selector, Theme Toggle & User Auth */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {/* Language Selector Dropdown */}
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
                    backdropFilter: 'blur(20px)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 'var(--vira-radius-sm)',
                    boxShadow: 'var(--vira-shadow-lg)',
                    minWidth: 160,
                    padding: 4,
                    animation: 'fadeIn 0.15s ease',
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
                        background: language === l.code ? 'rgba(124, 58, 237, 0.1)' : 'transparent',
                        color: language === l.code ? 'var(--vira-accent)' : 'var(--text-main)',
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
                      {language === l.code && <Check size={14} color="var(--vira-accent)" />}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Theme Toggle (Light / Dark Mode) */}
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
                <Moon size={15} color="var(--vira-accent-light)" />
                <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>Dark</span>
              </>
            )}
          </Button>

          {/* User Auth Pill / Dropdown (Matching Airbnb & Vira) */}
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
                  border: '1px solid var(--vira-border)',
                }}
              >
                <div
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: '50%',
                    backgroundColor: 'var(--vira-accent)',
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
                      backdropFilter: 'blur(20px)',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 'var(--vira-radius-sm)',
                      boxShadow: 'var(--vira-shadow-lg)',
                      minWidth: 180,
                      padding: 6,
                      animation: 'fadeIn 0.15s ease',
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
                        setActiveTab('preferences');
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
                      <UserCircle size={15} color="var(--vira-accent)" />
                      <span>Career Profile</span>
                    </button>

                    {onStartOnboarding && (
                      <button
                        onClick={() => {
                          onStartOnboarding();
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
                        <Compass size={15} color="var(--vira-accent)" />
                        <span>Setup Journey Wizard</span>
                      </button>
                    )}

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
