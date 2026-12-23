import React, { useState, useEffect, useRef, useCallback } from 'react';
import { ThemeProvider } from './theme/ThemeContext';
import { Navbar } from './components/Navbar';
import { GoogleJobRadarView } from './components/GoogleJobRadarView';
import { UserSetupJourney } from './components/UserSetupJourney';
import { ProfileView } from './components/ProfileView';
import { ApplicationTrackerView } from './components/ApplicationTrackerView';
import { OutreachHubView } from './components/OutreachHubView';
import { JobDetailView } from './components/JobDetailView';
import { ExtensionDownloadView } from './components/ExtensionDownloadView';
import { LandingPage } from './components/LandingPage';
import { AuthPage } from './components/AuthPage';
import { ByokUnlockModal } from './components/ByokUnlockModal';
import { byokVaultStore } from './crypto/byok-vault.store';
import {
  connectExtensionWithCode,
  pingExtension,
  syncExtensionByok,
} from './utils/extension-bridge';
import {
  isSafeHttpUrl,
  type AuthStatusResponse,
  type CandidateProfile,
  type JobRecord,
} from '@nextop/shared-types';
import { api } from './api/client';
import { useRouter, loginDestination, type AppRoute } from './router/router';

interface PendingApplyConfirmation {
  jobId: string;
  title: string;
  company: string;
}

const PENDING_APPLY_STORAGE_KEY = 'no_pending_apply_confirm';
const CONNECT_EXTENSION_INTENT_KEY = 'no_connect_extension_intent';

function hasSessionHintCookie(): boolean {
  if (typeof document === 'undefined') return false;
  return document.cookie.split(';').some((c) => c.trim().startsWith('no_session='));
}

function clearSessionHintCookie(): void {
  if (typeof document === 'undefined') return;
  document.cookie = 'no_session=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
}

export const MainAppContent: React.FC = () => {
  const { path, search, route, profileTab, jobId, jobOrigin, navigate, navigateToJob } =
    useRouter();
  const [savedJobs, setSavedJobs] = useState<JobRecord[]>([]);
  const [viewedJobIds, setViewedJobIds] = useState<string[]>([]);
  const [appliedJobIds, setAppliedJobIds] = useState<string[]>([]);
  const [autoTriggerInitialSearch, setAutoTriggerInitialSearch] = useState<boolean>(false);
  const [detailRefreshSignal, setDetailRefreshSignal] = useState<number>(0);
  const [pendingApplyConfirm, setPendingApplyConfirm] = useState<PendingApplyConfirmation | null>(
    null,
  );
  const armedApplyIntentRef = useRef<PendingApplyConfirmation | null>(null);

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
  const [profileLoadError, setProfileLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [extensionHandoffMessage, setExtensionHandoffMessage] = useState<string | null>(null);
  const [showPublicAuth, setShowPublicAuth] = useState<boolean>(false);
  const [byokPromptOpen, setByokPromptOpen] = useState<boolean>(false);
  const byokResolverRef = useRef<((unlocked: boolean) => void) | null>(null);
  const lastFetchedAuthRef = React.useRef(false);
  const attemptedCookieRefreshRef = React.useRef(false);

  const [statusError, setStatusError] = useState('');
  const publicPath = path.replace(/\/$/, '') || '/';
  const isAuthPage = ['/login', '/register', '/verify-email', '/auth'].includes(publicPath);
  useEffect(() => {
    if (
      isHydratingSession ||
      user ||
      (hasSessionHintCookie() && !attemptedCookieRefreshRef.current)
    )
      return;
    if (!isAuthPage && publicPath !== '/' && route !== 'extension') {
      window.history.replaceState(null, '', '/login?next=' + encodeURIComponent(path + search));
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  }, [user, isHydratingSession, path, search, publicPath, route, isAuthPage]);

  const fetchAuthStatus = () => {
    api
      .getAuthStatus()
      .then((status) => {
        setAuthStatus(status);
        setStatusError('');
      })
      .catch((err) => setStatusError(err.message));
  };

  const checkAndLoadUserProfile = async (currentUser: any) => {
    if (!currentUser) return;
    setIsCheckingProfile(true);
    setProfileLoadError(null);

    try {
      const profile = await api.getProfile();
      setUserProfile(profile);

      const onboardingFlag = localStorage.getItem(`no_onboarding_completed_${currentUser.id}`);
      const hasSkills = profile?.skills && profile.skills.length > 0;
      const hasTitles = profile?.targetTitles && profile.targetTitles.length > 0;
      const hasDocs = (profile as any)?.documents && (profile as any).documents.length > 0;

      if (route !== 'extension' && !onboardingFlag && !hasSkills && !hasTitles && !hasDocs) {
        navigate('setup');
      }
    } catch (err: any) {
      if (err.message?.includes('401') || err.message?.includes('Unauthorized')) {
        handleLogout();
      } else {
        setProfileLoadError(err?.message || 'Failed to load your profile from server.');
      }
    } finally {
      setIsCheckingProfile(false);
    }
  };

  useEffect(() => {
    const handleUnauthorized = () => {
      setUser(null);
      setUserProfile(null);
      setProfileLoadError(null);
      byokVaultStore.setActiveUserId(null);
      localStorage.removeItem('no_user');
      clearSessionHintCookie();
      setSessionExpiredMsg('Authentication credentials expired. Please sign in again.');
      fetchAuthStatus();
      navigate('/login');
    };

    byokVaultStore.setActiveUserId(user?.id ?? null);
    if (user?.id) {
      void byokVaultStore.hydrateAutoUnlock(user.id);
    }
    api.setOnUnauthorized(handleUnauthorized);
    if (typeof api.setOnByokRequired === 'function') {
      api.setOnByokRequired(
        () =>
          new Promise<boolean>((resolve) => {
            byokResolverRef.current = resolve;
            setByokPromptOpen(true);
          }),
      );
    }
    window.addEventListener('auth:unauthorized', handleUnauthorized);

    if (!lastFetchedAuthRef.current) {
      lastFetchedAuthRef.current = true;
      fetchAuthStatus();
    }

    if (api.getToken()) {
      if (user) {
        checkAndLoadUserProfile(user);
        loadApplications();
      }
    } else if (
      typeof api.refreshTokens === 'function' &&
      (Boolean(user) || (hasSessionHintCookie() && !attemptedCookieRefreshRef.current))
    ) {
      attemptedCookieRefreshRef.current = true;
      setIsHydratingSession(true);
      api
        .refreshTokens()
        .then(async (refreshed) => {
          let resolvedUser = refreshed?.user ?? user;
          if (
            !resolvedUser &&
            refreshed?.accessToken &&
            refreshed.accessToken.split('.').length === 3
          ) {
            try {
              const payload = JSON.parse(atob(refreshed.accessToken.split('.')[1]));
              if (payload?.sub) {
                resolvedUser = {
                  id: payload.sub,
                  email: payload.email || '',
                  role: payload.role || 'user',
                };
              }
            } catch {
              // Fall through to profile lookup
            }
          }
          if (!resolvedUser && typeof api.getProfile === 'function') {
            const p = await api.getProfile();
            if (p?.id) {
              resolvedUser = {
                id: p.userId || p.id,
                email: p.email || '',
                name: p.name,
                role: 'user',
              };
            }
          }
          if (resolvedUser) {
            localStorage.setItem('no_user', JSON.stringify(resolvedUser));
            if (!user) {
              setUser(resolvedUser);
              return;
            }
            checkAndLoadUserProfile(resolvedUser);
            loadApplications();
          } else {
            clearSessionHintCookie();
          }
        })
        .catch(() => {
          setUser(null);
          localStorage.removeItem('no_user');
          clearSessionHintCookie();
        })
        .finally(() => setIsHydratingSession(false));
    }

    return () => {
      window.removeEventListener('auth:unauthorized', handleUnauthorized);
      if (typeof api.setOnByokRequired === 'function') {
        api.setOnByokRequired(null);
      }
      if (byokResolverRef.current) {
        byokResolverRef.current(false);
        byokResolverRef.current = null;
      }
    };
  }, [user]);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('connect_extension') === '1') {
        sessionStorage.setItem(CONNECT_EXTENSION_INTENT_KEY, '1');
        params.delete('connect_extension');
        const nextQuery = params.toString();
        const cleanUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}`;
        window.history.replaceState({}, document.title, cleanUrl);
      }
    } catch {
      // Ignore storage or history restrictions
    }
  }, []);

  useEffect(() => {
    if (!user || !api.getToken() || route === 'setup' || isCheckingProfile) {
      return;
    }
    let hasIntent = false;
    try {
      hasIntent = sessionStorage.getItem(CONNECT_EXTENSION_INTENT_KEY) === '1';
      if (hasIntent) {
        sessionStorage.removeItem(CONNECT_EXTENSION_INTENT_KEY);
      }
    } catch {
      hasIntent = false;
    }
    if (!hasIntent) return;

    void (async () => {
      try {
        const status = await pingExtension();
        if (!status.installed) {
          navigate('extension');
          return;
        }
        const { code } = await api.createExtensionHandoffCode();
        const connected = await connectExtensionWithCode(code);
        const syncPayload = await byokVaultStore.exportForExtension(user.id).catch(() => null);
        if (syncPayload) {
          await syncExtensionByok(syncPayload).catch(() => undefined);
        }
        setExtensionHandoffMessage(
          `Chrome extension connected as ${connected.email}. You can switch back to your job tab.`,
        );
      } catch (err) {
        setActionError(
          err instanceof Error ? err.message : 'Could not complete Chrome extension handoff.',
        );
      }
    })();
  }, [user, route, isCheckingProfile, navigate]);

  const loadApplications = useCallback(async () => {
    try {
      const apps = await api.getApplications();
      const saved = apps.filter((a) => a.status === 'SAVED').map((a) => a.job);
      const viewed = apps.filter((a) => a.status === 'VIEWED').map((a) => a.jobId);
      const applied = apps
        .filter((a) => a.status !== 'SAVED' && a.status !== 'VIEWED')
        .map((a) => a.jobId);
      setSavedJobs(saved);
      setViewedJobIds(viewed);
      setAppliedJobIds(applied);
    } catch (err: any) {
      if (!(err?.message?.includes('401') || err?.message?.includes('Unauthorized'))) {
        setActionError(err?.message || 'Failed to load tracked applications from server.');
      }
    }
  }, []);

  useEffect(() => {
    const surfacePendingApply = () => {
      if (document.visibilityState && document.visibilityState === 'hidden') {
        return;
      }
      let intent = armedApplyIntentRef.current;
      if (!intent) {
        try {
          const raw = sessionStorage.getItem(PENDING_APPLY_STORAGE_KEY);
          if (raw) {
            intent = JSON.parse(raw) as PendingApplyConfirmation;
          }
        } catch {
          sessionStorage.removeItem(PENDING_APPLY_STORAGE_KEY);
        }
      }
      if (intent && !appliedJobIds.includes(intent.jobId)) {
        armedApplyIntentRef.current = null;
        sessionStorage.removeItem(PENDING_APPLY_STORAGE_KEY);
        setPendingApplyConfirm(intent);
      }
    };

    window.addEventListener('focus', surfacePendingApply);
    document.addEventListener('visibilitychange', surfacePendingApply);
    return () => {
      window.removeEventListener('focus', surfacePendingApply);
      document.removeEventListener('visibilitychange', surfacePendingApply);
    };
  }, [appliedJobIds]);

  const handleToggleSaveJob = async (job: JobRecord) => {
    const { id } = job;
    const isCurrentlySaved = savedJobs.some((item) => item.id === id);
    const prevSaved = savedJobs;
    const nextSaved = isCurrentlySaved
      ? savedJobs.filter((item) => item.id !== id)
      : [job, ...savedJobs];
    setActionError(null);
    setSavedJobs(nextSaved);

    try {
      if (isCurrentlySaved) {
        const apps = await api.getApplications();
        const match = apps.find((a) => a.jobId === id);
        if (match) {
          await api.deleteApplication(match.id);
        }
      } else {
        await api.trackApplication({ jobId: id, status: 'SAVED' });
        setViewedJobIds((prev) => prev.filter((item) => item !== id));
      }
      setDetailRefreshSignal((s) => s + 1);
    } catch (err: any) {
      setSavedJobs(prevSaved);
      setActionError(err?.message || 'Failed to update saved job on server.');
    }
  };

  const handleApplyJob = async (job: any) => {
    if (!job?.id) return;
    const prevViewed = viewedJobIds;
    setActionError(null);

    const targetUrl = job.applyUrl || job.canonicalUrl;
    if (targetUrl && isSafeHttpUrl(targetUrl)) {
      window.open(targetUrl, '_blank', 'noopener,noreferrer');
    }

    if (appliedJobIds.includes(job.id)) {
      return;
    }

    const intent: PendingApplyConfirmation = {
      jobId: job.id,
      title: job.title || 'this role',
      company: job.company || 'this company',
    };
    armedApplyIntentRef.current = intent;
    try {
      sessionStorage.setItem(PENDING_APPLY_STORAGE_KEY, JSON.stringify(intent));
    } catch {
      // Ignore sessionStorage restrictions
    }

    if (!savedJobs.some((item) => item.id === job.id) && !viewedJobIds.includes(job.id)) {
      setViewedJobIds((prev) => (prev.includes(job.id) ? prev : [...prev, job.id]));
    }

    try {
      await api.trackApplication({
        jobId: job.id,
        status: 'VIEWED',
      });
      setDetailRefreshSignal((s) => s + 1);
    } catch (err: any) {
      setViewedJobIds(prevViewed);
      setActionError(err?.message || 'Failed to record job view on server.');
    }
  };

  const handleConfirmApplied = async () => {
    if (!pendingApplyConfirm) return;
    const target = pendingApplyConfirm;
    setPendingApplyConfirm(null);
    setActionError(null);
    setAppliedJobIds((prev) => (prev.includes(target.jobId) ? prev : [...prev, target.jobId]));
    setViewedJobIds((prev) => prev.filter((id) => id !== target.jobId));
    setSavedJobs((prev) => prev.filter((job) => job.id !== target.jobId));
    try {
      await api.trackApplication({
        jobId: target.jobId,
        status: 'APPLIED',
        appliedAt: new Date().toISOString(),
      });
      await loadApplications();
      setDetailRefreshSignal((s) => s + 1);
    } catch (err: any) {
      setActionError(err?.message || 'Failed to mark job as applied.');
      await loadApplications();
    }
  };

  const handleSaveForLaterFromConfirm = async () => {
    if (!pendingApplyConfirm) return;
    const target = pendingApplyConfirm;
    setPendingApplyConfirm(null);
    setActionError(null);
    setViewedJobIds((prev) => prev.filter((id) => id !== target.jobId));
    try {
      await api.trackApplication({
        jobId: target.jobId,
        status: 'SAVED',
      });
      await loadApplications();
      setDetailRefreshSignal((s) => s + 1);
    } catch (err: any) {
      setActionError(err?.message || 'Failed to save job for later.');
      await loadApplications();
    }
  };

  const handleLoginSuccess = async (loggedUser: any) => {
    attemptedCookieRefreshRef.current = true;
    setSessionExpiredMsg(null);
    setShowPublicAuth(false);
    localStorage.setItem('no_user', JSON.stringify(loggedUser));
    if (isAuthPage) {
      navigate(loginDestination(search));
    }
    setUser(loggedUser);
    fetchAuthStatus();
  };

  const handleLogout = async () => {
    attemptedCookieRefreshRef.current = true;
    let logoutWarning: string | null = null;
    try {
      await api.logout();
    } catch (err: any) {
      logoutWarning =
        err?.message || 'Server logout failed; your browser session cookie may still be active.';
    }
    setUser(null);
    setUserProfile(null);
    setProfileLoadError(null);
    setSavedJobs([]);
    setViewedJobIds([]);
    setAppliedJobIds([]);
    setPendingApplyConfirm(null);
    setAutoTriggerInitialSearch(false);
    setSessionExpiredMsg(logoutWarning);
    setActionError(null);
    byokVaultStore.setActiveUserId(null);
    localStorage.removeItem('no_user');
    clearSessionHintCookie();
    fetchAuthStatus();
    navigate('radar');
  };

  const handleOnboardingComplete = async () => {
    setAutoTriggerInitialSearch(true);
    navigate('radar');
    if (user) {
      localStorage.setItem(`no_onboarding_completed_${user.id}`, 'true');
      await checkAndLoadUserProfile(user);
    }
  };

  const handleOnboardingSkip = () => {
    if (user) {
      localStorage.setItem(`no_onboarding_completed_${user.id}`, 'true');
    }
    navigate('radar');
  };

  if (isHydratingSession) {
    return (
      <main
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
      </main>
    );
  }

  if (!user || !api.getToken()) {
    if (route === 'extension' && !showPublicAuth) {
      return (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            minHeight: '100vh',
            backgroundColor: 'var(--bg-page)',
          }}
        >
          <Navbar
            activeTab={route}
            originTab={jobOrigin}
            setActiveTab={(tab) => {
              if (tab === 'extension') {
                navigate('extension');
              } else {
                setShowPublicAuth(true);
              }
            }}
            savedCount={savedJobs.length}
            user={null}
            authStatus={authStatus}
            onOpenAuth={() => setShowPublicAuth(true)}
            onLogout={handleLogout}
          />
          <main style={{ flex: 1, paddingBottom: 60 }}>
            <ExtensionDownloadView user={null} onRequestSignIn={() => setShowPublicAuth(true)} />
          </main>
        </div>
      );
    }

    if (publicPath === '/' && !sessionExpiredMsg) {
      return <LandingPage status={authStatus} error={statusError} />;
    }
    const mode =
      publicPath === '/register' ? 'signup' : publicPath === '/verify-email' ? 'verify' : 'login';
    return (
      <AuthPage
        key={mode}
        mode={mode}
        status={authStatus}
        initialError={sessionExpiredMsg || statusError}
        onBack={showPublicAuth ? () => setShowPublicAuth(false) : undefined}
        onSuccess={handleLoginSuccess}
      />
    );
  }

  if (isCheckingProfile && !userProfile) {
    return (
      <main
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
            width: 36,
            height: 36,
            borderRadius: '50%',
            border: '2.5px solid var(--border-subtle)',
            borderTopColor: 'var(--accent-primary)',
            animation: 'spin 0.8s linear infinite',
          }}
        />
        <span style={{ fontSize: '0.88rem', color: 'var(--text-dim)', fontWeight: 500 }}>
          Loading profile...
        </span>
      </main>
    );
  }

  if (route === 'setup') {
    return (
      <div style={{ minHeight: '100vh', backgroundColor: 'var(--bg-page)' }}>
        <UserSetupJourney
          user={user}
          initialProfile={userProfile}
          allowOllama={authStatus?.edition !== 'pro'}
          onComplete={handleOnboardingComplete}
          onSkip={handleOnboardingSkip}
          onLogout={handleLogout}
        />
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
      <Navbar
        activeTab={route}
        originTab={jobOrigin}
        setActiveTab={(tab) => navigate(tab as AppRoute)}
        savedCount={savedJobs.length}
        user={user}
        authStatus={authStatus}
        onOpenAuth={() => {}}
        onLogout={handleLogout}
      />

      <main style={{ flex: 1, paddingBottom: 60 }}>
        {pendingApplyConfirm && (
          <div
            role="status"
            style={{
              maxWidth: 1100,
              margin: '12px auto 0',
              padding: '12px 16px',
              borderRadius: 10,
              backgroundColor: 'var(--bg-card)',
              border: '1px solid var(--accent-primary)',
              boxShadow: 'var(--shadow-card)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 12,
              fontSize: '0.86rem',
            }}
          >
            <span style={{ color: 'var(--text-main)', fontWeight: 600 }}>
              Did you finish applying to {pendingApplyConfirm.title} at{' '}
              {pendingApplyConfirm.company}?
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={handleConfirmApplied}
                style={{
                  padding: '6px 12px',
                  borderRadius: 6,
                  border: 'none',
                  backgroundColor: 'var(--accent-primary)',
                  color: '#ffffff',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Yes, mark Applied
              </button>
              <button
                type="button"
                onClick={handleSaveForLaterFromConfirm}
                style={{
                  padding: '6px 12px',
                  borderRadius: 6,
                  border: '1px solid var(--border-subtle)',
                  backgroundColor: 'var(--bg-card-subtle)',
                  color: 'var(--text-main)',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Save for later
              </button>
              <button
                type="button"
                onClick={() => setPendingApplyConfirm(null)}
                style={{
                  padding: '6px 10px',
                  borderRadius: 6,
                  border: 'none',
                  backgroundColor: 'transparent',
                  color: 'var(--text-dim)',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Not now
              </button>
            </div>
          </div>
        )}

        {extensionHandoffMessage && (
          <div
            role="status"
            style={{
              maxWidth: 1100,
              margin: '12px auto 0',
              padding: '10px 14px',
              borderRadius: 8,
              backgroundColor: 'rgba(16, 185, 129, 0.12)',
              border: '1px solid rgba(16, 185, 129, 0.3)',
              color: 'var(--status-green-text)',
              fontSize: '0.85rem',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 12,
            }}
          >
            <span>{extensionHandoffMessage}</span>
            <button
              type="button"
              onClick={() => setExtensionHandoffMessage(null)}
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

        {profileLoadError && (
          <div
            role="alert"
            style={{
              maxWidth: 1100,
              margin: '12px auto 0',
              padding: '10px 14px',
              borderRadius: 8,
              backgroundColor: 'rgba(239, 68, 68, 0.12)',
              border: '1px solid rgba(239, 68, 68, 0.35)',
              color: 'var(--status-red-text, #b91c1c)',
              fontSize: '0.85rem',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <span>{profileLoadError}</span>
            <button
              type="button"
              onClick={() => checkAndLoadUserProfile(user)}
              style={{
                padding: '4px 10px',
                borderRadius: 6,
                border: '1px solid currentColor',
                background: 'transparent',
                color: 'inherit',
                cursor: 'pointer',
                fontWeight: 600,
              }}
            >
              Retry
            </button>
          </div>
        )}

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
              color: 'var(--status-red-text, #b91c1c)',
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

        {route === 'radar' && (
          <GoogleJobRadarView
            savedJobs={savedJobs}
            onRefreshSaved={loadApplications}
            viewedJobIds={viewedJobIds}
            onToggleSaveJob={handleToggleSaveJob}
            appliedJobIds={appliedJobIds}
            onApplyJob={handleApplyJob}
            onOpenJobDetail={(targetId) => navigateToJob(targetId, 'radar')}
            userProfile={userProfile}
            autoTriggerSearch={autoTriggerInitialSearch}
            onAutoTriggerConsumed={() => setAutoTriggerInitialSearch(false)}
          />
        )}

        {route === 'job-detail' && jobId && (
          <JobDetailView
            jobId={jobId}
            fromTab={jobOrigin}
            onBack={() => navigate(jobOrigin)}
            onApplyJob={handleApplyJob}
            onApplicationsChanged={loadApplications}
            onNavigateConnections={() => navigate('/profile?tab=connections')}
            refreshSignal={detailRefreshSignal}
          />
        )}

        {route === 'tracker' && (
          <ApplicationTrackerView
            onApplicationsChanged={loadApplications}
            onOpenJobDetail={(targetId) => navigateToJob(targetId, 'tracker')}
          />
        )}

        {route === 'outreach' && <OutreachHubView />}

        {route === 'extension' && <ExtensionDownloadView user={user} onRequestSignIn={() => {}} />}

        {route === 'profile' && (
          <ProfileView
            userProfile={userProfile}
            initialTab={profileTab}
            allowOllama={authStatus?.edition !== 'pro'}
            onRefreshProfile={() => checkAndLoadUserProfile(user)}
            onNavigateOutreach={() => navigate('outreach')}
            onTabChange={(tab) => navigate(`/profile?tab=${tab}`)}
          />
        )}
      </main>

      <ByokUnlockModal
        open={byokPromptOpen}
        allowOllama={authStatus?.edition !== 'pro'}
        onUnlocked={() => {
          setByokPromptOpen(false);
          const resolve = byokResolverRef.current;
          byokResolverRef.current = null;
          resolve?.(true);
        }}
        onCancel={() => {
          setByokPromptOpen(false);
          const resolve = byokResolverRef.current;
          byokResolverRef.current = null;
          resolve?.(false);
        }}
      />

      <footer
        style={{
          backgroundColor: 'var(--bg-card)',
          borderTop: '1px solid var(--border-subtle)',
          padding: '14px 24px',
          color: 'var(--text-dim)',
          fontSize: '0.78rem',
          textAlign: 'center',
        }}
      >
        <span>nextop v0.2.0</span>
      </footer>
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <ThemeProvider>
      <MainAppContent />
    </ThemeProvider>
  );
};

export default App;
