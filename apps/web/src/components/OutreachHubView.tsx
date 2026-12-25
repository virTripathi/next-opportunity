import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  ExternalLink,
  Mail,
  Play,
  RefreshCw,
  Send,
  Unlink,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  isSafeHttpUrl,
  type JobApplicationRecord,
  type OutreachJobRunResult,
  type OutreachQueueResponse,
  type OutreachTargetStatus,
} from '@runglane/shared-types';
import { api } from '../api/client';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { Card } from './ui/card';

const STATUS_BADGE_MAP: Record<
  OutreachTargetStatus,
  { label: string; variant: 'default' | 'purple' | 'green' | 'red' | 'subtle' }
> = {
  APPLIED: { label: 'Ready', variant: 'default' },
  CONNECT_SENT: { label: 'Connect Sent', variant: 'purple' },
  CONNECTED: { label: 'Connected', variant: 'green' },
  REFERRAL_SENT: { label: 'Referral Sent', variant: 'purple' },
  REPLIED: { label: 'Replied', variant: 'green' },
  SKIPPED: { label: 'Skipped', variant: 'subtle' },
};

export const OutreachHubView: React.FC = () => {
  const [savingConsent, setSavingConsent] = useState(false);
  const [queue, setQueue] = useState<OutreachQueueResponse | null>(null);
  const [appliedApps, setAppliedApps] = useState<JobApplicationRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [runningJob, setRunningJob] = useState<'morning' | 'evening' | null>(null);
  const [jobResult, setJobResult] = useState<OutreachJobRunResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<
    'referrals' | 'morning' | 'connections' | 'pipeline'
  >('referrals');
  const [connectionFilter, setConnectionFilter] = useState('');
  const [reviewSelections, setReviewSelections] = useState<Record<string, string>>({});

  const loadData = async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const [queueData, appsData] = await Promise.all([
        api.getOutreachQueue(),
        api.getApplications('APPLIED'),
      ]);
      setQueue(queueData);
      setAppliedApps(appsData);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to load outreach queue.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const saveConsent = async (allowed: boolean) => {
    setSavingConsent(true);
    setErrorMsg(null);
    try {
      const result = await api.setOutreachOpenAiConsent(allowed);
      setQueue((current) => current && { ...current, outreachOpenAiAllowed: result.allowed });
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : String(error));
    } finally {
      setSavingConsent(false);
    }
  };

  const handleConnectGmail = async () => {
    setErrorMsg(null);
    try {
      const { url } = await api.getGmailAuthUrl(`${window.location.origin}/outreach`);
      if (!url || !isSafeHttpUrl(url)) {
        throw new Error('Received unsafe OAuth redirect URL from server.');
      }
      window.location.href = url;
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to start Gmail authorization.');
    }
  };

  const handleDisconnectGmail = async () => {
    setErrorMsg(null);
    try {
      await api.disconnectGmail();
      await loadData();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to disconnect Gmail.');
    }
  };

  const handleRunJob = async (job: 'morning' | 'evening') => {
    setRunningJob(job);
    setErrorMsg(null);
    setJobResult(null);
    try {
      const res =
        job === 'morning' ? await api.runMorningOutreach() : await api.runEveningOutreach();
      setJobResult(res);
      await loadData();
    } catch (err: any) {
      setErrorMsg(err.message || `Failed to run ${job} job.`);
      await loadData();
    } finally {
      setRunningJob(null);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleAssignReviewRole = async (targetId: string) => {
    const jobApplicationId = reviewSelections[targetId];
    if (!jobApplicationId) return;
    setErrorMsg(null);
    try {
      await api.updateOutreachTarget(targetId, {
        jobApplicationId,
        matchConfidence: 'exact',
      });
      await loadData();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to link application.');
    }
  };

  const formatTs = (ts: string | Date | null | undefined) => {
    if (!ts) return 'Never';
    return new Date(ts).toLocaleString();
  };

  return (
    <div style={{ maxWidth: 1380, margin: '0 auto', padding: '24px' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 16,
          marginBottom: 20,
        }}
      >
        <div>
          <h1
            style={{
              margin: 0,
              fontSize: '1.5rem',
              fontWeight: 800,
              fontFamily: "'Outfit', sans-serif",
              color: 'var(--text-main)',
            }}
          >
            Outreach Hub
          </h1>
          <p style={{ margin: '4px 0 0', fontSize: '0.88rem', color: 'var(--text-dim)' }}>
            Morning application intake, Gmail connection acceptance tracking, and tailored outreach
            drafts.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => handleRunJob('morning')}
            disabled={runningJob !== null}
          >
            <Play size={14} />
            {runningJob === 'morning' ? 'Running Morning Intake...' : 'Run Morning Intake'}
          </Button>
          <Button
            variant="default"
            size="sm"
            onClick={() => handleRunJob('evening')}
            disabled={runningJob !== null}
          >
            <Send size={14} />
            {runningJob === 'evening' ? 'Syncing Acceptances...' : 'Run Evening Sync'}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            aria-label="Refresh outreach queues"
            title="Refresh outreach queues"
            onClick={loadData}
            disabled={isLoading}
          >
            <RefreshCw size={14} />
          </Button>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          style={{
            marginBottom: 16,
            padding: '12px 16px',
            borderRadius: 10,
            background: 'rgba(239, 68, 68, 0.1)',
            border: '1px solid rgba(239, 68, 68, 0.3)',
            color: 'var(--status-red-text)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            fontSize: '0.88rem',
          }}
        >
          <AlertCircle size={16} />
          <span>{errorMsg}</span>
        </div>
      )}

      {jobResult && (
        <div
          style={{
            marginBottom: 16,
            padding: '12px 16px',
            borderRadius: 10,
            background: 'rgba(13, 148, 136, 0.1)',
            border: '1px solid rgba(13, 148, 136, 0.3)',
            color: 'var(--text-main)',
            fontSize: '0.86rem',
          }}
        >
          <strong>
            {jobResult.job === 'morning' ? 'Morning Intake' : 'Evening Sync'} complete:
          </strong>{' '}
          {jobResult.processedEmails} emails scanned, {jobResult.createdOrUpdated} items updated,{' '}
          {jobResult.notifiedCount} Slack notifications sent.
          {jobResult.errors.length > 0 && (
            <div style={{ marginTop: 4, color: '#f59e0b' }}>
              Notes: {jobResult.errors.join(' | ')}
            </div>
          )}
        </div>
      )}

      {/* Gmail Sync & Connection Card */}
      <Card style={{ padding: 18, marginBottom: 20 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 16,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <Mail size={20} color="var(--vira-accent)" />
            <div>
              <div style={{ fontWeight: 700, color: 'var(--text-main)', fontSize: '0.95rem' }}>
                Gmail Integration{' '}
                {queue?.gmailConnected ? (
                  <Badge variant="green" style={{ marginLeft: 6 }}>
                    Connected ({queue.gmailEmail})
                  </Badge>
                ) : (
                  <Badge variant="subtle" style={{ marginLeft: 6 }}>
                    {queue?.gmailEmail ? 'Reconnect required' : 'Not Connected'}
                  </Badge>
                )}
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-dim)', marginTop: 4 }}>
                Morning run: {formatTs(queue?.syncState?.lastMorningRunAt)} (
                {queue?.syncState?.lastMorningStatus || 'idle'}) · Evening run:{' '}
                {formatTs(queue?.syncState?.lastEveningRunAt)} (
                {queue?.syncState?.lastEveningStatus || 'idle'})
              </div>
              {queue?.gmailConnected &&
                (queue?.syncState?.lastMorningError || queue?.syncState?.lastEveningError) && (
                  <div
                    role="alert"
                    style={{
                      fontSize: '0.78rem',
                      color: 'var(--status-red-text)',
                      marginTop: 6,
                      padding: '6px 10px',
                      borderRadius: 6,
                      backgroundColor: 'rgba(239, 68, 68, 0.08)',
                      border: '1px solid rgba(239, 68, 68, 0.25)',
                      wordBreak: 'break-word',
                      maxWidth: 680,
                    }}
                  >
                    {queue.syncState.lastEveningError || queue.syncState.lastMorningError}
                  </div>
                )}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {queue?.gmailEmail && (
              <Button variant="default" size="sm" onClick={handleConnectGmail}>
                <Mail size={14} /> Reconnect Gmail
              </Button>
            )}
            {queue?.gmailEmail ? (
              <Button variant="secondary" size="sm" onClick={handleDisconnectGmail}>
                <Unlink size={14} /> Disconnect Gmail
              </Button>
            ) : (
              <Button variant="default" size="sm" onClick={handleConnectGmail}>
                <Mail size={14} /> Connect Gmail (Read-Only)
              </Button>
            )}
          </div>
        </div>
        {typeof queue?.outreachOpenAiAllowed === 'boolean' && (
          <label
            style={{
              display: 'flex',
              alignItems: 'baseline',
              gap: 8,
              marginTop: 14,
              fontSize: '0.85rem',
            }}
          >
            <input
              type="checkbox"
              disabled={savingConsent}
              checked={queue.outreachOpenAiAllowed}
              onChange={(event) => void saveConsent(event.currentTarget.checked)}
            />
            Allow Runglane to send email excerpts, contact and profile details to OpenAI for
            application tracking and outreach drafts when Gemini is unavailable.
          </label>
        )}
      </Card>

      {/* Needs Review Exception Inbox */}
      {queue && queue.needsReview.length > 0 && (
        <Card
          style={{ padding: 18, marginBottom: 20, border: '1px solid rgba(245, 158, 11, 0.45)' }}
        >
          <div style={{ fontWeight: 700, fontSize: '0.95rem', marginBottom: 10 }}>
            Needs Role Assignment ({queue.needsReview.length})
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {queue.needsReview.map((target) => (
              <div
                key={target.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 12,
                  padding: '10px 12px',
                  borderRadius: 8,
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div>
                  {isSafeHttpUrl(target.profileUrl) ? (
                    <a
                      href={target.profileUrl}
                      target="_blank"
                      rel="noreferrer"
                      style={{ fontWeight: 600, color: 'var(--text-main)', textDecoration: 'none' }}
                    >
                      {target.fullName} <ExternalLink size={12} style={{ display: 'inline' }} />
                    </a>
                  ) : (
                    <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>
                      {target.fullName}
                    </span>
                  )}
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-dim)' }}>
                    {target.headline || target.company || 'Unknown company'}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <select
                    aria-label={`Select applied role for ${target.fullName}`}
                    value={reviewSelections[target.id] || ''}
                    onChange={(e) =>
                      setReviewSelections((prev) => ({ ...prev, [target.id]: e.target.value }))
                    }
                    style={{
                      padding: '6px 10px',
                      borderRadius: 6,
                      border: '1px solid var(--border-subtle)',
                      background: 'var(--bg-page)',
                      color: 'var(--text-main)',
                      fontSize: '0.82rem',
                    }}
                  >
                    <option value="">Select applied role...</option>
                    {appliedApps.map((app) => (
                      <option key={app.id} value={app.id}>
                        {app.job.company} — {app.job.title}
                      </option>
                    ))}
                  </select>
                  <Button
                    size="sm"
                    onClick={() => handleAssignReviewRole(target.id)}
                    disabled={!reviewSelections[target.id]}
                  >
                    Link &amp; Draft
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Section Tabs */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        <Button
          variant={activeSection === 'referrals' ? 'default' : 'secondary'}
          size="sm"
          onClick={() => setActiveSection('referrals')}
        >
          <UserCheck size={14} /> Ready for Referral ({queue?.readyForReferral.length ?? 0})
        </Button>
        <Button
          variant={activeSection === 'morning' ? 'default' : 'secondary'}
          size="sm"
          onClick={() => setActiveSection('morning')}
        >
          <Mail size={14} /> Morning Queue ({queue?.morningCampaigns.length ?? 0})
        </Button>
        <Button
          variant={activeSection === 'connections' ? 'default' : 'secondary'}
          size="sm"
          onClick={() => setActiveSection('connections')}
        >
          <Users size={14} /> Connections ({queue?.connections?.length ?? 0})
        </Button>
        <Button
          variant={activeSection === 'pipeline' ? 'default' : 'secondary'}
          size="sm"
          onClick={() => setActiveSection('pipeline')}
        >
          All Targets ({queue?.targets.length ?? 0})
        </Button>
      </div>

      {isLoading ? (
        <Card style={{ padding: 32, textAlign: 'center', color: 'var(--text-dim)' }}>
          Loading outreach pipeline...
        </Card>
      ) : activeSection === 'referrals' ? (
        <div style={{ display: 'grid', gap: 14 }}>
          {queue?.readyForReferral.length === 0 ? (
            <Card style={{ padding: 28, textAlign: 'center', color: 'var(--text-dim)' }}>
              No newly accepted connections waiting for referral drafts.
            </Card>
          ) : (
            queue?.readyForReferral.map((target) => (
              <Card key={target.id} style={{ padding: 18 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {isSafeHttpUrl(target.profileUrl) ? (
                        <a
                          href={target.profileUrl}
                          target="_blank"
                          rel="noreferrer"
                          style={{
                            fontWeight: 700,
                            fontSize: '1rem',
                            color: 'var(--text-main)',
                            textDecoration: 'none',
                          }}
                        >
                          {target.fullName} <ExternalLink size={13} style={{ display: 'inline' }} />
                        </a>
                      ) : (
                        <span
                          style={{ fontWeight: 700, fontSize: '1rem', color: 'var(--text-main)' }}
                        >
                          {target.fullName}
                        </span>
                      )}
                      <Badge variant="green">Connected</Badge>
                    </div>
                    <div style={{ fontSize: '0.84rem', color: 'var(--text-dim)', marginTop: 4 }}>
                      {target.jobApplication
                        ? `${target.jobApplication.job.company} — ${target.jobApplication.job.title}`
                        : target.company || ''}
                    </div>
                  </div>
                  {target.referralDraft && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handleCopy(target.id, target.referralDraft!)}
                    >
                      {copiedId === target.id ? <Check size={13} /> : <Copy size={13} />}
                      {copiedId === target.id ? 'Copied' : 'Copy Referral'}
                    </Button>
                  )}
                </div>
                {target.referralDraft && (
                  <pre
                    style={{
                      marginTop: 12,
                      padding: 12,
                      borderRadius: 8,
                      background: 'var(--bg-page)',
                      border: '1px solid var(--border-subtle)',
                      whiteSpace: 'pre-wrap',
                      fontSize: '0.84rem',
                      fontFamily: 'inherit',
                      color: 'var(--text-main)',
                    }}
                  >
                    {target.referralDraft}
                  </pre>
                )}
              </Card>
            ))
          )}
        </div>
      ) : activeSection === 'morning' ? (
        <div style={{ display: 'grid', gap: 14 }}>
          {queue?.morningCampaigns.length === 0 ? (
            <Card style={{ padding: 28, textAlign: 'center', color: 'var(--text-dim)' }}>
              No active APPLIED campaigns prepared yet. Apply to jobs or run Morning Intake.
            </Card>
          ) : (
            queue?.morningCampaigns.map((camp) => (
              <Card key={camp.id} style={{ padding: 18 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    flexWrap: 'wrap',
                    gap: 12,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '1rem', color: 'var(--text-main)' }}>
                      {camp.job?.company} — {camp.job?.title}
                      {camp.externalJobId ? ` (${camp.externalJobId})` : ''}
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        gap: 12,
                        marginTop: 8,
                        flexWrap: 'wrap',
                        fontSize: '0.82rem',
                      }}
                    >
                      {isSafeHttpUrl(camp.searchUrls.linkedin.engineer) && (
                        <a
                          href={camp.searchUrls.linkedin.engineer}
                          target="_blank"
                          rel="noreferrer"
                        >
                          LinkedIn Engineers{' '}
                          <ExternalLink size={11} style={{ display: 'inline' }} />
                        </a>
                      )}
                      {isSafeHttpUrl(camp.searchUrls.linkedin.em) && (
                        <a href={camp.searchUrls.linkedin.em} target="_blank" rel="noreferrer">
                          LinkedIn EMs <ExternalLink size={11} style={{ display: 'inline' }} />
                        </a>
                      )}
                      {isSafeHttpUrl(camp.searchUrls.linkedin.recruiter) && (
                        <a
                          href={camp.searchUrls.linkedin.recruiter}
                          target="_blank"
                          rel="noreferrer"
                        >
                          LinkedIn Recruiters{' '}
                          <ExternalLink size={11} style={{ display: 'inline' }} />
                        </a>
                      )}
                      {isSafeHttpUrl(camp.searchUrls.x.engineer) && (
                        <a href={camp.searchUrls.x.engineer} target="_blank" rel="noreferrer">
                          X Engineers <ExternalLink size={11} style={{ display: 'inline' }} />
                        </a>
                      )}
                    </div>
                    {camp.knownConnections && camp.knownConnections.length > 0 && (
                      <div
                        style={{
                          marginTop: 10,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          flexWrap: 'wrap',
                          fontSize: '0.8rem',
                        }}
                      >
                        <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>
                          Existing 1st-degree connections:
                        </span>
                        {camp.knownConnections
                          .filter((conn) => isSafeHttpUrl(conn.profileUrl))
                          .map((conn) => (
                            <a
                              key={conn.id}
                              href={conn.profileUrl}
                              target="_blank"
                              rel="noreferrer"
                              style={{
                                padding: '3px 8px',
                                borderRadius: 6,
                                border: '1px solid var(--border-subtle)',
                                background: 'var(--bg-page)',
                                color: 'var(--text-main)',
                                textDecoration: 'none',
                              }}
                            >
                              {conn.fullName}
                              {conn.headline ? ` (${conn.headline.slice(0, 36)})` : ''}{' '}
                              <ExternalLink size={10} style={{ display: 'inline' }} />
                            </a>
                          ))}
                      </div>
                    )}
                  </div>
                  {camp.genericConnectDraft && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handleCopy(camp.id, camp.genericConnectDraft!)}
                    >
                      {copiedId === camp.id ? <Check size={13} /> : <Copy size={13} />}
                      {copiedId === camp.id ? 'Copied' : 'Copy Note'}
                    </Button>
                  )}
                </div>
                {camp.genericConnectDraft && (
                  <div
                    style={{
                      marginTop: 12,
                      padding: 10,
                      borderRadius: 8,
                      background: 'var(--bg-page)',
                      border: '1px solid var(--border-subtle)',
                      fontSize: '0.84rem',
                      color: 'var(--text-main)',
                    }}
                  >
                    {camp.genericConnectDraft}
                    <span style={{ marginLeft: 8, fontSize: '0.75rem', color: 'var(--text-dim)' }}>
                      ({camp.genericConnectDraft.length}/300 chars)
                    </span>
                  </div>
                )}
              </Card>
            ))
          )}
        </div>
      ) : activeSection === 'connections' ? (
        <Card style={{ padding: 18 }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 12,
              marginBottom: 12,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ fontSize: '0.85rem', color: 'var(--text-dim)' }}>
              1st-degree LinkedIn profiles opened in Chrome or accepted via Gmail are cached here
              and matched automatically when you apply to their company.
            </div>
            <input
              type="text"
              aria-label="Filter 1st-degree connections"
              placeholder="Filter by company or name..."
              value={connectionFilter}
              onChange={(e) => setConnectionFilter(e.target.value)}
              style={{
                padding: '6px 10px',
                borderRadius: 6,
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-page)',
                color: 'var(--text-main)',
                fontSize: '0.84rem',
                minWidth: 220,
              }}
            />
          </div>
          {!queue?.connections || queue.connections.length === 0 ? (
            <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-dim)' }}>
              No 1st-degree connections cached yet. Open any 1st-degree LinkedIn profile in Chrome
              with the Side Panel to store it.
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border-subtle)' }}>
                    <th style={{ padding: '8px 10px' }}>Name</th>
                    <th style={{ padding: '8px 10px' }}>Company</th>
                    <th style={{ padding: '8px 10px' }}>Headline</th>
                    <th style={{ padding: '8px 10px' }}>Last Seen</th>
                  </tr>
                </thead>
                <tbody>
                  {queue.connections
                    .filter((c) => {
                      if (!connectionFilter.trim()) return true;
                      const q = connectionFilter.trim().toLowerCase();
                      return (
                        c.fullName.toLowerCase().includes(q) ||
                        (c.company || '').toLowerCase().includes(q) ||
                        (c.headline || '').toLowerCase().includes(q)
                      );
                    })
                    .map((c) => (
                      <tr key={c.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                        <td style={{ padding: '10px' }}>
                          {isSafeHttpUrl(c.profileUrl) ? (
                            <a
                              href={c.profileUrl}
                              target="_blank"
                              rel="noreferrer"
                              style={{ fontWeight: 600, color: 'var(--text-main)' }}
                            >
                              {c.fullName} <ExternalLink size={11} style={{ display: 'inline' }} />
                            </a>
                          ) : (
                            <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>
                              {c.fullName}
                            </span>
                          )}
                        </td>
                        <td style={{ padding: '10px' }}>{c.company || '—'}</td>
                        <td style={{ padding: '10px', color: 'var(--text-dim)' }}>
                          {c.headline || '—'}
                        </td>
                        <td style={{ padding: '10px', color: 'var(--text-dim)' }}>
                          {formatTs(c.lastSeenAt)}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : (
        <Card style={{ padding: 18 }}>
          {queue?.targets.length === 0 ? (
            <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-dim)' }}>
              No outreach targets recorded yet.
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border-subtle)' }}>
                    <th style={{ padding: '8px 10px' }}>Person</th>
                    <th style={{ padding: '8px 10px' }}>Platform</th>
                    <th style={{ padding: '8px 10px' }}>Company / Role</th>
                    <th style={{ padding: '8px 10px' }}>Status</th>
                    <th style={{ padding: '8px 10px' }}>Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {queue?.targets.map((t) => {
                    const badge = STATUS_BADGE_MAP[t.status] || {
                      label: t.status,
                      variant: 'default' as const,
                    };
                    return (
                      <tr key={t.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                        <td style={{ padding: '10px' }}>
                          {isSafeHttpUrl(t.profileUrl) ? (
                            <a
                              href={t.profileUrl}
                              target="_blank"
                              rel="noreferrer"
                              style={{ fontWeight: 600, color: 'var(--text-main)' }}
                            >
                              {t.fullName}
                            </a>
                          ) : (
                            <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>
                              {t.fullName}
                            </span>
                          )}
                        </td>
                        <td style={{ padding: '10px', textTransform: 'capitalize' }}>
                          {t.platform}
                        </td>
                        <td style={{ padding: '10px', color: 'var(--text-dim)' }}>
                          {t.jobApplication
                            ? `${t.jobApplication.job.company} — ${t.jobApplication.job.title}`
                            : t.company || 'Unassigned'}
                        </td>
                        <td style={{ padding: '10px' }}>
                          <Badge variant={badge.variant}>{badge.label}</Badge>
                        </td>
                        <td style={{ padding: '10px', color: 'var(--text-dim)' }}>
                          {formatTs(t.updatedAt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
};
