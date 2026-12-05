import React, { useState, useEffect } from 'react';
import type { CandidateProfile } from '@next-opportunity/shared-types';
import type { ProfileTab } from '../router/router';
import { ProfileResumeTab } from './profile/ProfileResumeTab';
import { ProfilePreferencesTab } from './profile/ProfilePreferencesTab';
import { AutofillProfileSection } from './AutofillProfileSection';
import { ProfileConnectionsTab } from './profile/ProfileConnectionsTab';

interface ProfileViewProps {
  userProfile?: CandidateProfile | null;
  initialTab?: ProfileTab;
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
  onRefreshProfile,
  onNavigateOutreach,
  onTabChange,
}) => {
  const [activeTab, setActiveTab] = useState<ProfileTab>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const handleSelectTab = (tab: ProfileTab) => {
    setActiveTab(tab);
    onTabChange?.(tab);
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

      <div role="tabpanel">
        {activeTab === 'resume' && (
          <ProfileResumeTab userProfile={userProfile} onRefreshProfile={onRefreshProfile} />
        )}
        {activeTab === 'preferences' && (
          <ProfilePreferencesTab userProfile={userProfile} onRefreshProfile={onRefreshProfile} />
        )}
        {activeTab === 'autofill' && <AutofillProfileSection />}
        {activeTab === 'connections' && (
          <ProfileConnectionsTab onNavigateOutreach={onNavigateOutreach} />
        )}
      </div>
    </div>
  );
};

export default ProfileView;
