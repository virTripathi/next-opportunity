import React, { useEffect, useState, useCallback } from 'react';
import {
  Briefcase,
  Copy,
  ExternalLink,
  CheckCircle,
  AlertTriangle,
  Download,
  Sparkles,
  RefreshCw,
  Building,
  MapPin,
  DollarSign,
  LogIn,
  LogOut,
  User,
  FileText,
  ChevronDown,
  ChevronUp,
  Database,
  Send,
  MessageSquare,
} from 'lucide-react';
import {
  type ExtensionJobDetectionResult,
  type ExtensionProfileDetectionResult,
} from '@next-opportunity/shared-types';
import { isSafeHttpUrl } from '@next-opportunity/shared-types/url';
import { TabSessionState } from '../background';
import { captureTabDomSnapshot } from '../utils/dom-snapshot';
import { AutofillPanel } from './AutofillPanel';
import { OutreachProfileCard } from './OutreachProfileCard';
import { getApiBaseUrl, getWebBaseUrl } from '../utils/config';

export const SidePanel: React.FC = () => {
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
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Authentication State
  const [user, setUser] = useState<{ id: string; email: string } | null>(null);
  const [connectedWebUrl, setConnectedWebUrl] = useState<string | null>(null);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Report & Mode UI
  const [showReport, setShowReport] = useState(false);
  const [activeMode, setActiveMode] = useState<'match' | 'autofill'>('match');
  const [scanningAutofill, setScanningAutofill] = useState(false);
  const [autofillError, setAutofillError] = useState<string | null>(null);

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

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 2500);
  };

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

      setScanningAutofill(true);
      setAutofillError(null);

      chrome.runtime.sendMessage(
        {
          type: 'SCAN_TAB_AUTOFILL',
          tabId: resolvedTabId,
          manualOverride: options.manualOverride,
          refreshProfile: options.refreshProfile,
        },
        (res) => {
          const runtimeError = chrome.runtime.lastError?.message;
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
            setAutofillError(runtimeError || res?.error || 'Failed to scan application form');
          }
        },
      );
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
          error: 'Next-Opportunity companion cannot run on browser system pages.',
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
                () => {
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
    [syncTabState, scanAutofill],
  );

  const checkFeedbackConfig = useCallback(() => {
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      chrome.runtime.sendMessage({ type: 'GET_FEEDBACK_CONFIG' }, (res) => {
        setFeedbackEnabled(Boolean(res?.data?.enabled));
      });
    }
  }, []);

  // Load active tab and session on mount
  useEffect(() => {
    checkFeedbackConfig();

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
  }, [scanPage, checkFeedbackConfig]);

  const handleLogin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!loginEmail || !loginPassword) {
      setLoginError('Please enter both email and password.');
      return;
    }

    setIsLoggingIn(true);
    setLoginError(null);

    try {
      const res = await fetch(`${getApiBaseUrl()}/auth/login`, {
        method: 'POST',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: loginEmail.trim(), password: loginPassword }),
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

      const newUser = { id: payload.user.id, email: payload.user.email };
      setUser(newUser);
      setShowAuthModal(false);
      setLoginPassword('');
      showToast(`Signed in as ${newUser.email}`);

      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({
          accessToken: payload.accessToken,
          refreshToken: payload.refreshToken,
          userId: newUser.id,
          userEmail: newUser.email,
        });
      }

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
      setLoginError(err.message || 'Unable to connect to Next-Opportunity auth service.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    setUser(null);
    setConnectedWebUrl(null);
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
          showToast(res?.error || 'Failed to submit report');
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
          showToast(res?.error || 'Failed to submit feedback');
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
  const ranking = saveResult?.ranking;
  const isRanking = tabState?.status === 'ranking';
  const errorMessage = tabState?.error;
  const isFromDb = isMatchingJob ? tabState?.isFromDb : false;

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

  return (
    <div className="sidepanel-container">
      {/* Header */}
      <header className="sidepanel-header">
        <div className="brand-wrapper">
          <div className="brand-icon">N</div>
          <span className="brand-title">Next-Opportunity</span>
        </div>
        <div className="header-actions">
          {user ? (
            <>
              <div className="user-badge" title={`Signed in as ${user.email}`}>
                <User size={11} />
                <span className="user-email-truncate">{user.email}</span>
              </div>
              <button className="icon-btn" title="Sign Out" onClick={handleLogout}>
                <LogOut size={15} />
              </button>
            </>
          ) : (
            <button
              className="btn-secondary"
              style={{ width: 'auto', padding: '4px 10px', fontSize: '11px' }}
              title="Sign In"
              onClick={() => setShowAuthModal(true)}
            >
              <LogIn size={12} />
              <span>Sign In</span>
            </button>
          )}
          <button
            className="icon-btn"
            title="Scan Page Again"
            onClick={() => activeTabId && scanPage(activeTabId, activeTabUrl)}
            disabled={loading || isRanking}
          >
            <RefreshCw size={15} className={loading || isRanking ? 'spinning' : ''} />
          </button>
        </div>
      </header>

      {/* Toast Notification */}
      {toastMessage && (
        <div className="toast-banner">
          <CheckCircle size={15} />
          <span>{toastMessage}</span>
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

      {/* Auth Form */}
      {showAuthModal ? (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ fontSize: '13px', fontWeight: 700 }}>Sign In to Next-Opportunity</h3>
            <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{apiHostLabel}</span>
          </div>
          {loginError && <div className="error-message">{loginError}</div>}
          <form
            onSubmit={handleLogin}
            style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
          >
            <div>
              <label className="input-label">Email</label>
              <input
                className="text-input"
                type="email"
                placeholder="you@example.com"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="input-label">Password</label>
              <input
                className="text-input"
                type="password"
                placeholder="••••••••"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                required
              />
            </div>
            <div className="btn-group-row">
              <button className="btn-primary" type="submit" disabled={isLoggingIn}>
                {isLoggingIn ? 'Signing in...' : 'Sign In'}
              </button>
              <button
                className="btn-secondary"
                type="button"
                onClick={() => setShowAuthModal(false)}
              >
                Cancel
              </button>
            </div>
            {safeWebBaseUrl && (
              <div style={{ textAlign: 'center', marginTop: 2 }}>
                <a
                  href={safeWebBaseUrl}
                  target="_blank"
                  rel="noreferrer"
                  style={{ fontSize: '11px', color: '#a5b4fc', textDecoration: 'none' }}
                >
                  Open web app to create an account
                </a>
              </div>
            )}
          </form>
        </div>
      ) : (
        /* Main Companion Body */
        <>
          {(!isProfile || isJob) && (
            <div className="mode-tabs-bar">
              <button
                className={`mode-tab-btn ${activeMode === 'match' ? 'active' : ''}`}
                onClick={() => setActiveMode('match')}
              >
                Job Match
              </button>
              <button
                className={`mode-tab-btn ${activeMode === 'autofill' ? 'active' : ''}`}
                onClick={() => {
                  setActiveMode('autofill');
                  if (activeTabId) scanAutofill(activeTabId);
                }}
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
            <AutofillPanel
              tabId={activeTabId}
              user={user}
              autofillState={tabState?.autofill}
              scanning={scanningAutofill}
              error={autofillError}
              webBaseUrl={webBaseUrl}
              onScanAutofill={(opts) => scanAutofill(activeTabId ?? undefined, opts)}
              onRequireSignIn={() => setShowAuthModal(true)}
              onToast={showToast}
            />
          ) : (
            <>
              {errorMessage && !isQuotaExceeded && (
                <div className="error-message">
                  <AlertTriangle size={14} style={{ display: 'inline', marginRight: 6 }} />
                  {errorMessage}
                </div>
              )}

              {isJob && job ? (
                <>
                  {/* Job Card */}
                  <div className="card">
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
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
                        <span style={{ fontWeight: 600 }}>{job.company}</span>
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
                          <span style={{ textTransform: 'capitalize' }}>{job.workMode}</span>
                        </div>
                      )}
                    </div>

                    <div className="btn-group-row">
                      <button className="btn-secondary" onClick={handleCopyMarkdown}>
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
                          className="btn-secondary"
                          style={{ textDecoration: 'none' }}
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
                            className="btn-secondary"
                            style={{ textDecoration: 'none' }}
                          >
                            <ExternalLink size={13} /> Apply Link
                          </a>
                        )
                      )}
                    </div>
                  </div>

                  {/* AI Match & Ranking Card */}
                  {ranking ? (
                    <div className="card ranking-card">
                      <div className="score-display-wrapper">
                        <div>
                          <div className="skills-label">Candidate Match Score</div>
                          <div
                            className="score-num"
                            style={{
                              color:
                                ranking.score >= 0.75
                                  ? '#34d399'
                                  : ranking.score >= 0.5
                                    ? '#818cf8'
                                    : '#f87171',
                            }}
                          >
                            {Math.round(ranking.score * 100)}%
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

                      {ranking.reportMarkdown && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <button
                            className="report-toggle-btn"
                            onClick={() => setShowReport(!showReport)}
                          >
                            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <FileText size={13} /> Strategy Report
                            </span>
                            {showReport ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                          </button>

                          {showReport && (
                            <>
                              <div className="btn-group-row">
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  onClick={() => {
                                    navigator.clipboard.writeText(ranking.reportMarkdown || '');
                                    showToast('Strategy report copied!');
                                  }}
                                >
                                  <Copy size={12} /> Copy Report
                                </button>
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  onClick={() => {
                                    const blob = new Blob([ranking.reportMarkdown || ''], {
                                      type: 'text/markdown',
                                    });
                                    const url = URL.createObjectURL(blob);
                                    const a = document.createElement('a');
                                    a.href = url;
                                    a.download =
                                      ranking.suggestedFilename || 'CareerStrategyReport.md';
                                    a.click();
                                    URL.revokeObjectURL(url);
                                    showToast('Strategy report downloaded!');
                                  }}
                                >
                                  <Download size={12} /> Download .md
                                </button>
                              </div>
                              <div className="markdown-report-container">
                                {ranking.reportMarkdown}
                              </div>
                            </>
                          )}
                        </div>
                      )}

                      <div className="btn-group-row">
                        <button
                          className="btn-secondary"
                          onClick={() => !isQuotaExceeded && triggerIngest(true)}
                          disabled={isRanking || isQuotaExceeded}
                          style={
                            isQuotaExceeded ? { opacity: 0.6, cursor: 'not-allowed' } : undefined
                          }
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
                        <div
                          style={{
                            marginTop: '14px',
                            borderTop: '1px solid rgba(255, 255, 255, 0.08)',
                            paddingTop: '12px',
                          }}
                        >
                          <div className="skills-label" style={{ marginBottom: '6px' }}>
                            Feedback & Preference Updates
                          </div>
                          <textarea
                            className="text-input"
                            rows={2}
                            placeholder="Not satisfied with analysis or want to update preferences? Let us know..."
                            value={feedbackText}
                            onChange={(e) => setFeedbackText(e.target.value)}
                            style={{ fontSize: '11px', resize: 'vertical', marginBottom: '8px' }}
                          />
                          <label
                            style={{
                              display: 'flex',
                              alignItems: 'flex-start',
                              gap: '6px',
                              fontSize: '11px',
                              color: 'var(--text-muted)',
                              cursor: 'pointer',
                              margin: '4px 0 8px 0',
                              textAlign: 'left',
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={includeDomForFeedback}
                              onChange={(e) => setIncludeDomForFeedback(e.target.checked)}
                              style={{ marginTop: '2px', cursor: 'pointer' }}
                            />
                            <span>Include page HTML snapshot for troubleshooting (optional).</span>
                          </label>
                          <button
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
                        className="btn-primary"
                        onClick={() => !isQuotaExceeded && triggerIngest(Boolean(saveResult?.job))}
                        disabled={isRanking || isQuotaExceeded}
                        style={
                          isQuotaExceeded ? { opacity: 0.6, cursor: 'not-allowed' } : undefined
                        }
                      >
                        <Sparkles size={15} className={isRanking ? 'spinning' : ''} />
                        {isRanking
                          ? 'Evaluating Job Match...'
                          : isQuotaExceeded
                            ? 'Daily AI Quota Reached'
                            : errorMessage
                              ? 'Retry Match Evaluation'
                              : 'Analyze Job Match'}
                      </button>
                      {isQuotaExceeded && (
                        <p
                          style={{
                            margin: '8px 0 0 0',
                            fontSize: '11px',
                            color: 'var(--text-muted)',
                            textAlign: 'center',
                            lineHeight: 1.4,
                          }}
                        >
                          Daily AI ranking quota reached. Evaluations will resume tomorrow
                          {getQuotaRemainingText(quotaResetAt)}.
                        </p>
                      )}
                    </div>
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
                /* Idle / Non-Job View */
                <div className="card" style={{ textAlign: 'center', padding: '24px 16px' }}>
                  <div className="status-badge status-db" style={{ margin: '0 auto 10px auto' }}>
                    <Briefcase size={13} />
                    <span>Ready</span>
                  </div>
                  <p
                    style={{
                      color: 'var(--text-muted)',
                      fontSize: '12px',
                      marginBottom: safeWebBaseUrl || feedbackEnabled ? '12px' : '0',
                    }}
                  >
                    Open a job posting, application form, or LinkedIn/X profile to analyze fit,
                    autofill fields, or draft outreach.
                  </p>
                  {safeWebBaseUrl && (
                    <a
                      href={safeWebBaseUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-secondary"
                      style={{
                        textDecoration: 'none',
                        marginBottom: feedbackEnabled ? '12px' : '0',
                      }}
                    >
                      <ExternalLink size={13} /> Open Web Dashboard
                    </a>
                  )}

                  {feedbackEnabled && (
                    <div
                      style={{
                        borderTop: '1px solid rgba(255, 255, 255, 0.08)',
                        paddingTop: '14px',
                      }}
                    >
                      <p style={{ fontSize: '12px', fontWeight: 600, marginBottom: '8px' }}>
                        Is this actually a job posting?
                      </p>
                      {showMissedJobNote && (
                        <textarea
                          className="text-input"
                          rows={2}
                          placeholder="Optional note (e.g. description layout, iframe)..."
                          value={missedJobNote}
                          onChange={(e) => setMissedJobNote(e.target.value)}
                          style={{ fontSize: '11px', resize: 'vertical', marginBottom: '8px' }}
                        />
                      )}
                      <label
                        style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          gap: '6px',
                          fontSize: '11px',
                          color: 'var(--text-muted)',
                          cursor: 'pointer',
                          margin: '8px auto 12px auto',
                          maxWidth: '280px',
                          textAlign: 'left',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={includeDomForMissed}
                          onChange={(e) => setIncludeDomForMissed(e.target.checked)}
                          style={{ marginTop: '2px', cursor: 'pointer' }}
                        />
                        <span>Include page HTML snapshot for troubleshooting (optional).</span>
                      </label>
                      <div className="btn-group-row" style={{ justifyContent: 'center' }}>
                        <button
                          className="btn-primary"
                          onClick={handleReportMissedJob}
                          disabled={isReportingMissed}
                        >
                          <Send size={13} />
                          {isReportingMissed ? 'Reporting...' : 'Report Missed Job'}
                        </button>
                        {!showMissedJobNote && (
                          <button
                            className="btn-secondary"
                            onClick={() => setShowMissedJobNote(true)}
                          >
                            Add Note
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
};
