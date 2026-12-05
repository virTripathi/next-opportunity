import React, { useEffect, useState } from 'react';
import {
  Briefcase,
  Copy,
  ExternalLink,
  CheckCircle,
  AlertTriangle,
  Settings,
  Sparkles,
  RefreshCw,
  Building,
  MapPin,
  DollarSign,
  Code,
  LogIn,
  LogOut,
  User,
  Lock,
  Download,
  FileText,
  ChevronDown,
  ChevronUp,
  Send,
  MessageSquare,
} from 'lucide-react';
import {
  isSafeHttpUrl,
  type ExtensionJobDetectionResult,
  type ExtensionIngestResponse,
} from '@next-opportunity/shared-types';
import { captureTabDomSnapshot } from '../utils/dom-snapshot';
import { DEFAULT_API_URL, normalizeApiUrl } from '../utils/config';

export const Popup: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [detection, setDetection] = useState<ExtensionJobDetectionResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Authentication State
  const [user, setUser] = useState<{ id: string; email: string } | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState<string | null>(null);

  // Auth Modal State
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Settings
  const [showSettings, setShowSettings] = useState(false);
  const [apiUrl, setApiUrl] = useState(DEFAULT_API_URL);

  // Save / Ranking state
  const [isSaving, setIsSaving] = useState(false);
  const [saveResult, setSaveResult] = useState<ExtensionIngestResponse | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [showStrategyPreview, setShowStrategyPreview] = useState(false);
  const [isReportingMissed, setIsReportingMissed] = useState(false);
  const [includeDomForMissed, setIncludeDomForMissed] = useState(true);
  const [feedbackEnabled, setFeedbackEnabled] = useState(false);
  const [feedbackText, setFeedbackText] = useState('');
  const [isSubmittingFeedback, setIsSubmittingFeedback] = useState(false);
  const [includeDomForFeedback, setIncludeDomForFeedback] = useState(true);
  const [storedQuotaResetAt, setStoredQuotaResetAt] = useState<string | null>(null);

  useEffect(() => {
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      chrome.runtime.sendMessage({ type: 'GET_FEEDBACK_CONFIG' }, (res) => {
        if (chrome.runtime.lastError) return;
        setFeedbackEnabled(Boolean(res?.data?.enabled));
      });
    }

    // Load stored settings and authenticated session
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.get(
        ['apiUrl', 'accessToken', 'refreshToken', 'userEmail', 'userId', 'rankingQuotaResetAt'],
        (res) => {
          if (res.apiUrl) setApiUrl(res.apiUrl);
          if (res.accessToken) setAccessToken(res.accessToken);
          if (res.refreshToken) setRefreshToken(res.refreshToken);
          if (res.userEmail && res.userId) {
            setUser({ id: res.userId, email: res.userEmail });
          }
          if (res.rankingQuotaResetAt) {
            const resetTime = new Date(res.rankingQuotaResetAt).getTime();
            if (Date.now() < resetTime) {
              setStoredQuotaResetAt(res.rankingQuotaResetAt);
            } else {
              chrome.storage.local.remove(['rankingQuotaResetAt']);
            }
          }
        },
      );
    }

    scanPage();
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 2500);
  };

  const scanPage = () => {
    setLoading(true);
    setError(null);
    setSaveResult(null);
    setApiError(null);

    if (typeof chrome === 'undefined' || !chrome.tabs) {
      setError('Chrome extension tab APIs are unavailable in this context.');
      setLoading(false);
      return;
    }

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const activeTab = tabs[0];
      if (!activeTab || !activeTab.id) {
        setError('No active tab detected');
        setLoading(false);
        return;
      }

      // Check for restricted URLs
      if (
        activeTab.url?.startsWith('chrome://') ||
        activeTab.url?.startsWith('chrome-extension://') ||
        activeTab.url?.startsWith('edge://')
      ) {
        setError('Next-Opportunity cannot run on browser system pages.');
        setLoading(false);
        return;
      }

      chrome.tabs.sendMessage(activeTab.id, { type: 'CHECK_PAGE' }, (response) => {
        if (chrome.runtime.lastError) {
          setError(
            'Unable to connect to page. Please refresh the page or make sure you are on a public website.',
          );
          setLoading(false);
          return;
        }

        if (response && response.success) {
          setDetection(response.data);
        } else {
          setError(response?.error || 'Failed to inspect page');
        }
        setLoading(false);
      });
    });
  };

  const handleCopyMarkdown = () => {
    if (!detection?.job) return;
    const j = detection.job;

    const markdown = `# ${j.title} at ${j.company}
- **Source URL**: ${j.canonicalUrl}
- **Apply URL**: ${j.applyUrl || j.canonicalUrl}
- **Location**: ${j.location || 'Not specified'}
- **Work Mode**: ${j.workMode || 'Not specified'}
- **Compensation**: ${j.rawSalary || 'Not specified'}

## Job Description
${j.description || 'No description extracted.'}
`;

    navigator.clipboard.writeText(markdown).then(() => {
      showToast('Copied Markdown for AI Agent to clipboard!');
    });
  };

  const handleCopyJson = () => {
    if (!detection?.job) return;
    const json = JSON.stringify(detection.job, null, 2);
    navigator.clipboard.writeText(json).then(() => {
      showToast('Copied structured JSON to clipboard!');
    });
  };

  const handleReportMissedJob = async () => {
    if (typeof chrome === 'undefined' || !chrome.tabs) return;

    setIsReportingMissed(true);

    let activeTab: chrome.tabs.Tab | undefined;
    try {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      activeTab = tab;
      if (!activeTab?.url) {
        const [fallback] = await chrome.tabs.query({ active: true, currentWindow: true });
        activeTab = fallback;
      }
    } catch {
      // Ignore tab query failure
    }

    if (!activeTab?.url) {
      setIsReportingMissed(false);
      return;
    }

    let domSnapshot: any = undefined;
    if (includeDomForMissed && activeTab.id) {
      domSnapshot = await captureTabDomSnapshot(activeTab.id);
    }

    chrome.runtime.sendMessage(
      {
        type: 'REPORT_MISSED_JOB',
        payload: {
          url: activeTab.url,
          title: activeTab.title,
          domSnapshot,
          metadata: {
            reasons: detection?.reasons || [],
            confidence: detection?.confidence || 0,
          },
        },
      },
      (res) => {
        const runtimeErr = chrome.runtime.lastError?.message;
        setIsReportingMissed(false);
        if (!runtimeErr && res?.success) {
          showToast('Reported to engineering team! Thank you.');
        } else {
          showToast(runtimeErr || res?.error || 'Failed to submit report');
        }
      },
    );
  };

  const handleSubmitFeedback = async () => {
    if (!feedbackText.trim() || !saveResult?.job?.id) return;
    setIsSubmittingFeedback(true);

    let domSnapshot: any = undefined;
    if (includeDomForFeedback) {
      domSnapshot = await captureTabDomSnapshot();
    }

    const j = detection?.job;
    const pageMarkdown = `# ${saveResult.job.title} at ${saveResult.job.company}
- **Source**: ${saveResult.job.canonicalUrl}
- **Location**: ${j?.location || 'Not specified'}
- **Work Mode**: ${j?.workMode || 'Not specified'}

## Job Description
${j?.description || 'No description extracted.'}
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
        const runtimeErr = chrome.runtime.lastError?.message;
        setIsSubmittingFeedback(false);
        if (!runtimeErr && res?.success) {
          showToast('Feedback submitted to dev team!');
          setFeedbackText('');
        } else {
          showToast(runtimeErr || res?.error || 'Failed to submit feedback');
        }
      },
    );
  };

  const handleLogin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!loginEmail || !loginPassword) {
      setLoginError('Please enter both email and password.');
      return;
    }

    setIsLoggingIn(true);
    setLoginError(null);

    try {
      const res = await fetch(`${apiUrl.replace(/\/$/, '')}/auth/login`, {
        method: 'POST',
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

      // Handle NestJS standard response wrapper { success: true, data: { ... } }
      const payload = data.data || data;
      const newAccessToken = payload.accessToken;
      const newRefreshToken = payload.refreshToken;
      const newUser = payload.user ? { id: payload.user.id, email: payload.user.email } : null;

      if (!newAccessToken || !newUser) {
        setLoginError('Unexpected server response format: missing token or user payload.');
        setIsLoggingIn(false);
        return;
      }

      setAccessToken(newAccessToken);
      setRefreshToken(newRefreshToken);
      setUser(newUser);
      setShowAuthModal(false);
      setLoginPassword('');
      showToast(`Signed in as ${newUser.email}`);

      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({
          accessToken: newAccessToken,
          refreshToken: newRefreshToken,
          userId: newUser.id,
          userEmail: newUser.email,
        });
      }

      // Automatically proceed to save the job after login
      executeIngest(newAccessToken, newRefreshToken);
    } catch (err: any) {
      setLoginError(
        err.message || 'Unable to connect to Next-Opportunity auth service. Check your connection.',
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    if (refreshToken) {
      try {
        await fetch(`${apiUrl.replace(/\/$/, '')}/auth/logout`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken }),
        });
      } catch {
        // Continue local session clearance
      }
    }

    setAccessToken(null);
    setRefreshToken(null);
    setUser(null);

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.remove(['accessToken', 'refreshToken', 'userId', 'userEmail']);
    }

    showToast('Logged out of Next-Opportunity.');
  };

  const refreshTokens = async (currRefreshToken: string): Promise<string | null> => {
    try {
      const res = await fetch(`${apiUrl.replace(/\/$/, '')}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: currRefreshToken }),
      });

      if (!res.ok) return null;

      const data = await res.json();
      const payload = data.data || data;
      if (payload.accessToken) {
        setAccessToken(payload.accessToken);
        if (payload.refreshToken) setRefreshToken(payload.refreshToken);

        if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
          chrome.storage.local.set({
            accessToken: payload.accessToken,
            ...(payload.refreshToken ? { refreshToken: payload.refreshToken } : {}),
          });
        }
        return payload.accessToken;
      }
      return null;
    } catch {
      return null;
    }
  };

  const executeIngest = async (token: string, currentRefresh: string | null) => {
    if (!detection?.job) return;

    setIsSaving(true);
    setApiError(null);

    const payload = {
      sourceJobId: detection.job.sourceJobId || null,
      canonicalUrl: detection.job.canonicalUrl,
      applyUrl: detection.job.applyUrl,
      title: detection.job.title,
      company: detection.job.company,
      description: detection.job.description,
      location: detection.job.location,
      workMode: detection.job.workMode,
      employmentType: detection.job.employmentType,
      seniority: detection.job.seniority,
      rawSalary: detection.job.rawSalary,
      postedAt: detection.job.postedAt,
    };

    try {
      let res = await fetch(`${apiUrl.replace(/\/$/, '')}/jobs/user-ingest`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token.trim()}`,
        },
        body: JSON.stringify(payload),
      });

      // Handle 401 Unauthorized by attempting automatic token rotation
      if (res.status === 401 && currentRefresh) {
        const refreshedToken = await refreshTokens(currentRefresh);
        if (refreshedToken) {
          res = await fetch(`${apiUrl.replace(/\/$/, '')}/jobs/user-ingest`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${refreshedToken.trim()}`,
            },
            body: JSON.stringify(payload),
          });
        } else {
          // Token expired and refresh failed
          handleLogout();
          setShowAuthModal(true);
          setLoginError('Your session has expired. Please sign in again.');
          setIsSaving(false);
          return;
        }
      }

      const data = await res.json();

      if (!res.ok) {
        const errorMsg = data?.message || data?.error || `Server responded with HTTP ${res.status}`;
        setApiError(typeof errorMsg === 'string' ? errorMsg : JSON.stringify(errorMsg));
        setIsSaving(false);
        return;
      }

      const ingestPayload = data.data || data;
      setSaveResult(ingestPayload);
      if (ingestPayload.rankingError) {
        setApiError(ingestPayload.rankingError);
      } else {
        showToast('Job saved and ranked in Next-Opportunity!');
      }
    } catch (err: any) {
      setApiError(
        err.message || 'Failed to reach Next-Opportunity backend. Verify API connection.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveToNextOpportunity = () => {
    if (!accessToken) {
      setLoginError(null);
      setShowAuthModal(true);
      return;
    }
    executeIngest(accessToken, refreshToken);
  };

  const handleSaveSettings = () => {
    const normalized = normalizeApiUrl(apiUrl);
    if (!normalized) {
      showToast('Enter a valid http:// or https:// API URL.');
      return;
    }
    setApiUrl(normalized);
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ apiUrl: normalized }, () => {
        showToast('Settings saved successfully!');
        setShowSettings(false);
      });
    } else {
      setShowSettings(false);
    }
  };

  return (
    <div className="popup-container">
      {/* Header */}
      <header className="popup-header">
        <div className="brand-wrapper">
          <div className="brand-icon">N</div>
          <span className="brand-title">Next-Opportunity</span>
        </div>
        <div className="header-actions">
          {user && (
            <div className="user-badge" title={`Signed in as ${user.email}`}>
              <User size={11} />
              <span className="user-email-truncate">{user.email}</span>
            </div>
          )}
          <button
            id="refresh-btn"
            className="icon-btn"
            title="Scan Page Again"
            onClick={scanPage}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? 'spinning' : ''} />
          </button>
          <button
            id="settings-btn"
            className="icon-btn"
            title="Settings"
            onClick={() => {
              setShowAuthModal(false);
              setShowSettings(!showSettings);
            }}
          >
            <Settings size={15} />
          </button>
        </div>
      </header>

      {/* Toast Banner */}
      {toastMessage && (
        <div className="toast-banner">
          <CheckCircle size={15} />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Settings Modal */}
      {showSettings ? (
        <div className="card settings-form">
          <h3 style={{ fontSize: '13px', fontWeight: '700' }}>Backend Configuration</h3>
          <div>
            <label className="input-label" htmlFor="api-url-input">
              API Base URL
            </label>
            <input
              id="api-url-input"
              className="input-field"
              type="text"
              value={apiUrl}
              onChange={(e) => setApiUrl(e.target.value)}
              placeholder={DEFAULT_API_URL}
            />
          </div>

          <div style={{ padding: '8px 0', borderTop: '1px solid var(--border-color)' }}>
            <label className="input-label">Account Session</label>
            {user ? (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginTop: '6px',
                }}
              >
                <span style={{ fontSize: '12px', color: '#cbd5e1' }}>{user.email}</span>
                <button
                  className="btn btn-secondary"
                  style={{ width: 'auto', padding: '4px 10px', fontSize: '11px' }}
                  onClick={handleLogout}
                >
                  <LogOut size={12} />
                  <span>Sign Out</span>
                </button>
              </div>
            ) : (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginTop: '6px',
                }}
              >
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Not signed in</span>
                <button
                  className="btn btn-secondary"
                  style={{ width: 'auto', padding: '4px 10px', fontSize: '11px' }}
                  onClick={() => {
                    setShowSettings(false);
                    setShowAuthModal(true);
                  }}
                >
                  <LogIn size={12} />
                  <span>Sign In</span>
                </button>
              </div>
            )}
          </div>

          <div className="button-row">
            <button id="save-settings-btn" className="btn btn-primary" onClick={handleSaveSettings}>
              Save Configuration
            </button>
            <button className="btn btn-secondary" onClick={() => setShowSettings(false)}>
              Close
            </button>
          </div>
        </div>
      ) : showAuthModal ? (
        /* Sign In Modal */
        <div className="auth-form-card">
          <div className="auth-form-header">
            <div className="auth-title">
              <Lock size={15} />
              <span>Sign In to Next-Opportunity</span>
            </div>
            <p className="auth-subtitle">
              Authenticate with your candidate account to save and rank this job.
            </p>
          </div>

          {loginError && (
            <div className="alert-box danger">
              <strong>Authentication Error</strong>
              <span>{loginError}</span>
            </div>
          )}

          <form
            onSubmit={handleLogin}
            style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}
          >
            <div>
              <label className="input-label" htmlFor="login-email">
                Email Address
              </label>
              <input
                id="login-email"
                className="input-field"
                type="email"
                required
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="candidate@example.com"
                autoFocus
              />
            </div>

            <div>
              <label className="input-label" htmlFor="login-password">
                Password
              </label>
              <input
                id="login-password"
                className="input-field"
                type="password"
                required
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="••••••••••••"
              />
            </div>

            <div className="button-row" style={{ marginTop: '4px' }}>
              <button type="submit" className="btn btn-primary" disabled={isLoggingIn}>
                {isLoggingIn ? (
                  <>
                    <RefreshCw size={14} className="spinning" />
                    <span>Signing in...</span>
                  </>
                ) : (
                  <>
                    <LogIn size={14} />
                    <span>Sign In & Save</span>
                  </>
                )}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowAuthModal(false)}
                disabled={isLoggingIn}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      ) : loading ? (
        <div className="card" style={{ textAlign: 'center', padding: '24px' }}>
          <RefreshCw size={24} className="spinning" style={{ margin: '0 auto 8px' }} />
          <p style={{ color: 'var(--text-muted)', fontSize: '12px' }}>
            Analyzing current page structure...
          </p>
        </div>
      ) : error ? (
        <div className="alert-box danger">
          <strong>Connection Notice</strong>
          <span>{error}</span>
        </div>
      ) : !detection?.isJobPage ? (
        /* Non-Job Page Notice */
        <div className="card">
          <div className="status-pill warning">
            <AlertTriangle size={13} />
            <span>No Job Posting Detected</span>
          </div>
          <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '12px' }}>
            This page does not appear to be an individual job posting (Confidence:{' '}
            {detection?.confidence || 0}%).
          </p>
          <div style={{ fontSize: '11px', color: '#cbd5e1' }}>
            <strong>Signals evaluated:</strong>
            <ul style={{ paddingLeft: '16px', marginTop: '4px' }}>
              {detection?.reasons.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          </div>
          {feedbackEnabled && (
            <div
              style={{
                marginTop: '14px',
                borderTop: '1px solid rgba(255, 255, 255, 0.08)',
                paddingTop: '12px',
              }}
            >
              <label
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '6px',
                  fontSize: '11px',
                  color: '#cbd5e1',
                  cursor: 'pointer',
                  marginBottom: '10px',
                  textAlign: 'left',
                }}
              >
                <input
                  type="checkbox"
                  checked={includeDomForMissed}
                  onChange={(e) => setIncludeDomForMissed(e.target.checked)}
                  style={{ marginTop: '2px', cursor: 'pointer' }}
                />
                <span>
                  Capture page contents for developer reference (uncheck to keep private).
                </span>
              </label>
              <button
                className="btn-primary"
                onClick={handleReportMissedJob}
                disabled={isReportingMissed}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                }}
              >
                <Send size={13} />
                {isReportingMissed ? 'Reporting...' : 'Report Missed Job'}
              </button>
            </div>
          )}
        </div>
      ) : (
        /* Job Posting Detected */
        <>
          <div className="card">
            <div className="status-pill success">
              <CheckCircle size={13} />
              <span>
                Job Detected ({detection.confidence}% Confidence via {detection.job?.extractor})
              </span>
            </div>

            <h2 className="job-title">{detection.job?.title}</h2>
            <div className="company-name">{detection.job?.company}</div>

            <div className="metadata-grid">
              {detection.job?.location && (
                <div className="meta-chip">
                  <MapPin size={11} />
                  <span>{detection.job.location}</span>
                </div>
              )}
              {detection.job?.workMode && (
                <div className="meta-chip">
                  <Building size={11} />
                  <span style={{ textTransform: 'capitalize' }}>{detection.job.workMode}</span>
                </div>
              )}
              {detection.job?.rawSalary && (
                <div className="meta-chip salary">
                  <DollarSign size={11} />
                  <span>{detection.job.rawSalary}</span>
                </div>
              )}
            </div>

            {detection.job?.applyUrl && isSafeHttpUrl(detection.job.applyUrl) && (
              <a
                href={detection.job.applyUrl}
                target="_blank"
                rel="noreferrer"
                className="apply-link-preview"
                title={detection.job.applyUrl}
              >
                <ExternalLink size={12} />
                <span>Apply URL: {detection.job.applyUrl.slice(0, 40)}...</span>
              </a>
            )}
          </div>

          {/* Action 1: One-Click AI Agent Copy (Always Unauthenticated & Open) */}
          <div className="action-group">
            <div className="section-label">One-Click Export for AI Agent</div>
            <div className="button-row">
              <button
                id="copy-markdown-btn"
                className="btn btn-secondary"
                onClick={handleCopyMarkdown}
                title="Copy job formatted as Markdown context for ChatGPT / Claude / Cursor"
              >
                <Copy size={14} />
                <span>Copy Markdown</span>
              </button>
              <button
                id="copy-json-btn"
                className="btn btn-secondary"
                onClick={handleCopyJson}
                title="Copy job as structured JSON"
              >
                <Code size={14} />
                <span>Copy JSON</span>
              </button>
            </div>
          </div>

          {/* Action 2: Send & Rank with Next-Opportunity */}
          {(() => {
            const quotaResetAt = saveResult?.quotaResetAt || storedQuotaResetAt;
            const isQuotaExceeded = Boolean(
              (quotaResetAt && new Date(quotaResetAt).getTime() > Date.now()) ||
              saveResult?.quotaExceeded ||
              (apiError &&
                /quota exceeded|RESOURCE_EXHAUSTED|exceeded your current quota/i.test(apiError)),
            );

            const getQuotaRemainingText = (resetAtStr?: string | null): string => {
              if (!resetAtStr) return '';
              const diffMs = new Date(resetAtStr).getTime() - Date.now();
              if (diffMs <= 0) return '';
              const hours = Math.floor(diffMs / (3600 * 1000));
              const minutes = Math.floor((diffMs % (3600 * 1000)) / (60 * 1000));
              if (hours > 0) return ` (in ~${hours}h ${minutes}m)`;
              if (minutes > 0) return ` (in ~${minutes}m)`;
              return '';
            };

            return (
              <>
                <div className="action-group">
                  <div className="section-label">Next-Opportunity Matching</div>
                  <button
                    id="save-and-rank-btn"
                    className="btn btn-primary"
                    onClick={handleSaveToNextOpportunity}
                    disabled={isSaving || isQuotaExceeded}
                    style={isQuotaExceeded ? { opacity: 0.6, cursor: 'not-allowed' } : undefined}
                  >
                    {isSaving ? (
                      <>
                        <RefreshCw size={14} className="spinning" />
                        <span>Ingesting & Scoring...</span>
                      </>
                    ) : isQuotaExceeded ? (
                      <>
                        <Sparkles size={14} />
                        <span>Daily AI Quota Reached</span>
                      </>
                    ) : (
                      <>
                        <Sparkles size={14} />
                        <span>Save & Rank for My Profile</span>
                      </>
                    )}
                  </button>
                  {isQuotaExceeded && (
                    <p
                      style={{
                        margin: '6px 0 0 0',
                        fontSize: '11px',
                        color: 'var(--text-muted)',
                        textAlign: 'center',
                      }}
                    >
                      Daily AI ranking quota reached. Evaluations will resume tomorrow
                      {getQuotaRemainingText(quotaResetAt)}.
                    </p>
                  )}
                </div>

                {/* Real API Error Message */}
                {apiError && !isQuotaExceeded && (
                  <div className="alert-box danger">
                    <strong>Server Error</strong>
                    <span>{apiError}</span>
                  </div>
                )}
              </>
            );
          })()}

          {/* Ranking Match Results */}
          {saveResult?.ranking && (
            <div className="score-result-card">
              <div className="score-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: '11px', fontWeight: '700', textTransform: 'uppercase' }}>
                    AI Fit Score
                  </span>
                  {saveResult.ranking.verdict && (
                    <span
                      className={`verdict-badge verdict-${saveResult.ranking.verdict.toLowerCase()}`}
                    >
                      {saveResult.ranking.verdict}
                    </span>
                  )}
                </div>
                <span className="score-badge">
                  {Math.round(saveResult.ranking.score * 100)}% Match
                </span>
              </div>
              <p className="score-explanation">{saveResult.ranking.explanation}</p>

              <div className="skills-container">
                {saveResult.ranking.matchedSkills.length > 0 && (
                  <div>
                    <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                      Matched Skills:
                    </span>
                    <div className="skills-chips">
                      {saveResult.ranking.matchedSkills.map((s, idx) => (
                        <span key={idx} className="skill-tag matched">
                          ✓ {s}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {saveResult.ranking.missingSkills.length > 0 && (
                  <div>
                    <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                      Missing Skills:
                    </span>
                    <div className="skills-chips">
                      {saveResult.ranking.missingSkills.map((s, idx) => (
                        <span key={idx} className="skill-tag missing">
                          ! {s}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Career Strategy Report (.md) */}
              {saveResult.ranking.reportMarkdown && (
                <div className="strategy-report-card">
                  <div className="strategy-header">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <FileText size={14} className="strategy-icon" />
                      <span
                        style={{ fontSize: '11px', fontWeight: '700', textTransform: 'uppercase' }}
                      >
                        Career Strategy Report
                      </span>
                    </div>
                    <div className="strategy-actions">
                      <button
                        className="icon-text-btn"
                        onClick={() => {
                          navigator.clipboard.writeText(saveResult.ranking?.reportMarkdown || '');
                          showToast('Report copied to clipboard!');
                        }}
                        title="Copy Markdown"
                      >
                        <Copy size={11} />
                        <span>Copy</span>
                      </button>
                      <button
                        className="icon-text-btn"
                        onClick={() => {
                          const blob = new Blob([saveResult.ranking?.reportMarkdown || ''], {
                            type: 'text/markdown',
                          });
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download =
                            saveResult.ranking?.suggestedFilename || 'CareerStrategyReport.md';
                          a.click();
                          URL.revokeObjectURL(url);
                          showToast('Report downloaded!');
                        }}
                        title="Download .md"
                      >
                        <Download size={11} />
                        <span>Download</span>
                      </button>
                      {saveResult.ranking.reportWebViewUrl &&
                        isSafeHttpUrl(saveResult.ranking.reportWebViewUrl) && (
                          <a
                            href={saveResult.ranking.reportWebViewUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="icon-text-btn"
                            title="Open Stored File"
                          >
                            <ExternalLink size={11} />
                            <span>File</span>
                          </a>
                        )}
                    </div>
                  </div>

                  {saveResult.ranking.suggestedFilename && (
                    <div className="strategy-filename">
                      📄 {saveResult.ranking.suggestedFilename}
                    </div>
                  )}

                  <button
                    className="strategy-toggle-btn"
                    onClick={() => setShowStrategyPreview(!showStrategyPreview)}
                  >
                    <span>{showStrategyPreview ? 'Hide Preview' : 'Preview Report'}</span>
                    {showStrategyPreview ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  </button>

                  {showStrategyPreview && (
                    <div className="strategy-preview-content">
                      <pre>{saveResult.ranking.reportMarkdown}</pre>
                    </div>
                  )}
                </div>
              )}

              {/* Feedback on Ranking */}
              {feedbackEnabled && (
                <div
                  style={{
                    marginTop: '14px',
                    borderTop: '1px solid rgba(255, 255, 255, 0.08)',
                    paddingTop: '12px',
                  }}
                >
                  <div style={{ fontSize: '11px', fontWeight: 600, marginBottom: '6px' }}>
                    Feedback & Preference Updates
                  </div>
                  <textarea
                    className="input-field"
                    rows={2}
                    placeholder="Not satisfied with analysis or want to update preferences? Let us know..."
                    value={feedbackText}
                    onChange={(e) => setFeedbackText(e.target.value)}
                    style={{
                      fontSize: '11px',
                      resize: 'vertical',
                      marginBottom: '8px',
                      width: '100%',
                    }}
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
                    <span>
                      Capture page contents for developer reference (uncheck to keep private).
                    </span>
                  </label>
                  <button
                    className="btn btn-secondary"
                    onClick={handleSubmitFeedback}
                    disabled={isSubmittingFeedback || !feedbackText.trim()}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                    }}
                  >
                    <MessageSquare size={13} />
                    <span>{isSubmittingFeedback ? 'Sending...' : 'Submit Feedback'}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
