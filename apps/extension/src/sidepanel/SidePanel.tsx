import { restrictLocalStorage } from '../utils/trusted-storage';
import React, { useEffect, useId, useRef, useState, useCallback } from 'react';
import {
  Briefcase,
  Copy,
  ExternalLink,
  CheckCircle,
  AlertTriangle,
  Sparkles,
  RefreshCw,
  Building,
  MapPin,
  DollarSign,
  LogIn,
  LogOut,
  User,
  Database,
  MessageSquare,
  KeyRound,
  Sun,
  Moon,
} from 'lucide-react';
import {
  BYOK_ERROR_CODE,
  formatScoreLabel,
  getScoreTier,
  normalizeNetworkFetchError,
  type ExtensionJobDetectionResult,
  type ExtensionProfileDetectionResult,
  type ExtensionReadinessStatus,
} from '@runglane/shared-types';
import { isSafeHttpUrl } from '@runglane/shared-types/url';
import { TabSessionState } from '../background';
import type { ExtensionByokStatus } from '../background/byok-vault.service';
import { captureTabDomSnapshot } from '../utils/dom-snapshot';
import { AutofillPanel } from './AutofillPanel';
import { OutreachProfileCard } from './OutreachProfileCard';
import { SidePanelAuthModal } from './SidePanelAuthModal';
import { SidePanelByokModal } from './SidePanelByokModal';
import { MissedJobFeedbackSection } from './MissedJobFeedbackSection';
import { JobReportCard } from './JobReportCard';
import { TailoredMaterialsCard, downloadBase64File } from './TailoredMaterialsCard';
import { getApiBaseUrl, getWebBaseUrl } from '../utils/config';
import { shareJobWithAi, type AiShareTarget } from '../utils/ai-share';

export const SidePanel: React.FC = () => {
  const modeTabsId = useId();
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasChromeTabs = typeof chrome !== 'undefined' && Boolean(chrome.tabs);
  const [activeTabId, setActiveTabId] = useState<number | null>(null);
  const activeTabIdRef = React.useRef<number | null>(null);
  useEffect(() => {
    activeTabIdRef.current = activeTabId;
  }, [activeTabId]);
  const [activeTabUrl, setActiveTabUrl] = useState<string>('');
  const [tabState, setTabState] = useState<TabSessionState | null>(() =>
    hasChromeTabs
      ? null
      : {
          tabId: 0,
          status: 'error',
          detection: null,
          saveResult: null,
          error: 'Chrome extension tab APIs are unavailable in this context.',
          updatedAt: Date.now(),
        },
  );
  const [loading, setLoading] = useState(hasChromeTabs);
  const [toast, setToast] = useState<{ message: string; variant: 'success' | 'error' } | null>(
    null,
  );

  // Authentication State
  const [user, setUser] = useState<{ id: string; email: string } | null>(null);
  const [connectedWebUrl, setConnectedWebUrl] = useState<string | null>(null);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [showByokModal, setShowByokModal] = useState(false);
  const [byokStatus, setByokStatus] = useState<ExtensionByokStatus | null>(null);
  const [readinessStatus, setReadinessStatus] = useState<ExtensionReadinessStatus | null>(null);
  const pendingRetryIngestRef = React.useRef<boolean | null>(null);
  const pendingRetryMaterialRef = React.useRef<{
    jobId: string;
    materialKey: string;
    regenerate: boolean;
  } | null>(null);
  const loadedMaterialsAttemptRef = React.useRef<string | null>(null);
  const [downloadingMaterialState, setDownloadingMaterialState] = useState<{
    jobId: string;
    key: string;
  } | null>(null);
  const [materialDownloadErrorState, setMaterialDownloadErrorState] = useState<{
    jobId: string;
    key: string;
    message: string;
  } | null>(null);

  // Mode UI
  const [activeMode, setActiveMode] = useState<'match' | 'autofill'>('match');
  const [scanningAutofill, setScanningAutofill] = useState(false);
  const [autofillError, setAutofillError] = useState<string | null>(null);
  const scanAutofillSeqRef = React.useRef(0);

  // Feedback & Missed Job State (DOM capture is opt-in)
  const [feedbackEnabled, setFeedbackEnabled] = useState(false);
  const [feedbackText, setFeedbackText] = useState('');
  const [isSubmittingFeedback, setIsSubmittingFeedback] = useState(false);
  const [includeDomForFeedback, setIncludeDomForFeedback] = useState(false);
  const [missedJobNote, setMissedJobNote] = useState('');
  const [showMissedJobNote, setShowMissedJobNote] = useState(false);
  const [isReportingMissed, setIsReportingMissed] = useState(false);
  const [includeDomForMissed, setIncludeDomForMissed] = useState(false);
  const [storedQuotaResetAt, setStoredQuotaResetAt] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)')?.matches
      ? 'dark'
      : 'light',
  );
  const hasManualThemeRef = React.useRef(false);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', theme === 'dark');
      document.documentElement.setAttribute('data-theme', theme);
    }
  }, [theme]);

  useEffect(() => {
    if (typeof chrome !== 'undefined' && chrome.storage?.local?.get) {
      chrome.storage.local.get(['sidepanelTheme'], (res) => {
        if (res?.sidepanelTheme === 'light' || res?.sidepanelTheme === 'dark') {
          hasManualThemeRef.current = true;
          setTheme(res.sidepanelTheme);
        }
      });
    }
    const mql =
      typeof window !== 'undefined' ? window.matchMedia?.('(prefers-color-scheme: dark)') : null;
    if (!mql || typeof mql.addEventListener !== 'function') return;
    const handleChange = (e: MediaQueryListEvent) => {
      if (!hasManualThemeRef.current) {
        setTheme(e.matches ? 'dark' : 'light');
      }
    };
    mql.addEventListener('change', handleChange);
    return () => mql.removeEventListener('change', handleChange);
  }, []);

  const handleToggleTheme = () => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      hasManualThemeRef.current = true;
      chrome.storage?.local?.set?.({ sidepanelTheme: next });
      return next;
    });
  };

  useEffect(() => {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(['rankingQuotaResetAt'], (result) => {
        if (result.rankingQuotaResetAt) {
          const resetTime = new Date(result.rankingQuotaResetAt).getTime();
          if (Date.now() < resetTime) {
            setStoredQuotaResetAt(result.rankingQuotaResetAt);
          } else {
            chrome.storage.local.remove(['rankingQuotaResetAt']);
            setStoredQuotaResetAt(null);
          }
        }
      });
    }
  }, [tabState]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const syncVisibility = () => {
      document.documentElement.dataset.panelHidden = document.hidden ? 'true' : 'false';
    };
    syncVisibility();
    document.addEventListener('visibilitychange', syncVisibility);
    return () => {
      document.removeEventListener('visibilitychange', syncVisibility);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = useCallback((message: string, variant: 'success' | 'error' = 'success') => {
    setToast({ message, variant });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 2500);
  }, []);

  // Sync tab state from background service worker or storage
  const syncTabState = useCallback(async (tabId: number) => {
    if (typeof chrome === 'undefined' || !chrome.runtime) return;

    try {
      chrome.runtime.sendMessage({ type: 'GET_TAB_STATE', tabId }, (res) => {
        if (res && res.success && res.data) {
          setTabState(res.data);
        }
      });
    } catch {
      // In non-extension or dev environment
    }
  }, []);

  const scanAutofill = useCallback(
    (
      targetTabId?: number,
      options: { manualOverride?: boolean; refreshProfile?: boolean } = {},
    ) => {
      const resolvedTabId = targetTabId ?? activeTabIdRef.current;
      if (!resolvedTabId || typeof chrome === 'undefined' || !chrome.runtime) return;

      const seq = ++scanAutofillSeqRef.current;
      setScanningAutofill(true);
      setAutofillError(null);

      const dispatchScan = (attempt: number) => {
        chrome.runtime.sendMessage(
          {
            type: 'SCAN_TAB_AUTOFILL',
            tabId: resolvedTabId,
            manualOverride: options.manualOverride,
            refreshProfile: options.refreshProfile,
          },
          (res) => {
            if (seq !== scanAutofillSeqRef.current) return;
            const runtimeError = chrome.runtime.lastError?.message;
            if (
              runtimeError &&
              attempt === 0 &&
              /message channel closed|receiving end does not exist|could not establish connection/i.test(
                runtimeError,
              )
            ) {
              setTimeout(() => {
                if (seq === scanAutofillSeqRef.current) {
                  dispatchScan(1);
                }
              }, 150);
              return;
            }

            setScanningAutofill(false);
            if (!runtimeError && res?.success && res.data) {
              if (
                (res.data.gate?.isJobApplicationForm ||
                  (res.data.pendingSaveAnswers?.answers?.length ?? 0) > 0) &&
                !options.refreshProfile
              ) {
                setActiveMode('autofill');
              }
              syncTabState(resolvedTabId);
            } else {
              const displayError =
                runtimeError && /message channel closed/i.test(runtimeError)
                  ? 'Extension background worker restarted during scan. Please try scanning again.'
                  : runtimeError || res?.error || 'Failed to scan application form';
              setAutofillError(displayError);
            }
          },
        );
      };

      dispatchScan(0);
    },
    [syncTabState],
  );

  const scanPage = useCallback(
    (tabId: number, tabUrl?: string) => {
      setLoading(true);
      setActiveMode('match');

      if (typeof chrome === 'undefined' || !chrome.tabs) {
        setTabState({
          tabId,
          url: tabUrl,
          status: 'error',
          detection: null,
          saveResult: null,
          error: 'Chrome extension tab APIs are unavailable in this context.',
          updatedAt: Date.now(),
        });
        setLoading(false);
        return;
      }

      if (
        tabUrl?.startsWith('chrome://') ||
        tabUrl?.startsWith('chrome-extension://') ||
        tabUrl?.startsWith('edge://')
      ) {
        setTabState({
          tabId,
          url: tabUrl,
          status: 'error',
          detection: null,
          saveResult: null,
          error: 'runglane companion cannot run on browser system pages.',
          updatedAt: Date.now(),
        });
        setLoading(false);
        return;
      }

      const processDetection = (
        detection: ExtensionJobDetectionResult,
        profileDetection?: ExtensionProfileDetectionResult,
      ) => {
        chrome.runtime.sendMessage(
          {
            type: 'SET_TAB_DETECTION',
            tabId,
            url: tabUrl,
            detection,
            profileDetection,
          },
          () => {
            // Proactively check if job is already evaluated in the database
            if (detection.isJobPage && detection.job) {
              chrome.runtime.sendMessage(
                {
                  type: 'CHECK_JOB_STATUS',
                  tabId,
                  job: detection.job,
                },
                (res) => {
                  const error = chrome.runtime.lastError?.message || res?.error;
                  if (error) showToast(error, 'error');
                  syncTabState(tabId);
                },
              );
            }
            syncTabState(tabId);
            scanAutofill(tabId);
          },
        );
        setLoading(false);
      };

      chrome.tabs.sendMessage(tabId, { type: 'CHECK_PAGE' }, (response) => {
        if (chrome.runtime.lastError) {
          // Attempt automatic injection via chrome.scripting if tab is alive
          if (chrome.scripting?.executeScript) {
            chrome.scripting
              .executeScript({
                target: { tabId },
                files: ['content.js'],
              })
              .then(() => {
                // Retry once after dynamic script injection
                chrome.tabs.sendMessage(tabId, { type: 'CHECK_PAGE' }, (retryRes) => {
                  if (chrome.runtime.lastError || !retryRes?.data) {
                    setTabState({
                      tabId,
                      url: tabUrl,
                      status: 'error',
                      detection: null,
                      saveResult: null,
                      error: 'Please refresh the active webpage to enable job inspection.',
                      updatedAt: Date.now(),
                    });
                    setLoading(false);
                  } else {
                    processDetection(retryRes.data, retryRes.profileDetection);
                  }
                });
              })
              .catch(() => {
                setTabState({
                  tabId,
                  url: tabUrl,
                  status: 'error',
                  detection: null,
                  saveResult: null,
                  error: 'Please refresh the active webpage to enable job inspection.',
                  updatedAt: Date.now(),
                });
                setLoading(false);
              });
            return;
          }

          setTabState({
            tabId,
            url: tabUrl,
            status: 'error',
            detection: null,
            saveResult: null,
            error: 'Please refresh the active webpage to enable job inspection.',
            updatedAt: Date.now(),
          });
          setLoading(false);
          return;
        }

        if (response && response.success && response.data) {
          processDetection(response.data, response.profileDetection);
        } else {
          setTabState({
            tabId,
            url: tabUrl,
            status: 'error',
            detection: null,
            saveResult: null,
            error: response?.error || 'Failed to inspect page.',
            updatedAt: Date.now(),
          });
          setLoading(false);
        }
      });
    },
    [syncTabState, scanAutofill, showToast],
  );

  const checkFeedbackConfig = useCallback(() => {
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      chrome.runtime.sendMessage({ type: 'GET_FEEDBACK_CONFIG' }, (res) => {
        const error = chrome.runtime.lastError?.message || res?.error;
        if (error) {
          showToast(error, 'error');
          return;
        }
        if (typeof res?.data?.enabled !== 'boolean') {
          showToast('Invalid feedback configuration response', 'error');
          return;
        }
        setFeedbackEnabled(res.data.enabled);
      });
    }
  }, [showToast]);

  const refreshReadinessAndByok = useCallback(() => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return;
    chrome.runtime.sendMessage({ type: 'BYOK_GET_STATUS' }, (res) => {
      void chrome.runtime?.lastError;
      if (res?.success && res.data && typeof res.data.unlocked === 'boolean') {
        setByokStatus(res.data);
      }
    });
    chrome.runtime.sendMessage({ type: 'GET_READINESS_STATUS' }, (res) => {
      void chrome.runtime?.lastError;
      if (res?.success && res.data && typeof res.data.authenticated === 'boolean') {
        setReadinessStatus(res.data);
      }
    });
  }, []);

  const handleByokStatusChange = useCallback((next: ExtensionByokStatus) => {
    setByokStatus(next);
  }, []);

  // Load active tab and session on mount
  useEffect(() => {
    checkFeedbackConfig();
    refreshReadinessAndByok();

    // 1. Load authenticated session from persistent local storage
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(
        ['accessToken', 'refreshToken', 'userEmail', 'userId', 'connectedWebUrl'],
        (res) => {
          if ((res.accessToken || res.refreshToken) && res.userEmail && res.userId) {
            setUser({ id: res.userId, email: res.userEmail });
          } else {
            setUser(null);
          }
          setConnectedWebUrl(
            typeof res.connectedWebUrl === 'string' && isSafeHttpUrl(res.connectedWebUrl)
              ? res.connectedWebUrl
              : null,
          );
        },
      );
    }

    // 2. Query the current active tab
    if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.query) {
      const handleActiveTab = (tab?: chrome.tabs.Tab) => {
        if (tab && tab.id) {
          setActiveTabId(tab.id);
          setActiveTabUrl(tab.url || '');
          scanPage(tab.id, tab.url);
        }
      };

      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs && tabs[0]) {
          handleActiveTab(tabs[0]);
        } else {
          // Fallback if currentWindow returns empty when sidepanel has focus
          chrome.tabs.query({ active: true, lastFocusedWindow: true }, (fallbackTabs) => {
            if (fallbackTabs && fallbackTabs[0]) {
              handleActiveTab(fallbackTabs[0]);
            }
          });
        }
      });

      // 3. Listen to tab activation changes (when user switches tabs)
      const tabActivatedListener = (activeInfo: chrome.tabs.TabActiveInfo) => {
        setActiveTabId(activeInfo.tabId);
        chrome.tabs.get(activeInfo.tabId, (tab) => {
          if (chrome.runtime?.lastError || !tab) return;
          setActiveTabUrl(tab.url || '');
          scanPage(activeInfo.tabId, tab.url);
        });
      };
      chrome.tabs.onActivated.addListener(tabActivatedListener);

      // 4. Listen to tab updates (page reloads and in-page SPA pushState navigation)
      let updateTimeout: any = null;
      const tabUpdatedListener = (
        tabId: number,
        changeInfo: chrome.tabs.TabChangeInfo,
        tab: chrome.tabs.Tab,
      ) => {
        if (
          (tab.active || tabId === activeTabIdRef.current) &&
          (changeInfo.status === 'complete' || Boolean(changeInfo.url))
        ) {
          setActiveTabId(tabId);
          const newUrl = changeInfo.url || tab.url || '';
          setActiveTabUrl(newUrl);
          if (updateTimeout) clearTimeout(updateTimeout);
          // 250ms debounce ensures SPA DOM (React/Ember) has finished rendering the selected job
          updateTimeout = setTimeout(() => {
            scanPage(tabId, newUrl);
          }, 250);
        }
      };
      chrome.tabs.onUpdated.addListener(tabUpdatedListener);

      // 5. Listen to storage changes to reactively update session & auth state
      const storageListener = (
        changes: { [key: string]: chrome.storage.StorageChange },
        areaName: string,
      ) => {
        if (areaName === 'local') {
          if (
            'accessToken' in changes ||
            'refreshToken' in changes ||
            'userId' in changes ||
            'userEmail' in changes ||
            'connectedWebUrl' in changes
          ) {
            chrome.storage.local.get(
              ['accessToken', 'refreshToken', 'userEmail', 'userId', 'connectedWebUrl'],
              (res) => {
                if ((res.accessToken || res.refreshToken) && res.userEmail && res.userId) {
                  setUser({ id: res.userId, email: res.userEmail });
                  if (changes.connectedWebUrl?.newValue) {
                    setShowAuthModal(false);
                    setLoginError(null);
                    setLoginPassword('');
                    refreshReadinessAndByok();
                  }
                } else {
                  setUser(null);
                }
                setConnectedWebUrl(
                  typeof res.connectedWebUrl === 'string' && isSafeHttpUrl(res.connectedWebUrl)
                    ? res.connectedWebUrl
                    : null,
                );
              },
            );
          }
        }
        if (areaName === 'session' || areaName === 'local') {
          const currentId = activeTabIdRef.current;
          if (currentId) {
            const tabKey = `tab_state_${currentId}`;
            if (changes[tabKey]?.newValue) {
              setTabState(changes[tabKey].newValue);
              return;
            }
          }

          chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            const currentTab = tabs[0];
            if (currentTab && currentTab.id) {
              const tabKey = `tab_state_${currentTab.id}`;
              if (changes[tabKey]?.newValue) {
                setTabState(changes[tabKey].newValue);
              }
            } else {
              chrome.tabs.query({ active: true, lastFocusedWindow: true }, (fallbackTabs) => {
                const fallbackTab = fallbackTabs[0];
                if (fallbackTab && fallbackTab.id) {
                  const tabKey = `tab_state_${fallbackTab.id}`;
                  if (changes[tabKey]?.newValue) {
                    setTabState(changes[tabKey].newValue);
                  }
                }
              });
            }
          });
        }
      };
      chrome.storage.onChanged.addListener(storageListener);

      return () => {
        if (updateTimeout) clearTimeout(updateTimeout);
        chrome.tabs.onActivated.removeListener(tabActivatedListener);
        chrome.tabs.onUpdated.removeListener(tabUpdatedListener);
        chrome.storage.onChanged.removeListener(storageListener);
      };
    }
  }, [scanPage, checkFeedbackConfig, refreshReadinessAndByok]);

  const handleLogin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!loginEmail || !loginPassword) {
      setLoginError('Please enter both email and password.');
      return;
    }

    setIsLoggingIn(true);
    setLoginError(null);

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const fetchTimer = controller ? setTimeout(() => controller.abort(), 15000) : null;
    try {
      const res = await fetch(`${getApiBaseUrl()}/auth/login`, {
        method: 'POST',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: loginEmail.trim(), password: loginPassword }),
        signal: controller?.signal,
      });

      const data = await res.json();
      if (!res.ok) {
        const errorMsg = data?.message || data?.error || `Login failed (HTTP ${res.status})`;
        setLoginError(typeof errorMsg === 'string' ? errorMsg : JSON.stringify(errorMsg));
        setIsLoggingIn(false);
        return;
      }

      const payload = data.data || data;
      if (!payload.accessToken || !payload.user) {
        setLoginError('Unexpected server response format.');
        setIsLoggingIn(false);
        return;
      }

      await restrictLocalStorage();
      const prevStorage = await new Promise<{ userId?: string }>((resolve) => {
        chrome.storage.local.get(['userId'], (r) => resolve((r as { userId?: string }) || {}));
      });
      const newUser = { id: payload.user.id, email: payload.user.email };
      const isAccountSwitch = Boolean(prevStorage.userId && prevStorage.userId !== newUser.id);
      setStoredQuotaResetAt(null);

      if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        await new Promise<void>((resolve) => {
          chrome.runtime.sendMessage(
            { type: 'RESET_ACCOUNT_SESSION', clearAllTabs: isAccountSwitch },
            () => {
              void chrome.runtime?.lastError;
              resolve();
            },
          );
        });
      }

      await chrome.storage.local.set({
        accessToken: payload.accessToken,
        refreshToken: payload.refreshToken,
        userId: newUser.id,
        userEmail: newUser.email,
      });
      setUser(newUser);
      setShowAuthModal(false);
      setLoginPassword('');
      showToast(`Signed in as ${newUser.email}`);
      refreshReadinessAndByok();

      // Automatically proceed to rank job or resolve outreach profile if detected, and refresh autofill profile
      if (activeTabId) {
        scanAutofill(activeTabId, { refreshProfile: true });
        if (tabState?.detection?.job) {
          triggerIngest(false, true);
        } else if (tabState?.profileDetection?.profile) {
          chrome.runtime.sendMessage(
            {
              type: 'RESOLVE_OUTREACH_PROFILE',
              tabId: activeTabId,
              profile: tabState.profileDetection.profile,
            },
            () => syncTabState(activeTabId),
          );
        }
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setLoginError('Login request timed out. Please try again.');
      } else {
        const normalized = normalizeNetworkFetchError(err);
        setLoginError(
          (normalized instanceof Error ? normalized.message : '') ||
            'Unable to connect to runglane auth service.',
        );
      }
    } finally {
      if (fetchTimer) clearTimeout(fetchTimer);
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    setUser(null);
    setConnectedWebUrl(null);
    setByokStatus((prev) => (prev ? { ...prev, unlocked: false } : null));
    setReadinessStatus(null);
    pendingRetryIngestRef.current = null;
    pendingRetryMaterialRef.current = null;
    loadedMaterialsAttemptRef.current = null;
    setDownloadingMaterialState(null);
    setMaterialDownloadErrorState(null);
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      await new Promise<void>((resolve) => {
        chrome.runtime.sendMessage({ type: 'LOGOUT' }, () => resolve());
      });
    } else if (typeof chrome !== 'undefined' && chrome.storage?.local?.remove) {
      chrome.storage.local.remove([
        'accessToken',
        'refreshToken',
        'userId',
        'userEmail',
        'connectedWebUrl',
      ]);
    }
    showToast('Signed out.');
  };

  const triggerIngest = (forceRerank: boolean, authenticatedOverride = false) => {
    if (!user && !authenticatedOverride) {
      setShowAuthModal(true);
      return;
    }

    if (!activeTabId || !tabState?.detection?.job) return;

    setTabState((prev) => (prev ? { ...prev, status: 'ranking', error: null } : null));

    chrome.runtime.sendMessage(
      {
        type: 'START_INGEST_AND_RANK',
        tabId: activeTabId,
        job: tabState.detection.job,
        forceRerank,
      },
      (response) => {
        if (response && response.success && !response.data?.rankingError) {
          showToast(forceRerank ? 'Job re-ranked successfully!' : 'Job evaluated successfully!');
          syncTabState(activeTabId);
        } else {
          if (response?.errorCode === BYOK_ERROR_CODE.KEY_REQUIRED) {
            pendingRetryIngestRef.current = forceRerank;
            setShowByokModal(true);
            syncTabState(activeTabId);
            return;
          }
          if (typeof chrome !== 'undefined' && chrome.storage?.local?.get) {
            chrome.storage.local.get(
              ['accessToken', 'refreshToken', 'userEmail', 'userId'],
              (res) => {
                if ((res.accessToken || res.refreshToken) && res.userEmail && res.userId) {
                  setUser({ id: res.userId, email: res.userEmail });
                } else {
                  setUser(null);
                  setShowAuthModal(true);
                }
              },
            );
          }
          syncTabState(activeTabId);
        }
      },
    );
  };

  const handleCopyMarkdown = () => {
    if (!tabState?.detection?.job) return;
    const j = tabState.detection.job;
    const md = `# ${j.title} at ${j.company}
- **Source**: ${j.canonicalUrl}
- **Apply URL**: ${j.applyUrl || j.canonicalUrl}
- **Location**: ${j.location || 'Not specified'}
- **Work Mode**: ${j.workMode || 'Not specified'}
- **Compensation**: ${j.rawSalary || 'Not specified'}

## Job Description
${j.description || 'No description extracted.'}
`;
    navigator.clipboard.writeText(md).then(() => {
      showToast('Copied Markdown for AI Agent to clipboard!');
    });
  };

  const handleShareWithAi = async (target: AiShareTarget) => {
    if (!tabState?.detection?.job) return;
    const label = target === 'claude' ? 'Claude' : 'ChatGPT';
    const { copiedFullContext } = await shareJobWithAi(target, tabState.detection.job, ranking);
    showToast(
      copiedFullContext ? `Opened in ${label} — full context copied!` : `Opened in ${label}!`,
    );
  };

  const handleReportMissedJob = async () => {
    if (!activeTabUrl) return;
    setIsReportingMissed(true);

    let domSnapshot: any = undefined;
    if (includeDomForMissed) {
      domSnapshot = await captureTabDomSnapshot(activeTabId || undefined);
    }

    chrome.runtime.sendMessage(
      {
        type: 'REPORT_MISSED_JOB',
        payload: {
          url: activeTabUrl,
          message: missedJobNote.trim() || undefined,
          domSnapshot,
          metadata: {
            reasons: tabState?.detection?.reasons || [],
            confidence: tabState?.detection?.confidence || 0,
          },
        },
      },
      (res) => {
        setIsReportingMissed(false);
        if (res?.success) {
          showToast('Reported to engineering team! Thank you.');
          setMissedJobNote('');
          setShowMissedJobNote(false);
        } else {
          showToast(res?.error || 'Failed to submit report', 'error');
        }
      },
    );
  };

  const handleSubmitFeedback = async () => {
    const targetJob = job || saveResult?.job;
    if (!feedbackText.trim() || !saveResult?.job?.id || !targetJob) return;
    setIsSubmittingFeedback(true);

    let domSnapshot: any = undefined;
    if (includeDomForFeedback) {
      domSnapshot = await captureTabDomSnapshot(activeTabId || undefined);
    }

    const pageMarkdown = `# ${targetJob.title} at ${targetJob.company}
- **URL**: ${targetJob.canonicalUrl}
- **Location**: ${('location' in targetJob ? targetJob.location : '') || 'Not specified'}
- **Work Mode**: ${('workMode' in targetJob ? targetJob.workMode : '') || 'Not specified'}
- **Salary / Compensation**: ${('rawSalary' in targetJob ? targetJob.rawSalary : '') || 'Not specified'}

## Job Description
${('description' in targetJob ? targetJob.description : '') || 'No description extracted.'}
`;

    chrome.runtime.sendMessage(
      {
        type: 'SUBMIT_JOB_FEEDBACK',
        payload: {
          jobId: saveResult.job.id,
          feedback: feedbackText.trim(),
          pageMarkdown,
          domSnapshot,
        },
      },
      (res) => {
        setIsSubmittingFeedback(false);
        if (res?.success) {
          showToast('Feedback submitted to dev team!');
          setFeedbackText('');
        } else {
          showToast(res?.error || 'Failed to submit feedback', 'error');
        }
      },
    );
  };

  const detection = tabState?.detection;
  const profileDetection = tabState?.profileDetection;
  const isJob = detection?.isJobPage;
  const isProfile = Boolean(profileDetection?.isProfilePage && profileDetection?.profile);
  const job = detection?.job;
  const rawSaveResult = tabState?.saveResult;

  const isMatchingJob = Boolean(
    job &&
    rawSaveResult?.job &&
    ((job.canonicalUrl &&
      rawSaveResult.job.canonicalUrl &&
      job.canonicalUrl === rawSaveResult.job.canonicalUrl) ||
      (job.title &&
        rawSaveResult.job.title &&
        job.title.trim().toLowerCase() === rawSaveResult.job.title.trim().toLowerCase() &&
        job.company &&
        rawSaveResult.job.company &&
        job.company.trim().toLowerCase() === rawSaveResult.job.company.trim().toLowerCase())),
  );

  const saveResult = isMatchingJob ? rawSaveResult : null;
  const persistedJobId = saveResult?.job?.id ?? null;
  const ranking = saveResult?.ranking;
  const isRanking = tabState?.status === 'ranking';
  const errorMessage = tabState?.error;
  const isFromDb = isMatchingJob ? tabState?.isFromDb : false;
  const downloadingMaterialKey =
    downloadingMaterialState && downloadingMaterialState.jobId === persistedJobId
      ? downloadingMaterialState.key
      : null;
  const materialDownloadError =
    materialDownloadErrorState && materialDownloadErrorState.jobId === persistedJobId
      ? { key: materialDownloadErrorState.key, message: materialDownloadErrorState.message }
      : null;

  const loadTailoredMaterials = useCallback(
    (targetTabId: number, jobId: string) => {
      if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return;
      chrome.runtime.sendMessage(
        { type: 'LOAD_TAILORED_MATERIALS', tabId: targetTabId, jobId },
        () => {
          void chrome.runtime?.lastError;
          syncTabState(targetTabId);
        },
      );
    },
    [syncTabState],
  );

  useEffect(() => {
    if (!user || !activeTabId || !persistedJobId) return;
    const attemptKey = `${activeTabId}:${persistedJobId}`;
    const alreadyLoaded =
      tabState?.tailoredMaterials?.jobId === persistedJobId &&
      Boolean(tabState.tailoredMaterials.cacheLoaded);
    if (alreadyLoaded || loadedMaterialsAttemptRef.current === attemptKey) return;
    loadedMaterialsAttemptRef.current = attemptKey;
    loadTailoredMaterials(activeTabId, persistedJobId);
  }, [
    user,
    activeTabId,
    persistedJobId,
    tabState?.tailoredMaterials?.jobId,
    tabState?.tailoredMaterials?.cacheLoaded,
    loadTailoredMaterials,
  ]);

  const handleGenerateMaterial = useCallback(
    (materialKey: string, regenerate: boolean, authenticatedOverride = false) => {
      if (!user && !authenticatedOverride) {
        setShowAuthModal(true);
        return;
      }
      if (!activeTabId || !persistedJobId) return;

      setMaterialDownloadErrorState((curr) =>
        curr && curr.jobId === persistedJobId && curr.key === materialKey ? null : curr,
      );
      chrome.runtime.sendMessage(
        {
          type: 'GENERATE_TAILORED_MATERIAL',
          tabId: activeTabId,
          jobId: persistedJobId,
          materialKey,
          regenerate,
        },
        (res) => {
          const runtimeErr = chrome.runtime?.lastError?.message;
          if (res?.success) {
            showToast('Draft ready.');
            syncTabState(activeTabId);
            return;
          }
          if (res?.errorCode === BYOK_ERROR_CODE.KEY_REQUIRED) {
            pendingRetryMaterialRef.current = { jobId: persistedJobId, materialKey, regenerate };
            setShowByokModal(true);
            syncTabState(activeTabId);
            return;
          }
          if (runtimeErr) {
            showToast(runtimeErr, 'error');
          }
          syncTabState(activeTabId);
        },
      );
    },
    [user, activeTabId, persistedJobId, showToast, syncTabState],
  );

  const handleDownloadMaterialPdf = useCallback(
    (materialKey: string) => {
      if (!user) {
        setShowAuthModal(true);
        return;
      }
      if (!persistedJobId || typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return;
      const targetJobId = persistedJobId;
      setDownloadingMaterialState({ jobId: targetJobId, key: materialKey });
      setMaterialDownloadErrorState(null);
      chrome.runtime.sendMessage(
        {
          type: 'DOWNLOAD_TAILORED_PDF',
          jobId: targetJobId,
          materialKey,
        },
        (res) => {
          const runtimeErr = chrome.runtime?.lastError?.message;
          setDownloadingMaterialState((curr) =>
            curr && curr.jobId === targetJobId && curr.key === materialKey ? null : curr,
          );
          if (!runtimeErr && res?.success && res.data?.base64) {
            try {
              downloadBase64File(
                res.data.base64,
                res.data.mimeType || 'application/pdf',
                res.data.fileName || 'document.pdf',
              );
              showToast('PDF downloaded.');
            } catch (err) {
              setMaterialDownloadErrorState({
                jobId: targetJobId,
                key: materialKey,
                message: err instanceof Error ? err.message : 'Failed to prepare PDF download.',
              });
            }
            return;
          }
          setMaterialDownloadErrorState({
            jobId: targetJobId,
            key: materialKey,
            message: runtimeErr || res?.error || 'Failed to download PDF.',
          });
        },
      );
    },
    [user, persistedJobId, showToast],
  );

  const handleRetryLoadMaterialsCache = useCallback(() => {
    if (!activeTabId || !persistedJobId) return;
    loadedMaterialsAttemptRef.current = `${activeTabId}:${persistedJobId}`;
    loadTailoredMaterials(activeTabId, persistedJobId);
  }, [activeTabId, persistedJobId, loadTailoredMaterials]);

  const quotaResetAt = tabState?.quotaResetAt || storedQuotaResetAt;

  useEffect(() => {
    if (!quotaResetAt) return;
    const timer = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(timer);
  }, [quotaResetAt]);

  const isQuotaExceeded = Boolean(
    (quotaResetAt && new Date(quotaResetAt).getTime() > nowMs) ||
    tabState?.quotaExceeded ||
    (errorMessage &&
      /quota exceeded|RESOURCE_EXHAUSTED|exceeded your current quota/i.test(errorMessage)),
  );

  const getQuotaRemainingText = (resetAtStr?: string | null): string => {
    if (!resetAtStr) return '';
    const diffMs = new Date(resetAtStr).getTime() - nowMs;
    if (diffMs <= 0) return '';
    const hours = Math.floor(diffMs / (3600 * 1000));
    const minutes = Math.floor((diffMs % (3600 * 1000)) / (60 * 1000));
    if (hours > 0) return ` (in ~${hours}h ${minutes}m)`;
    if (minutes > 0) return ` (in ~${minutes}m)`;
    return '';
  };

  const apiHostLabel = (() => {
    try {
      return new URL(getApiBaseUrl()).host;
    } catch {
      return getApiBaseUrl();
    }
  })();
  const webBaseUrl = connectedWebUrl || getWebBaseUrl();
  const safeWebBaseUrl = isSafeHttpUrl(webBaseUrl) ? webBaseUrl : null;

  const handleModeTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const modes: ReadonlyArray<'match' | 'autofill'> = ['match', 'autofill'];
    let nextIdx: number | null = null;
    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % modes.length;
    else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + modes.length) % modes.length;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = modes.length - 1;
    if (nextIdx === null) return;
    event.preventDefault();
    const nextMode = modes[nextIdx];
    setActiveMode(nextMode);
    if (nextMode === 'autofill' && activeTabId) {
      scanAutofill(activeTabId);
    }
    const targetBtn =
      event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[
        nextIdx
      ];
    targetBtn?.focus();
  };

  const matchTabId = `${modeTabsId}-tab-match`;
  const autofillTabId = `${modeTabsId}-tab-autofill`;
  const matchPanelId = `${modeTabsId}-panel-match`;
  const autofillPanelId = `${modeTabsId}-panel-autofill`;

  return (
    <div className="sidepanel-container">
      {/* Header */}
      <header className="sidepanel-header">
        <div className="brand-wrapper">
          <div className="brand-icon" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 32 32" fill="none">
              <rect
                x="4"
                y="21.5"
                width="15"
                height="5"
                rx="2.5"
                fill="var(--accent-primary)"
                opacity="0.65"
              />
              <rect x="8.5" y="13.5" width="15" height="5" rx="2.5" fill="var(--accent-primary)" />
              <rect x="13" y="5.5" width="15" height="5" rx="2.5" fill="var(--accent-secondary)" />
            </svg>
          </div>
          <span className="brand-title">runglane</span>
        </div>
        <div className="header-actions">
          {user ? (
            <>
              <div className="user-badge" title={`Signed in as ${user.email}`}>
                <User size={11} />
                <span className="user-email-truncate">{user.email}</span>
              </div>
              <button
                className="icon-btn"
                type="button"
                title={
                  byokStatus?.unlocked
                    ? 'Browser AI Key Unlocked'
                    : 'Configure / Unlock Browser AI Key'
                }
                aria-label="Browser AI Key"
                onClick={() => setShowByokModal((v) => !v)}
              >
                <KeyRound
                  size={14}
                  className={byokStatus?.unlocked ? 'sp-icon-key-unlocked' : undefined}
                />
              </button>
              <button
                className="icon-btn"
                type="button"
                title="Sign Out"
                aria-label="Sign Out"
                onClick={handleLogout}
              >
                <LogOut size={15} />
              </button>
            </>
          ) : (
            <button
              className="btn-secondary btn-compact"
              type="button"
              title="Sign In"
              onClick={() => setShowAuthModal(true)}
            >
              <LogIn size={12} />
              <span>Sign In</span>
            </button>
          )}
          <button
            className="icon-btn"
            type="button"
            title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            onClick={handleToggleTheme}
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
          <button
            className="icon-btn"
            type="button"
            title="Scan Page Again"
            aria-label="Scan page again"
            onClick={() => activeTabId && scanPage(activeTabId, activeTabUrl)}
            disabled={loading || isRanking}
          >
            <RefreshCw size={15} className={loading || isRanking ? 'spinning' : ''} />
          </button>
        </div>
      </header>

      <main className="sidepanel-main">
        {/* Toast Notification */}
        {toast && (
          <div
            role={toast.variant === 'error' ? 'alert' : 'status'}
            aria-live={toast.variant === 'error' ? 'assertive' : 'polite'}
            className={`toast-banner${toast.variant === 'error' ? ' toast-error' : ''}`}
          >
            {toast.variant === 'error' ? <AlertTriangle size={15} /> : <CheckCircle size={15} />}
            <span>{toast.message}</span>
          </div>
        )}

        {/* Tab Context Bar */}
        {activeTabUrl && (
          <div className="tab-info-bar">
            <span>Active Tab</span>
            <span className="tab-url-truncate" title={activeTabUrl}>
              {activeTabUrl.replace(/^https?:\/\//, '')}
            </span>
          </div>
        )}

        {/* Auth or BYOK Form */}
        {showAuthModal ? (
          <SidePanelAuthModal
            apiHostLabel={apiHostLabel}
            loginError={loginError}
            loginEmail={loginEmail}
            setLoginEmail={setLoginEmail}
            loginPassword={loginPassword}
            setLoginPassword={setLoginPassword}
            isLoggingIn={isLoggingIn}
            safeWebBaseUrl={safeWebBaseUrl}
            onSubmit={handleLogin}
            onCancel={() => setShowAuthModal(false)}
          />
        ) : showByokModal ? (
          <SidePanelByokModal
            onStatusChange={handleByokStatusChange}
            onUnlocked={() => {
              setShowByokModal(false);
              showToast('Browser AI key unlocked.');
              refreshReadinessAndByok();
              const retryForce = pendingRetryIngestRef.current;
              pendingRetryIngestRef.current = null;
              const retryMaterial = pendingRetryMaterialRef.current;
              pendingRetryMaterialRef.current = null;
              if (retryForce !== null) {
                triggerIngest(retryForce);
              } else if (retryMaterial && retryMaterial.jobId === persistedJobId) {
                handleGenerateMaterial(retryMaterial.materialKey, retryMaterial.regenerate, true);
              }
            }}
            onCancel={() => {
              pendingRetryIngestRef.current = null;
              pendingRetryMaterialRef.current = null;
              setShowByokModal(false);
            }}
          />
        ) : (
          /* Main Companion Body */
          <>
            {(!isProfile || isJob) && (
              <div
                className="mode-tabs-bar"
                role="tablist"
                aria-label="Companion mode"
                style={
                  { '--active-index': activeMode === 'autofill' ? 1 : 0 } as React.CSSProperties
                }
              >
                <span className="mode-tabs-thumb" aria-hidden="true" />
                <button
                  id={matchTabId}
                  type="button"
                  role="tab"
                  aria-selected={activeMode === 'match'}
                  aria-controls={matchPanelId}
                  tabIndex={activeMode === 'match' ? 0 : -1}
                  className={`mode-tab-btn ${activeMode === 'match' ? 'active' : ''}`}
                  onClick={() => setActiveMode('match')}
                  onKeyDown={(e) => handleModeTabKeyDown(e, 0)}
                >
                  Job Match
                </button>
                <button
                  id={autofillTabId}
                  type="button"
                  role="tab"
                  aria-selected={activeMode === 'autofill'}
                  aria-controls={autofillPanelId}
                  tabIndex={activeMode === 'autofill' ? 0 : -1}
                  className={`mode-tab-btn ${activeMode === 'autofill' ? 'active' : ''}`}
                  onClick={() => {
                    setActiveMode('autofill');
                    if (activeTabId) scanAutofill(activeTabId);
                  }}
                  onKeyDown={(e) => handleModeTabKeyDown(e, 1)}
                >
                  Autofill
                  {tabState?.autofill?.gate?.isJobApplicationForm ||
                  (tabState?.autofill?.pendingSaveAnswers?.answers?.length ?? 0) > 0
                    ? ' •'
                    : ''}
                </button>
              </div>
            )}

            {activeMode === 'autofill' && (!isProfile || isJob) ? (
              <div
                id={autofillPanelId}
                role="tabpanel"
                aria-labelledby={autofillTabId}
                className="sidepanel-main"
              >
                <AutofillPanel
                  tabId={activeTabId}
                  user={user}
                  autofillState={tabState?.autofill}
                  scanning={scanningAutofill}
                  error={autofillError}
                  webBaseUrl={webBaseUrl}
                  onScanAutofill={(opts) => scanAutofill(activeTabId ?? undefined, opts)}
                  onRefreshTabState={() => {
                    if (activeTabId) syncTabState(activeTabId);
                  }}
                  onRequireSignIn={() => setShowAuthModal(true)}
                  onRequireByokUnlock={() => setShowByokModal(true)}
                  onToast={showToast}
                />
              </div>
            ) : (
              <div
                id={!isProfile || isJob ? matchPanelId : undefined}
                role={!isProfile || isJob ? 'tabpanel' : undefined}
                aria-labelledby={!isProfile || isJob ? matchTabId : undefined}
                className="sidepanel-main"
              >
                {errorMessage && !isQuotaExceeded && (
                  <div role="alert" className="error-message">
                    <AlertTriangle size={14} className="sp-inline-icon" />
                    {errorMessage}
                  </div>
                )}

                {isJob && job ? (
                  <>
                    {/* Job Card */}
                    <div className="card">
                      <div className="sp-row-between">
                        <div className="status-badge status-detected">
                          <CheckCircle size={12} />
                          <span>Job Posting Detected ({detection.confidence}%)</span>
                        </div>
                        {isFromDb && (
                          <div
                            className="status-badge status-db"
                            title="Previously saved and scored in your workspace"
                          >
                            <Database size={11} />
                            <span>Already Analyzed</span>
                          </div>
                        )}
                      </div>

                      <div className="job-title">{job.title}</div>

                      <div className="job-meta-row">
                        <div className="job-meta-item">
                          <Building size={13} />
                          <span className="sp-text-strong">{job.company}</span>
                        </div>
                        {job.location && (
                          <div className="job-meta-item">
                            <MapPin size={13} />
                            <span>{job.location}</span>
                          </div>
                        )}
                        {job.rawSalary && (
                          <div className="job-meta-item">
                            <DollarSign size={13} />
                            <span>{job.rawSalary}</span>
                          </div>
                        )}
                        {job.workMode && (
                          <div className="job-meta-item">
                            <Briefcase size={13} />
                            <span className="sp-text-capitalize">{job.workMode}</span>
                          </div>
                        )}
                      </div>

                      <div className="btn-group-row">
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={handleCopyMarkdown}
                        >
                          <Copy size={13} /> Copy Markdown
                        </button>
                        {saveResult?.job?.id &&
                        safeWebBaseUrl &&
                        isSafeHttpUrl(
                          `${safeWebBaseUrl}/jobs/${encodeURIComponent(saveResult.job.id)}`,
                        ) ? (
                          <a
                            href={`${safeWebBaseUrl}/jobs/${encodeURIComponent(saveResult.job.id)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="btn-secondary sp-link-btn"
                          >
                            <ExternalLink size={13} /> Open in Web
                          </a>
                        ) : (
                          job.applyUrl &&
                          isSafeHttpUrl(job.applyUrl) && (
                            <a
                              href={job.applyUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="btn-secondary sp-link-btn"
                            >
                              <ExternalLink size={13} /> Apply Link
                            </a>
                          )
                        )}
                      </div>

                      <div className="btn-group-row">
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => handleShareWithAi('chatgpt')}
                        >
                          <ExternalLink size={13} /> Open in ChatGPT
                        </button>
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => handleShareWithAi('claude')}
                        >
                          <ExternalLink size={13} /> Open in Claude
                        </button>
                      </div>
                    </div>

                    {/* AI Match & Ranking Card */}
                    {ranking ? (
                      <div className="card ranking-card">
                        <div className="score-display-wrapper">
                          <div>
                            <div className="skills-label">Candidate Match Score</div>
                            <div
                              className={`score-num ${
                                getScoreTier(ranking.score) === 'high'
                                  ? 'sp-score-high'
                                  : getScoreTier(ranking.score) === 'medium'
                                    ? 'sp-score-medium'
                                    : 'sp-score-low'
                              }`}
                            >
                              {formatScoreLabel(ranking.score)}
                            </div>
                          </div>
                          {ranking.verdict && (
                            <div className={`verdict-tag verdict-${ranking.verdict.toLowerCase()}`}>
                              {ranking.verdict}
                            </div>
                          )}
                        </div>

                        <div className="explanation-text">{ranking.explanation}</div>

                        {ranking.matchedSkills?.length > 0 && (
                          <div className="skills-section">
                            <div className="skills-label">Matched Skills</div>
                            <div className="chips-wrapper">
                              {ranking.matchedSkills.map((s, idx) => (
                                <span key={idx} className="skill-chip skill-chip-matched">
                                  {s}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {ranking.missingSkills?.length > 0 && (
                          <div className="skills-section">
                            <div className="skills-label">Skills to Highlight / Gap</div>
                            <div className="chips-wrapper">
                              {ranking.missingSkills.map((s, idx) => (
                                <span key={idx} className="skill-chip skill-chip-missing">
                                  {s}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {ranking.reportData && <JobReportCard reportData={ranking.reportData} />}

                        <div className="btn-group-row">
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => !isQuotaExceeded && triggerIngest(true)}
                            disabled={isRanking || isQuotaExceeded}
                            title={isQuotaExceeded ? 'Daily AI ranking quota reached' : undefined}
                          >
                            <RefreshCw size={13} className={isRanking ? 'spinning' : ''} />
                            {isRanking
                              ? 'Re-ranking...'
                              : isQuotaExceeded
                                ? 'Daily Quota Reached'
                                : 'Re-evaluate Match'}
                          </button>
                        </div>

                        {/* Feedback on Ranking */}
                        {feedbackEnabled && (
                          <div className="sp-feedback-box">
                            <label className="skills-label" htmlFor={`${modeTabsId}-feedback`}>
                              Feedback &amp; Preference Updates
                            </label>
                            <textarea
                              id={`${modeTabsId}-feedback`}
                              className="text-input sp-textarea-sm"
                              rows={2}
                              placeholder="Not satisfied with analysis or want to update preferences? Let us know..."
                              value={feedbackText}
                              onChange={(e) => setFeedbackText(e.target.value)}
                            />
                            <label className="sp-checkbox-row">
                              <input
                                type="checkbox"
                                checked={includeDomForFeedback}
                                onChange={(e) => setIncludeDomForFeedback(e.target.checked)}
                              />
                              <span>
                                Include page HTML snapshot for troubleshooting (optional).
                              </span>
                            </label>
                            <button
                              type="button"
                              className="btn-secondary"
                              onClick={handleSubmitFeedback}
                              disabled={isSubmittingFeedback || !feedbackText.trim()}
                            >
                              <MessageSquare size={13} />
                              {isSubmittingFeedback ? 'Sending...' : 'Submit Feedback'}
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      /* Primary CTA to Ingest & Rank */
                      <div className="card">
                        <button
                          type="button"
                          className="btn-primary"
                          onClick={() => {
                            if (!user) {
                              setShowAuthModal(true);
                              return;
                            }
                            if (!byokStatus?.unlocked && byokStatus !== null) {
                              pendingRetryIngestRef.current = Boolean(saveResult?.job);
                              setShowByokModal(true);
                              return;
                            }
                            if (!isQuotaExceeded) {
                              triggerIngest(Boolean(saveResult?.job));
                            }
                          }}
                          disabled={isRanking || isQuotaExceeded}
                        >
                          <Sparkles size={15} className={isRanking ? 'spinning' : ''} />
                          {isRanking
                            ? 'Evaluating Job Match...'
                            : isQuotaExceeded
                              ? 'Daily AI Quota Reached'
                              : !user
                                ? 'Sign In to Analyze Match'
                                : byokStatus && !byokStatus.unlocked
                                  ? byokStatus.hasVault
                                    ? 'Unlock AI Key to Analyze'
                                    : 'Add AI Key to Analyze'
                                  : errorMessage
                                    ? 'Retry Match Evaluation'
                                    : 'Analyze Job Match'}
                        </button>
                        {isQuotaExceeded && (
                          <p className="sp-note-xs sp-note-center">
                            Daily AI ranking quota reached. Evaluations will resume tomorrow
                            {getQuotaRemainingText(quotaResetAt)}.
                          </p>
                        )}
                      </div>
                    )}

                    {user && persistedJobId && (
                      <TailoredMaterialsCard
                        key={persistedJobId}
                        jobId={persistedJobId}
                        materialsState={tabState?.tailoredMaterials}
                        safeWebBaseUrl={safeWebBaseUrl}
                        downloadingKey={downloadingMaterialKey}
                        downloadError={materialDownloadError}
                        onGenerate={(materialKey, regenerate) =>
                          handleGenerateMaterial(materialKey, regenerate)
                        }
                        onDownloadPdf={handleDownloadMaterialPdf}
                        onRetryLoadCache={handleRetryLoadMaterialsCache}
                        onToast={showToast}
                      />
                    )}
                  </>
                ) : isProfile && profileDetection ? (
                  <OutreachProfileCard
                    tabId={activeTabId}
                    user={user}
                    profileDetection={profileDetection}
                    resolved={tabState?.outreachResolve ?? null}
                    outreachError={tabState?.outreachError ?? null}
                    onSyncTabState={syncTabState}
                    onRequireSignIn={() => setShowAuthModal(true)}
                    onShowToast={showToast}
                  />
                ) : (
                  <MissedJobFeedbackSection
                    user={user}
                    readiness={readinessStatus?.readiness ?? null}
                    byokStatus={byokStatus}
                    safeWebBaseUrl={safeWebBaseUrl}
                    feedbackEnabled={feedbackEnabled}
                    showMissedJobNote={showMissedJobNote}
                    setShowMissedJobNote={setShowMissedJobNote}
                    missedJobNote={missedJobNote}
                    setMissedJobNote={setMissedJobNote}
                    includeDomForMissed={includeDomForMissed}
                    setIncludeDomForMissed={setIncludeDomForMissed}
                    isReportingMissed={isReportingMissed}
                    onReportMissedJob={handleReportMissedJob}
                    onRequireSignIn={() => setShowAuthModal(true)}
                    onOpenByokModal={() => setShowByokModal(true)}
                  />
                )}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
};
