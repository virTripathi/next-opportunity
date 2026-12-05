import React, { useState, useEffect } from 'react';
import { ThemeProvider } from './theme/ThemeContext';
import { LanguageProvider } from './i18n/LanguageContext';
import { Navbar } from './components/Navbar';
import { GoogleJobRadarView } from './components/GoogleJobRadarView';
import { UserSetupJourney } from './components/UserSetupJourney';
import { CVIntelligenceExplorer } from './components/CVIntelligenceExplorer';
import { PreferencesExplorer } from './components/PreferencesExplorer';
import { ApplicationTrackerView } from './components/ApplicationTrackerView';
import { OutreachHubView } from './components/OutreachHubView';
import { JobDetailModal, type JobDetailItem } from './components/JobDetailModal';
import { AuthPage } from './components/AuthPage';
import {
  isSafeHttpUrl,
  type AuthStatusResponse,
  type CandidateProfile,
} from '@next-opportunity/shared-types';
import { api } from './api/client';
import { ExternalLink, Compass } from 'lucide-react';
import { useRouter, type AppRoute } from './router/router';

export const MainAppContent: React.FC = () => {
  const { route, navigate } = useRouter();
  const [savedJobIds, setSavedJobIds] = useState<string[]>([]);
  const [appliedJobIds, setAppliedJobIds] = useState<string[]>([]);
  const [detailModalJob, setDetailModalJob] = useState<JobDetailItem | null>(null);

  // Authentication & Registration Status State
  const [user, setUser] = useState<any>(() => {
    const saved = localStorage.getItem('no_user');
    if (!saved) return null;
    try {
      return JSON.parse(saved);
    } catch {
      localStorage.removeItem('no_user');
      return null;
    }
  });
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [userProfile, setUserProfile] = useState<CandidateProfile | null>(null);
  const [isCheckingProfile, setIsCheckingProfile] = useState<boolean>(false);
  const [isHydratingSession, setIsHydratingSession] = useState<boolean>(false);
  const [sessionExpiredMsg, setSessionExpiredMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const lastFetchedAuthRef = React.useRef(false);

  const fetchAuthStatus = () => {
    api
      .getAuthStatus()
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
        navigate('setup');
      }
    } catch (err: any) {
      console.warn('Profile fetch warning (using local setup state):', err);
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
      localStorage.removeItem('no_user');
      setSessionExpiredMsg('Authentication credentials expired. Please sign in again.');
      fetchAuthStatus();
      navigate('radar');
    };

    api.setOnUnauthorized(handleUnauthorized);
    window.addEventListener('auth:unauthorized', handleUnauthorized);

    if (!lastFetchedAuthRef.current) {
      lastFetchedAuthRef.current = true;
      fetchAuthStatus();
    }
    if (!user) {
      return () => {
        window.removeEventListener('auth:unauthorized', handleUnauthorized);
      };
    }

    if (api.getToken()) {
      checkAndLoadUserProfile(user);
      loadApplications();
    } else if (typeof api.refreshTokens === 'function') {
      setIsHydratingSession(true);
      api
        .refreshTokens()
        .then(() => {
          checkAndLoadUserProfile(user);
          loadApplications();
        })
        .catch(() => {
          setUser(null);
          localStorage.removeItem('no_user');
        })
        .finally(() => setIsHydratingSession(false));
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
    const prevSaved = savedJobIds;
    const nextSaved = isCurrentlySaved
      ? savedJobIds.filter((item) => item !== id)
      : [...savedJobIds, id];
    setActionError(null);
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
    } catch (err: any) {
      setSavedJobIds(prevSaved);
      setActionError(err?.message || 'Failed to update saved job on server.');
    }
  };

  const handleApplyJob = async (job: any) => {
    if (!job?.id) return;
    const prevApplied = appliedJobIds;
    setActionError(null);
    setAppliedJobIds((prev) => (prev.includes(job.id) ? prev : [...prev, job.id]));
    const targetUrl = job.applyUrl || job.canonicalUrl;
    if (targetUrl && isSafeHttpUrl(targetUrl)) {
      window.open(targetUrl, '_blank', 'noopener,noreferrer');
    }
    try {
      await api.trackApplication({
        jobId: job.id,
        status: 'APPLIED',
        appliedAt: new Date().toISOString(),
      });
    } catch (err: any) {
      setAppliedJobIds(prevApplied);
      setActionError(err?.message || 'Failed to record job application on server.');
    }
  };

  const handleLoginSuccess = async (loggedUser: any) => {
    setSessionExpiredMsg(null);
    localStorage.setItem('no_user', JSON.stringify(loggedUser));
    setUser(loggedUser);
    fetchAuthStatus();
  };

  const handleLogout = async () => {
    setUser(null);
    setUserProfile(null);
    setSessionExpiredMsg(null);
    setActionError(null);
    localStorage.removeItem('no_user');
    await api.logout();
    fetchAuthStatus();
    navigate('radar');
  };

  const handleOnboardingComplete = async () => {
    navigate('radar');
    if (user) {
      localStorage.setItem(`no_onboarding_completed_${user.id}`, 'true');
      await checkAndLoadUserProfile(user);
    }
  };

  if (isHydratingSession) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: 'var(--bg-page)',
          color: 'var(--text-dim)',
        }}
      >
        Restoring session...
      </div>
    );
  }

  // Requirement: "By default the whole app should be locked under authenticated state"
  if (!user || !api.getToken()) {
    return (
      <div style={{ minHeight: '100vh', backgroundColor: 'var(--bg-page)' }}>
        <AuthPage
          initialMode={authStatus && !authStatus.hasAdmin ? 'signup' : 'login'}
          registrationAllowed={authStatus?.registrationAllowed}
          hasAdmin={authStatus?.hasAdmin}
          edition={authStatus?.edition}
          deferStatusFetch={true}
          initialError={sessionExpiredMsg || undefined}
          onSuccess={handleLoginSuccess}
        />
      </div>
    );
  }

  // Profile resolution state
  if (isCheckingProfile && !userProfile) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: 'var(--bg-page)',
          flexDirection: 'column',
          gap: 16,
        }}
      >
        <div
          style={{
            width: 44,
            height: 44,
            borderRadius: '50%',
            border: '3px solid var(--border-subtle)',
            borderTopColor: 'var(--vira-accent, #7c3aed)',
            animation: 'spin 0.8s linear infinite',
          }}
        />
        <span style={{ fontSize: '0.9rem', color: 'var(--text-dim)', fontWeight: 600 }}>
          Loading candidate profile...
        </span>
      </div>
    );
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        minHeight: '100vh',
        backgroundColor: 'var(--bg-page)',
      }}
    >
      {/* Top Header / Navigation with synchronized URL routing */}
      <Navbar
        activeTab={route === 'setup' ? '' : route}
        setActiveTab={(tab) => navigate(tab as AppRoute)}
        savedCount={savedJobIds.length}
        user={user}
        authStatus={authStatus}
        onOpenAuth={() => {}}
        onLogout={handleLogout}
        onStartOnboarding={() => navigate('setup')}
      />

      {/* Main Content Area */}
      <main style={{ flex: 1, paddingBottom: 60 }}>
        {actionError && (
          <div
            role="alert"
            style={{
              maxWidth: 1100,
              margin: '12px auto 0',
              padding: '10px 14px',
              borderRadius: 8,
              backgroundColor: 'rgba(239, 68, 68, 0.12)',
              border: '1px solid rgba(239, 68, 68, 0.35)',
              color: '#dc2626',
              fontSize: '0.85rem',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <span>{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'inherit',
                cursor: 'pointer',
                fontWeight: 600,
              }}
            >
              Dismiss
            </button>
          </div>
        )}
        {route === 'setup' ? (
          <UserSetupJourney
            user={user}
            initialProfile={userProfile}
            onComplete={handleOnboardingComplete}
          />
        ) : (
          <>
            {route === 'radar' && (
              <GoogleJobRadarView
                savedJobIds={savedJobIds}
                onToggleSaveJob={handleToggleSaveJob}
                appliedJobIds={appliedJobIds}
                onApplyJob={handleApplyJob}
                userProfile={userProfile}
              />
            )}

            {route === 'tracker' && (
              <ApplicationTrackerView onApplicationsChanged={loadApplications} />
            )}

            {route === 'outreach' && <OutreachHubView />}

            {route === 'cv' && (
              <CVIntelligenceExplorer
                userProfile={userProfile}
                user={user}
                onRefreshProfile={() => checkAndLoadUserProfile(user)}
              />
            )}

            {route === 'preferences' && (
              <PreferencesExplorer
                savedJobIds={savedJobIds}
                onToggleSaveJob={handleToggleSaveJob}
                onOpenJobDetail={(job) => setDetailModalJob(job)}
                userProfile={userProfile}
                onRefreshProfile={() => checkAndLoadUserProfile(user)}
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
      <footer
        style={{
          backgroundColor: 'var(--bg-card)',
          borderTop: '1px solid var(--border-subtle)',
          padding: '16px 24px',
          color: 'var(--text-dim)',
          fontSize: '0.8rem',
        }}
      >
        <div
          style={{
            maxWidth: 1380,
            margin: '0 auto',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 16,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            {user && (
              <span style={{ color: 'var(--text-main)', fontWeight: 600 }}>
                Signed in as {user.name || user.email}
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
            <button
              onClick={() => navigate('setup')}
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
              Setup Wizard
            </button>

            <span>Next-Opportunity v0.2.0</span>
            <a
              href={`${(import.meta.env.VITE_API_URL || '').replace(/\/+$/, '')}/docs`}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                color: 'var(--text-dim)',
                textDecoration: 'none',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
              }}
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
