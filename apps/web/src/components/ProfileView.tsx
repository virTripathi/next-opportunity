import React, { useState, useEffect, useCallback } from 'react';
import type { CandidateProfile } from '@runglane/shared-types';
import type { ProfileTab } from '../router/router';
import { ProfileResumeTab } from './profile/ProfileResumeTab';
import { ProfilePreferencesTab } from './profile/ProfilePreferencesTab';
import { AutofillProfileSection } from './AutofillProfileSection';
import { ProfileConnectionsTab } from './profile/ProfileConnectionsTab';

interface ProfileViewProps {
  userProfile?: CandidateProfile | null;
  initialTab?: ProfileTab;
  allowOllama?: boolean;
  onRefreshProfile?: () => void;
  onNavigateOutreach?: () => void;
  onTabChange?: (tab: ProfileTab) => void;
}

const PROFILE_TABS: { id: ProfileTab; label: string }[] = [
  { id: 'resume', label: 'Resume & Skills' },
  { id: 'preferences', label: 'Preferences' },
  { id: 'autofill', label: 'Autofill' },
  { id: 'connections', label: 'Connections' },
];

/**
 * Centralized candidate profile workspace combining resume management, preferences, autofill, and integrations.
 */
export const ProfileView: React.FC<ProfileViewProps> = ({
  userProfile,
  initialTab = 'resume',
  allowOllama = true,
  onRefreshProfile,
  onNavigateOutreach,
  onTabChange,
}) => {
  const [activeTab, setActiveTab] = useState<ProfileTab>(initialTab);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [pendingTabSwitch, setPendingTabSwitch] = useState<ProfileTab | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
    setHasUnsavedChanges(false);
    setPendingTabSwitch(null);
  }, [initialTab]);

  const handleDirtyChange = useCallback((dirty: boolean) => {
    setHasUnsavedChanges(dirty);
  }, []);

  const handleSelectTab = (tab: ProfileTab) => {
    if (tab === activeTab) return;
    if (hasUnsavedChanges) {
      setPendingTabSwitch(tab);
      return;
    }
    setPendingTabSwitch(null);
    setActiveTab(tab);
    onTabChange?.(tab);
  };

  const confirmDiscardAndSwitch = () => {
    if (!pendingTabSwitch) return;
    const next = pendingTabSwitch;
    setPendingTabSwitch(null);
    setHasUnsavedChanges(false);
    setActiveTab(next);
    onTabChange?.(next);
  };

  return (
    <div style={{ maxWidth: 1080, margin: '0 auto', padding: '28px 20px 64px' }}>
      <div style={{ marginBottom: 20 }}>
        <h1
          style={{
            fontSize: '1.6rem',
            fontWeight: 700,
            letterSpacing: '-0.02em',
            margin: 0,
            color: 'var(--text-main)',
          }}
        >
          Profile
        </h1>
        <p style={{ fontSize: '0.88rem', color: 'var(--text-dim)', margin: '4px 0 0' }}>
          Manage your resume, matching preferences, autofill data, and connected services.
        </p>
      </div>

      <div
        role="tablist"
        aria-label="Profile sections"
        style={{
          display: 'flex',
          gap: 6,
          borderBottom: '1px solid var(--border-subtle)',
          marginBottom: 22,
          flexWrap: 'wrap',
        }}
      >
        {PROFILE_TABS.map((tab) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => handleSelectTab(tab.id)}
              style={{
                padding: '10px 14px',
                border: 'none',
                borderBottom: isSelected
                  ? '2px solid var(--accent-primary)'
                  : '2px solid transparent',
                background: 'transparent',
                color: isSelected ? 'var(--accent-primary)' : 'var(--text-dim)',
                fontWeight: isSelected ? 600 : 500,
                fontSize: '0.88rem',
                cursor: 'pointer',
                marginBottom: -1,
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {pendingTabSwitch && (
        <div
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
            padding: '10px 14px',
            marginBottom: 16,
            borderRadius: 8,
            backgroundColor: 'rgba(245, 158, 11, 0.1)',
            border: '1px solid rgba(245, 158, 11, 0.35)',
            color: 'var(--status-amber-text)',
            fontSize: '0.84rem',
          }}
        >
          <span>
            You have unsaved changes. Discard unsaved changes and switch to{' '}
            <strong>{PROFILE_TABS.find((t) => t.id === pendingTabSwitch)?.label}</strong>?
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={() => setPendingTabSwitch(null)}
              style={{
                padding: '5px 10px',
                borderRadius: 6,
                border: '1px solid var(--border-subtle)',
                backgroundColor: 'var(--bg-card)',
                color: 'var(--text-main)',
                fontSize: '0.8rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Keep editing
            </button>
            <button
              type="button"
              onClick={confirmDiscardAndSwitch}
              style={{
                padding: '5px 10px',
                borderRadius: 6,
                border: 'none',
                backgroundColor: '#b91c1c',
                color: '#ffffff',
                fontSize: '0.8rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Discard &amp; switch
            </button>
          </div>
        </div>
      )}

      <div role="tabpanel">
        {activeTab === 'resume' && (
          <ProfileResumeTab
            userProfile={userProfile}
            onRefreshProfile={onRefreshProfile}
            onDirtyChange={handleDirtyChange}
          />
        )}
        {activeTab === 'preferences' && (
          <ProfilePreferencesTab
            userProfile={userProfile}
            onRefreshProfile={onRefreshProfile}
            onDirtyChange={handleDirtyChange}
          />
        )}
        {activeTab === 'autofill' && <AutofillProfileSection onDirtyChange={handleDirtyChange} />}
        {activeTab === 'connections' && (
          <ProfileConnectionsTab
            onNavigateOutreach={onNavigateOutreach}
            allowOllama={allowOllama}
          />
        )}
      </div>
    </div>
  );
};

export default ProfileView;
