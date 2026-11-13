import React, { useState, useEffect } from 'react';
import { ThemeProvider } from './theme/ThemeContext';
import { LanguageProvider } from './i18n/LanguageContext';
import { Navbar } from './components/Navbar';
import { GoogleJobRadarView } from './components/GoogleJobRadarView';
import { UserSetupJourney } from './components/UserSetupJourney';
import { CVIntelligenceExplorer } from './components/CVIntelligenceExplorer';
import { PreferencesExplorer } from './components/PreferencesExplorer';
import { ApplicationTrackerView } from './components/ApplicationTrackerView';
import { JobDetailModal, type JobDetailItem } from './components/JobDetailModal';
import { AuthPage } from './components/AuthPage';
import type { AuthStatusResponse, CandidateProfile } from '@next-opportunity/shared-types';
import { api } from './api/client';
import { Shield, Database, ExternalLink, Compass } from 'lucide-react';

export const MainAppContent: React.FC = () => {
  const [activeTab, setActiveTab] = useState<string>('radar');
  const [savedJobIds, setSavedJobIds] = useState<string[]>([]);
  const [appliedJobIds, setAppliedJobIds] = useState<string[]>([]);
  const [detailModalJob, setDetailModalJob] = useState<JobDetailItem | null>(null);

  // Authentication & Registration Status State
  const [user, setUser] = useState<any>(() => {
    const saved = localStorage.getItem('no_user');
    const token = localStorage.getItem('no_access_token');
    return saved && token ? JSON.parse(saved) : null;
  });
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [userProfile, setUserProfile] = useState<CandidateProfile | null>(null);
  const [isOnboarding, setIsOnboarding] = useState<boolean>(false);
  const [isCheckingProfile, setIsCheckingProfile] = useState<boolean>(false);
  const [sessionExpiredMsg, setSessionExpiredMsg] = useState<string | null>(null);

  const fetchAuthStatus = () => {
    api.getAuthStatus()
      .then((status) => setAuthStatus(status))
      .catch((err) => console.warn('Could not fetch registration status', err));
  };

  // Inspect user profile to check if preferences journey has been completed
  const checkAndLoadUserProfile = async (currentUser: any) => {
    if (!currentUser) return;
    setIsCheckingProfile(true);

    try {
      const profile = await api.getProfile();
      setUserProfile(profile);

      // Check whether user left setup incomplete
      const onboardingFlag = localStorage.getItem(`no_onboarding_completed_${currentUser.id}`);
      const hasSkills = profile?.skills && profile.skills.length > 0;
      const hasTitles = profile?.targetTitles && profile.targetTitles.length > 0;
      const hasDocs = (profile as any)?.documents && (profile as any).documents.length > 0;

      if (!onboardingFlag && !hasSkills && !hasTitles && !hasDocs) {
        // Start from where user left: user preferences/profile journey is not set
        setIsOnboarding(true);
      } else {
        setIsOnboarding(false);
      }
    } catch (err: any) {
      console.warn('Profile fetch warning (using local setup state):', err);
      // If profile request returns 401 or invalid token, reset auth
      if (err.message?.includes('401') || err.message?.includes('Unauthorized')) {
        handleLogout();
      }
    } finally {
      setIsCheckingProfile(false);
    }
  };

  useEffect(() => {
    const handleUnauthorized = () => {
      setUser(null);
      setUserProfile(null);
      setIsOnboarding(false);
      localStorage.removeItem('no_user');
      setSessionExpiredMsg('Authentication credentials expired. Please sign in again.');
      fetchAuthStatus();
    };

    api.setOnUnauthorized(handleUnauthorized);
    window.addEventListener('auth:unauthorized', handleUnauthorized);

    fetchAuthStatus();
    if (user && api.getToken()) {
      checkAndLoadUserProfile(user);
      loadApplications();
    }

    return () => {
      window.removeEventListener('auth:unauthorized', handleUnauthorized);
    };
  }, [user]);

  const loadApplications = async () => {
    try {
      const apps = await api.getApplications();
      const saved = apps.filter((a) => a.status === 'SAVED').map((a) => a.jobId);
      const applied = apps.filter((a) => a.status !== 'SAVED').map((a) => a.jobId);
      setSavedJobIds(saved);
      setAppliedJobIds(applied);
    } catch (err) {
      console.warn('Could not load applications from server', err);
    }
  };

  const handleToggleSaveJob = async (id: string) => {
    const isCurrentlySaved = savedJobIds.includes(id);
    const nextSaved = isCurrentlySaved
      ? savedJobIds.filter((item) => item !== id)
      : [...savedJobIds, id];
    setSavedJobIds(nextSaved);

    try {
      if (isCurrentlySaved) {
        const apps = await api.getApplications();
        const match = apps.find((a) => a.jobId === id);
        if (match) {
          await api.deleteApplication(match.id);
        }
      } else {
        await api.trackApplication({ jobId: id, status: 'SAVED' });
      }
    } catch (err) {
      console.warn('Failed to sync saved job to server', err);
    }
  };

  const handleApplyJob = async (job: any) => {
    if (!job?.id) return;
    setAppliedJobIds((prev) => (prev.includes(job.id) ? prev : [...prev, job.id]));
    const targetUrl = job.applyUrl || job.canonicalUrl;
    if (targetUrl) {
      window.open(targetUrl, '_blank', 'noopener,noreferrer');
    }
    try {
      await api.trackApplication({
        jobId: job.id,
        status: 'APPLIED',
        appliedAt: new Date().toISOString(),
      });
    } catch (err) {
      console.warn('Failed to track applied job', err);
    }
  };

  const handleLoginSuccess = async (loggedUser: any) => {
    setSessionExpiredMsg(null);
    setUser(loggedUser);
    localStorage.setItem('no_user', JSON.stringify(loggedUser));
    fetchAuthStatus();
    await checkAndLoadUserProfile(loggedUser);
  };

  const handleLogout = () => {
    setUser(null);
    setUserProfile(null);
    setIsOnboarding(false);
    setSessionExpiredMsg(null);
    localStorage.removeItem('no_user');
    api.logout();
    fetchAuthStatus();
  };

  const handleOnboardingComplete = async () => {
    setIsOnboarding(false);
    setActiveTab('radar');
    if (user) {
      localStorage.setItem(`no_onboarding_completed_${user.id}`, 'true');
      await checkAndLoadUserProfile(user);
    }
  };

  // Requirement: "By default the whole app should be locked under authenticated state"
  if (!user || !api.getToken()) {
    return (
      <div style={{ minHeight: '100vh', backgroundColor: 'var(--bg-page)' }}>
        <AuthPage
          initialMode={authStatus && !authStatus.hasAdmin ? 'signup' : 'login'}
          registrationAllowed={authStatus?.registrationAllowed}
          hasAdmin={authStatus?.hasAdmin}
          initialError={sessionExpiredMsg || undefined}
          onSuccess={handleLoginSuccess}
        />
      </div>
    );
  }

  // Profile resolution state
  if (isCheckingProfile && !userProfile) {
    return (
      <div style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'var(--bg-page)',
        flexDirection: 'column',
        gap: 16,
      }}>
        <div style={{
          width: 44,
          height: 44,
          borderRadius: '50%',
          border: '3px solid var(--border-subtle)',
          borderTopColor: 'var(--vira-accent, #7c3aed)',
          animation: 'spin 0.8s linear infinite',
        }} />
        <span style={{ fontSize: '0.9rem', color: 'var(--text-dim)', fontWeight: 600 }}>
          Calibrating candidate intelligence session...
        </span>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh', backgroundColor: 'var(--bg-page)' }}>
      {/* Top Header / Navigation */}
      <Navbar
        activeTab={isOnboarding ? '' : activeTab}
        setActiveTab={(tab) => {
          setIsOnboarding(false);
          setActiveTab(tab);
        }}
        savedCount={savedJobIds.length}
        user={user}
        authStatus={authStatus}
        onOpenAuth={() => {}}
        onLogout={handleLogout}
        onStartOnboarding={() => setIsOnboarding(true)}
      />

      {/* Main Content Area */}
      <main style={{ flex: 1, paddingBottom: 60 }}>
        {/* Onboarding Setup Journey (Requirement 1, 2, 3) */}
        {isOnboarding ? (
          <UserSetupJourney
            user={user}
            initialProfile={userProfile}
            onComplete={handleOnboardingComplete}
          />
        ) : (
          /* Main Authenticated Dashboard */
          <>
            {activeTab === 'radar' && (
              <GoogleJobRadarView
                savedJobIds={savedJobIds}
                onToggleSaveJob={handleToggleSaveJob}
                appliedJobIds={appliedJobIds}
                onApplyJob={handleApplyJob}
                userProfile={userProfile}
              />
            )}

            {activeTab === 'tracker' && (
              <ApplicationTrackerView />
            )}

            {activeTab === 'cv' && (
              <CVIntelligenceExplorer
                userProfile={userProfile}
                user={user}
                onRefreshProfile={() => checkAndLoadUserProfile(user)}
              />
            )}

            {activeTab === 'preferences' && (
              <PreferencesExplorer
                savedJobIds={savedJobIds}
                onToggleSaveJob={handleToggleSaveJob}
                onOpenJobDetail={(job) => setDetailModalJob(job)}
                userProfile={userProfile}
              />
            )}
          </>
        )}
      </main>

      {/* Shared Job Detail Modal when opened from bookmarks */}
      {detailModalJob && (
        <JobDetailModal
          job={detailModalJob}
          isOpen={true}
          onClose={() => setDetailModalJob(null)}
          isSaved={savedJobIds.includes(detailModalJob.id)}
          onToggleSave={handleToggleSaveJob}
          onApply={handleApplyJob}
          hasApplied={appliedJobIds.includes(detailModalJob.id)}
        />
      )}

      {/* Clean Minimal Footer */}
      <footer style={{
        backgroundColor: 'var(--bg-card)',
        borderTop: '1px solid var(--border-subtle)',
        padding: '20px 24px',
        color: 'var(--text-dim)',
        fontSize: '0.8rem',
      }}>
        <div style={{
          maxWidth: 1380,
          margin: '0 auto',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 16,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#10b981', fontWeight: 600 }}>
              <Shield size={14} />
              Local-First Zero-Data Leakage Architecture
            </span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Database size={14} color="var(--vira-accent)" />
              SQLite Embedded DB
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
            {user && (
              <span style={{ color: 'var(--vira-accent)', fontWeight: 600 }}>
                Logged in as {user.name || user.email}
              </span>
            )}

            <button
              onClick={() => setIsOnboarding(true)}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--text-dim)',
                cursor: 'pointer',
                fontSize: '0.8rem',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <Compass size={13} color="var(--vira-accent)" />
              Setup Journey Wizard
            </button>

            <span>Next-Opportunity v0.2.0</span>
            <a
              href="http://127.0.0.1:3000/docs"
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: 'var(--text-dim)', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 4 }}
            >
              API Docs <ExternalLink size={12} />
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <ThemeProvider>
      <LanguageProvider>
        <MainAppContent />
      </LanguageProvider>
    </ThemeProvider>
  );
};

export default App;
