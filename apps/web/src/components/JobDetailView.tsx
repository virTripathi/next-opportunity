import React, { useState, useEffect, useCallback } from 'react';
import {
  ArrowLeft,
  Bookmark,
  CheckCircle2,
  AlertCircle,
  MapPin,
  DollarSign,
  ExternalLink,
  Copy,
  Download,
  FileText,
  FolderPlus,
  RefreshCw,
} from 'lucide-react';
import {
  isSafeHttpUrl,
  type ApplicationStatus,
  type JobDetailResponse,
  type JobRecord,
  type TailoredPitchResponse,
} from '@next-opportunity/shared-types';
import { api } from '../api/client';
import { cleanTypography } from '../utils/typography';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';

interface JobDetailViewProps {
  jobId: string;
  fromTab?: 'radar' | 'tracker' | 'outreach';
  onBack: () => void;
  onApplyJob: (job: JobRecord) => Promise<void> | void;
  onApplicationsChanged?: () => void;
  onNavigateConnections: () => void;
  refreshSignal?: number;
}

const PIPELINE_STATUS_OPTIONS: { value: ApplicationStatus; label: string }[] = [
  { value: 'VIEWED', label: 'Viewed' },
  { value: 'SAVED', label: 'Saved' },
  { value: 'APPLIED', label: 'Applied' },
  { value: 'INTERVIEWING', label: 'Interviewing' },
  { value: 'OFFERED', label: 'Offer Received' },
  { value: 'REJECTED', label: 'Archived / Rejected' },
];

function buildBriefMarkdown(detail: JobDetailResponse): string {
  const { job, ranking } = detail;
  const lines = [
    `# ${job.title} — ${job.company}`,
    '',
    `- **Location:** ${job.location || 'Not specified'}`,
    `- **Work Mode:** ${job.workMode || 'Not specified'}`,
    `- **Seniority:** ${job.seniority || 'Not specified'}`,
    `- **Compensation:** ${job.rawSalary || 'Not specified'}`,
    `- **Listing URL:** ${isSafeHttpUrl(job.applyUrl || job.canonicalUrl) ? job.applyUrl || job.canonicalUrl : 'N/A'}`,
    '',
    '## Description',
    job.description || 'No description provided.',
  ];

  if (ranking) {
    lines.push(
      '',
      `## Match Analysis (${Math.round(ranking.score * 100)}%)`,
      ranking.explanation || '',
    );
    if (ranking.matchedSkills.length > 0) {
      lines.push('', `- **Matched Skills:** ${ranking.matchedSkills.join(', ')}`);
    }
    if (ranking.missingSkills.length > 0) {
      lines.push(`- **Skill Gaps:** ${ranking.missingSkills.join(', ')}`);
    }
    if (ranking.reportMarkdown) {
      lines.push('', '---', '', ranking.reportMarkdown);
    }
  }

  return lines.join('\n');
}

export const JobDetailView: React.FC<JobDetailViewProps> = ({
  jobId,
  fromTab = 'radar',
  onBack,
  onApplyJob,
  onApplicationsChanged,
  onNavigateConnections,
  refreshSignal = 0,
}) => {
  const [detail, setDetail] = useState<JobDetailResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hasGoogleDrive, setHasGoogleDrive] = useState(false);

  const [notesDraft, setNotesDraft] = useState('');
  const [isSavingStatus, setIsSavingStatus] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [isCreatingWorkspace, setIsCreatingWorkspace] = useState(false);
  const [isReranking, setIsReranking] = useState(false);
  const [isDraftingPitch, setIsDraftingPitch] = useState(false);
  const [pitchData, setPitchData] = useState<TailoredPitchResponse | null>(null);
  const [pitchError, setPitchError] = useState<string | null>(null);
  const [copiedPitch, setCopiedPitch] = useState(false);
  const [copiedReport, setCopiedReport] = useState(false);

  const fetchDetail = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [res, accounts] = await Promise.all([
        api.getJobDetail(jobId),
        api.getStorageAccounts().catch(() => []),
      ]);
      setDetail(res);
      setNotesDraft(res.application?.notes || '');
      setHasGoogleDrive(
        Array.isArray(accounts) && accounts.some((a) => a.provider === 'google_drive'),
      );
    } catch (err: any) {
      setLoadError(err?.message || 'Failed to load job details.');
    } finally {
      setIsLoading(false);
    }
  }, [jobId]);

  useEffect(() => {
    setPitchData(null);
    setPitchError(null);
    setStatusNotice(null);
    setActionError(null);
    fetchDetail();
  }, [fetchDetail, refreshSignal]);

  const showTempNotice = (msg: string) => {
    setStatusNotice(msg);
    setTimeout(() => setStatusNotice(null), 2500);
  };

  const handleStatusChange = async (nextStatus: ApplicationStatus) => {
    if (!detail) return;
    setIsSavingStatus(true);
    setActionError(null);
    try {
      const updated = detail.application
        ? await api.updateApplication(detail.application.id, {
            status: nextStatus,
            appliedAt:
              nextStatus === 'APPLIED' && !detail.application.appliedAt
                ? new Date().toISOString()
                : undefined,
          })
        : await api.trackApplication({
            jobId: detail.job.id,
            status: nextStatus,
            appliedAt: nextStatus === 'APPLIED' ? new Date().toISOString() : undefined,
          });
      setDetail((prev) => (prev ? { ...prev, application: updated } : prev));
      onApplicationsChanged?.();
      showTempNotice(`Marked as ${nextStatus.toLowerCase()}.`);
    } catch (err: any) {
      setActionError(err?.message || 'Could not update application status.');
    } finally {
      setIsSavingStatus(false);
    }
  };

  const handleToggleBookmark = async () => {
    if (!detail) return;
    setIsSavingStatus(true);
    setActionError(null);
    try {
      if (detail.application?.status === 'SAVED') {
        await api.deleteApplication(detail.application.id);
        setDetail((prev) => (prev ? { ...prev, application: null } : prev));
        onApplicationsChanged?.();
        showTempNotice('Removed from saved jobs.');
      } else if (detail.application) {
        const updated = await api.updateApplication(detail.application.id, { status: 'SAVED' });
        setDetail((prev) => (prev ? { ...prev, application: updated } : prev));
        onApplicationsChanged?.();
        showTempNotice('Saved to Tracker.');
      } else {
        const created = await api.trackApplication({ jobId: detail.job.id, status: 'SAVED' });
        setDetail((prev) => (prev ? { ...prev, application: created } : prev));
        onApplicationsChanged?.();
        showTempNotice('Saved to Tracker.');
      }
    } catch (err: any) {
      setActionError(err?.message || 'Failed to update saved state.');
    } finally {
      setIsSavingStatus(false);
    }
  };

  const handleSaveNotes = async () => {
    if (!detail) return;
    setIsSavingStatus(true);
    setActionError(null);
    try {
      const updated = detail.application
        ? await api.updateApplication(detail.application.id, { notes: notesDraft })
        : await api.trackApplication({
            jobId: detail.job.id,
            status: 'SAVED',
            notes: notesDraft,
          });
      setDetail((prev) => (prev ? { ...prev, application: updated } : prev));
      onApplicationsChanged?.();
      showTempNotice('Notes saved.');
    } catch (err: any) {
      setActionError(err?.message || 'Could not save notes.');
    } finally {
      setIsSavingStatus(false);
    }
  };

  const handleCreateDriveWorkspace = async () => {
    if (!detail) return;
    setIsCreatingWorkspace(true);
    setActionError(null);
    try {
      const workspace = await api.createJobWorkspace(detail.job.id);
      setDetail((prev) => (prev ? { ...prev, workspace } : prev));
      showTempNotice('Google Drive workspace saved.');
    } catch (err: any) {
      setActionError(err?.message || 'Failed to create Google Drive dossier.');
    } finally {
      setIsCreatingWorkspace(false);
    }
  };

  const handleRerankJob = async () => {
    if (!detail) return;
    setIsReranking(true);
    setActionError(null);
    try {
      const refreshed = await api.rerankJob(detail.job.id);
      setDetail(refreshed);
      showTempNotice('Fit analysis refreshed.');
    } catch (err: any) {
      setActionError(err?.message || 'Failed to re-evaluate job fit.');
    } finally {
      setIsReranking(false);
    }
  };

  const handleDownloadBrief = () => {
    if (!detail) return;
    const content = buildBriefMarkdown(detail);
    const blob = new Blob([content], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${detail.job.company.replace(/\s+/g, '_')}-${detail.job.title.replace(/\s+/g, '_').slice(0, 32)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDraftPitch = async () => {
    if (!detail) return;
    setIsDraftingPitch(true);
    setPitchError(null);
    try {
      const result = await api.tailorPitch(detail.job.id);
      setPitchData(result);
    } catch (err: any) {
      setPitchError(err?.message || 'Failed to draft tailored pitch.');
    } finally {
      setIsDraftingPitch(false);
    }
  };

  const backLabel =
    fromTab === 'tracker'
      ? 'Back to Tracker'
      : fromTab === 'outreach'
        ? 'Back to Outreach'
        : 'Back to Jobs';

  if (isLoading) {
    return (
      <div style={{ maxWidth: 1180, margin: '0 auto', padding: '32px 24px 80px' }}>
        <button
          type="button"
          onClick={onBack}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            background: 'none',
            border: 'none',
            color: 'var(--text-dim)',
            fontSize: '0.88rem',
            fontWeight: 600,
            cursor: 'pointer',
            padding: 0,
            marginBottom: 20,
          }}
        >
          <ArrowLeft size={16} />
          <span>{backLabel}</span>
        </button>
        <Card>
          <CardContent style={{ padding: 48, textAlign: 'center', color: 'var(--text-dim)' }}>
            <RefreshCw size={22} className="animate-spin" style={{ margin: '0 auto 10px' }} />
            <div>Loading job details...</div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (loadError || !detail) {
    return (
      <div style={{ maxWidth: 1180, margin: '0 auto', padding: '32px 24px 80px' }}>
        <button
          type="button"
          onClick={onBack}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            background: 'none',
            border: 'none',
            color: 'var(--text-dim)',
            fontSize: '0.88rem',
            fontWeight: 600,
            cursor: 'pointer',
            padding: 0,
            marginBottom: 20,
          }}
        >
          <ArrowLeft size={16} />
          <span>{backLabel}</span>
        </button>
        <div
          role="alert"
          style={{
            padding: 20,
            borderRadius: 10,
            border: '1px solid rgba(239, 68, 68, 0.3)',
            backgroundColor: 'rgba(239, 68, 68, 0.08)',
            color: '#ef4444',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <AlertCircle size={18} />
            <span>{loadError || 'Job listing could not be loaded.'}</span>
          </div>
          <Button variant="secondary" size="sm" onClick={fetchDetail}>
            Retry
          </Button>
        </div>
      </div>
    );
  }

  const { job, ranking, application, workspace } = detail;
  const applyHref = job.applyUrl || job.canonicalUrl;
  const hasSafeApplyUrl = isSafeHttpUrl(applyHref);
  const currentStatus = application?.status ?? null;
  const isAppliedOrFurther =
    currentStatus === 'APPLIED' ||
    currentStatus === 'INTERVIEWING' ||
    currentStatus === 'OFFERED' ||
    currentStatus === 'REJECTED';
  const scorePct = ranking ? Math.round(ranking.score * 100) : null;
  const driveFolderUrl = workspace?.webViewUrl || workspace?.files?.[0]?.url || null;

  return (
    <div style={{ maxWidth: 1180, margin: '0 auto', padding: '28px 24px 80px' }}>
      {/* Breadcrumb Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          marginBottom: 18,
          flexWrap: 'wrap',
        }}
      >
        <button
          type="button"
          onClick={onBack}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            background: 'none',
            border: 'none',
            color: 'var(--text-dim)',
            fontSize: '0.88rem',
            fontWeight: 600,
            cursor: 'pointer',
            padding: 0,
          }}
        >
          <ArrowLeft size={16} />
          <span>{backLabel}</span>
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {currentStatus && (
            <Badge
              variant={
                currentStatus === 'APPLIED' || currentStatus === 'OFFERED' ? 'green' : 'blue'
              }
            >
              Status: {currentStatus}
            </Badge>
          )}
          {scorePct !== null && (
            <Badge variant={scorePct >= 80 ? 'green' : scorePct >= 60 ? 'blue' : 'subtle'}>
              {scorePct}% Match
            </Badge>
          )}
          {ranking?.verdict && <Badge variant="purple">{ranking.verdict}</Badge>}
        </div>
      </div>

      {/* Editorial Header */}
      <Card style={{ marginBottom: 24 }}>
        <CardContent style={{ padding: '24px 26px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: 18,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 16 }}>
              <div
                style={{
                  width: 52,
                  height: 52,
                  borderRadius: 12,
                  backgroundColor: 'var(--accent-button-bg, #4f46e5)',
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 800,
                  fontSize: '1.3rem',
                  flexShrink: 0,
                }}
              >
                {(job.company || 'J').charAt(0).toUpperCase()}
              </div>
              <div>
                <div
                  style={{
                    fontSize: '0.88rem',
                    fontWeight: 700,
                    color: 'var(--text-dim)',
                    marginBottom: 4,
                  }}
                >
                  {cleanTypography(job.company)}
                </div>
                <h1
                  style={{
                    fontFamily: "'Outfit', sans-serif",
                    fontSize: '1.65rem',
                    fontWeight: 800,
                    letterSpacing: '-0.02em',
                    color: 'var(--text-main)',
                    margin: 0,
                    lineHeight: 1.2,
                  }}
                >
                  {cleanTypography(job.title)}
                </h1>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    flexWrap: 'wrap',
                    marginTop: 10,
                    fontSize: '0.84rem',
                    color: 'var(--text-dim)',
                  }}
                >
                  {job.location && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <MapPin size={14} />
                      {cleanTypography(job.location)}
                    </span>
                  )}
                  {job.workMode && (
                    <Badge variant="subtle" style={{ textTransform: 'capitalize' }}>
                      {job.workMode}
                    </Badge>
                  )}
                  {job.seniority && (
                    <Badge variant="subtle" style={{ textTransform: 'capitalize' }}>
                      {job.seniority}
                    </Badge>
                  )}
                  {job.rawSalary && (
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        color: 'var(--text-main)',
                        fontWeight: 600,
                      }}
                    >
                      <DollarSign size={14} />
                      {job.rawSalary}
                    </span>
                  )}
                  {job.sourceId && (
                    <span
                      style={{ textTransform: 'uppercase', fontSize: '0.74rem', fontWeight: 600 }}
                    >
                      via {job.sourceId}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {actionError && (
        <div
          role="alert"
          style={{
            marginBottom: 16,
            padding: '10px 14px',
            borderRadius: 8,
            backgroundColor: 'rgba(239, 68, 68, 0.08)',
            border: '1px solid rgba(239, 68, 68, 0.25)',
            color: '#ef4444',
            fontSize: '0.84rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            style={{
              background: 'none',
              border: 'none',
              color: 'inherit',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Dismiss
          </button>
        </div>
      )}

      {statusNotice && (
        <div
          role="status"
          style={{
            marginBottom: 16,
            padding: '10px 14px',
            borderRadius: 8,
            backgroundColor: 'rgba(16, 185, 129, 0.1)',
            border: '1px solid rgba(16, 185, 129, 0.25)',
            color: '#059669',
            fontSize: '0.84rem',
            fontWeight: 600,
          }}
        >
          {statusNotice}
        </div>
      )}

      {/* Main 2-Column Editorial Grid */}
      <div className="job-detail-layout">
        {/* Left Main Content */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {/* Fit Rationale & Skills Breakdown */}
          <Card>
            <CardHeader
              style={{
                display: 'flex',
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <CardTitle as="h2">Why this fits your profile</CardTitle>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={isReranking}
                onClick={handleRerankJob}
              >
                <RefreshCw size={13} className={isReranking ? 'animate-spin' : undefined} />
                <span>
                  {isReranking ? 'Evaluating...' : ranking ? 'Re-evaluate Fit' : 'Evaluate Fit'}
                </span>
              </Button>
            </CardHeader>
            {ranking ? (
              <CardContent style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <p
                  style={{
                    margin: 0,
                    fontSize: '0.92rem',
                    lineHeight: 1.65,
                    color: 'var(--text-main)',
                  }}
                >
                  {cleanTypography(
                    ranking.explanation || 'No explanation recorded for this ranking.',
                  )}
                </p>

                {ranking.breakdown && (
                  <div
                    style={{
                      padding: '12px 14px',
                      borderRadius: 8,
                      backgroundColor: 'var(--bg-card-subtle)',
                      border: '1px solid var(--border-subtle)',
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                      gap: 10,
                      fontSize: '0.8rem',
                    }}
                  >
                    <div>
                      <span style={{ color: 'var(--text-dim)' }}>
                        Experience ({Math.round(ranking.breakdown.appliedWeights.experience * 100)}
                        %):
                      </span>{' '}
                      <strong>{Math.round(ranking.breakdown.experienceScore * 100)}%</strong>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-dim)' }}>
                        Skills ({Math.round(ranking.breakdown.appliedWeights.skills * 100)}%):
                      </span>{' '}
                      <strong>{Math.round(ranking.breakdown.skillsScore * 100)}%</strong>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-dim)' }}>
                        Title ({Math.round(ranking.breakdown.appliedWeights.title * 100)}%):
                      </span>{' '}
                      <strong>{Math.round(ranking.breakdown.titleScore * 100)}%</strong>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-dim)' }}>
                        Work Mode ({Math.round(ranking.breakdown.appliedWeights.workMode * 100)}%):
                      </span>{' '}
                      <strong>{Math.round(ranking.breakdown.workModeScore * 100)}%</strong>
                    </div>
                    <div>
                      <span style={{ color: 'var(--text-dim)' }}>
                        Compensation (
                        {Math.round(ranking.breakdown.appliedWeights.compensation * 100)}%):
                      </span>{' '}
                      <strong>{Math.round(ranking.breakdown.compensationScore * 100)}%</strong>
                    </div>
                  </div>
                )}

                {(ranking.matchedSkills.length > 0 || ranking.missingSkills.length > 0) && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {ranking.matchedSkills.map((skill) => (
                      <Badge key={skill} variant="green">
                        <CheckCircle2 size={12} /> {skill}
                      </Badge>
                    ))}
                    {ranking.missingSkills.map((gap) => (
                      <Badge key={gap} variant="subtle">
                        <AlertCircle size={12} /> {gap}
                      </Badge>
                    ))}
                  </div>
                )}
              </CardContent>
            ) : (
              <CardContent>
                <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-dim)' }}>
                  No fit evaluation recorded yet. Run an evaluation against your current profile and
                  preferences.
                </p>
              </CardContent>
            )}
          </Card>

          {/* Full Role Overview / Description */}
          <Card>
            <CardHeader>
              <CardTitle as="h2">Role Description</CardTitle>
            </CardHeader>
            <CardContent>
              {job.description ? (
                <div
                  style={{
                    fontSize: '0.92rem',
                    lineHeight: 1.7,
                    color: 'var(--text-main)',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                  }}
                >
                  {cleanTypography(job.description)}
                </div>
              ) : (
                <p style={{ margin: 0, color: 'var(--text-dim)', fontSize: '0.88rem' }}>
                  No description was supplied by the source feed.
                </p>
              )}
            </CardContent>
          </Card>

          {/* Career Strategy Report (when available) */}
          {(ranking?.reportMarkdown ||
            (ranking?.reportWebViewUrl && isSafeHttpUrl(ranking.reportWebViewUrl))) && (
            <Card>
              <CardHeader
                style={{
                  display: 'flex',
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <FileText size={17} color="var(--accent-primary)" />
                  <CardTitle as="h2">Evaluation & Strategy Report</CardTitle>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {ranking?.reportMarkdown && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        navigator.clipboard.writeText(ranking.reportMarkdown || '');
                        setCopiedReport(true);
                        setTimeout(() => setCopiedReport(false), 2000);
                      }}
                    >
                      <Copy size={13} />
                      <span>{copiedReport ? 'Copied' : 'Copy'}</span>
                    </Button>
                  )}
                  {ranking?.reportWebViewUrl && isSafeHttpUrl(ranking.reportWebViewUrl) && (
                    <a
                      href={ranking.reportWebViewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ textDecoration: 'none' }}
                    >
                      <Button variant="secondary" size="sm">
                        <ExternalLink size={13} />
                        <span>Open Report in Drive</span>
                      </Button>
                    </a>
                  )}
                </div>
              </CardHeader>
              {ranking?.reportMarkdown && (
                <CardContent>
                  <pre
                    style={{
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word',
                      fontFamily: 'inherit',
                      fontSize: '0.86rem',
                      lineHeight: 1.65,
                      color: 'var(--text-main)',
                      margin: 0,
                      padding: 14,
                      borderRadius: 8,
                      backgroundColor: 'var(--bg-card-subtle)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    {ranking.reportMarkdown}
                  </pre>
                </CardContent>
              )}
            </Card>
          )}

          {/* On-Demand Application Pitch */}
          <Card>
            <CardHeader
              style={{
                display: 'flex',
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 10,
              }}
            >
              <CardTitle as="h2">Application Pitch</CardTitle>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleDraftPitch}
                disabled={isDraftingPitch}
              >
                {isDraftingPitch
                  ? 'Drafting...'
                  : pitchData
                    ? 'Regenerate pitch'
                    : 'Draft tailored pitch'}
              </Button>
            </CardHeader>
            <CardContent>
              {pitchError && (
                <div
                  role="alert"
                  style={{ fontSize: '0.84rem', color: '#ef4444', marginBottom: 10 }}
                >
                  {pitchError}
                </div>
              )}

              {pitchData ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <p
                    style={{
                      margin: 0,
                      fontSize: '0.9rem',
                      lineHeight: 1.65,
                      color: 'var(--text-main)',
                      whiteSpace: 'pre-wrap',
                    }}
                  >
                    {pitchData.pitchMarkdown}
                  </p>
                  {pitchData.keyStrengths?.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {pitchData.keyStrengths.map((s) => (
                        <Badge key={s} variant="subtle">
                          {s}
                        </Badge>
                      ))}
                    </div>
                  )}
                  <div>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        navigator.clipboard.writeText(pitchData.pitchMarkdown);
                        setCopiedPitch(true);
                        setTimeout(() => setCopiedPitch(false), 2000);
                      }}
                    >
                      <Copy size={13} />
                      <span>{copiedPitch ? 'Copied' : 'Copy Pitch'}</span>
                    </Button>
                  </div>
                </div>
              ) : (
                <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-dim)' }}>
                  Generate a concise, tailored outreach pitch aligned with this role and your
                  profile.
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Sticky Right Rail */}
        <aside className="job-detail-rail">
          {/* Primary Apply & Pipeline Status Card */}
          <Card>
            <CardHeader>
              <CardTitle as="h2">Application</CardTitle>
            </CardHeader>
            <CardContent style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {hasSafeApplyUrl ? (
                <Button
                  type="button"
                  onClick={() => onApplyJob(job)}
                  style={{ width: '100%', justifyContent: 'center', fontWeight: 700 }}
                >
                  <ExternalLink size={15} />
                  <span>
                    {isAppliedOrFurther
                      ? 'Open Listing Again'
                      : currentStatus === 'VIEWED'
                        ? 'Apply Externally (Viewed)'
                        : 'Apply Externally'}
                  </span>
                </Button>
              ) : (
                <div style={{ fontSize: '0.82rem', color: 'var(--text-dim)' }}>
                  No valid external application URL is available for this listing.
                </div>
              )}

              <div style={{ display: 'flex', gap: 8 }}>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={isSavingStatus}
                  onClick={handleToggleBookmark}
                  style={{ flex: 1, justifyContent: 'center' }}
                >
                  <Bookmark size={14} fill={currentStatus === 'SAVED' ? 'currentColor' : 'none'} />
                  <span>{currentStatus === 'SAVED' ? 'Saved' : 'Save'}</span>
                </Button>
              </div>

              <div>
                <label
                  htmlFor="job-detail-status"
                  style={{
                    display: 'block',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    color: 'var(--text-dim)',
                    marginBottom: 6,
                  }}
                >
                  Pipeline Stage
                </label>
                <select
                  id="job-detail-status"
                  value={currentStatus || ''}
                  disabled={isSavingStatus}
                  onChange={(e) => {
                    if (e.target.value) {
                      handleStatusChange(e.target.value as ApplicationStatus);
                    }
                  }}
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: '1px solid var(--border-subtle)',
                    backgroundColor: 'var(--bg-page)',
                    color: 'var(--text-main)',
                    fontSize: '0.86rem',
                    fontWeight: 600,
                  }}
                >
                  <option value="" disabled>
                    Not tracked yet
                  </option>
                  {PIPELINE_STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="job-detail-notes"
                  style={{
                    display: 'block',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    color: 'var(--text-dim)',
                    marginBottom: 6,
                  }}
                >
                  Notes
                </label>
                <textarea
                  id="job-detail-notes"
                  rows={3}
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  placeholder="Recruiter details, compensation notes, referral contacts..."
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: '1px solid var(--border-subtle)',
                    backgroundColor: 'var(--bg-page)',
                    color: 'var(--text-main)',
                    fontSize: '0.84rem',
                    resize: 'vertical',
                    boxSizing: 'border-box',
                  }}
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={isSavingStatus}
                  onClick={handleSaveNotes}
                  style={{ marginTop: 8, width: '100%', justifyContent: 'center' }}
                >
                  Save Notes
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Google Drive Dossier / Markdown Brief Export Card */}
          <Card>
            <CardHeader>
              <CardTitle as="h2">Dossier & Brief</CardTitle>
            </CardHeader>
            <CardContent style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {hasGoogleDrive ? (
                <>
                  {workspace?.storageProvider === 'google_drive' &&
                  driveFolderUrl &&
                  isSafeHttpUrl(driveFolderUrl) ? (
                    <a
                      href={driveFolderUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ textDecoration: 'none' }}
                    >
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        style={{ width: '100%', justifyContent: 'center' }}
                      >
                        <ExternalLink size={14} />
                        <span>Open Drive Folder</span>
                      </Button>
                    </a>
                  ) : null}
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={isCreatingWorkspace}
                    onClick={handleCreateDriveWorkspace}
                    style={{ width: '100%', justifyContent: 'center' }}
                  >
                    <FolderPlus size={14} />
                    <span>
                      {isCreatingWorkspace
                        ? 'Saving to Drive...'
                        : workspace?.storageProvider === 'google_drive'
                          ? 'Update Drive Dossier'
                          : 'Save Dossier to Google Drive'}
                    </span>
                  </Button>
                </>
              ) : (
                <>
                  <p
                    style={{
                      margin: 0,
                      fontSize: '0.8rem',
                      color: 'var(--text-dim)',
                      lineHeight: 1.45,
                    }}
                  >
                    Connect Google Drive to sync job dossiers directly into your Drive folder.
                  </p>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={onNavigateConnections}
                    style={{ width: '100%', justifyContent: 'center' }}
                  >
                    Connect Google Drive
                  </Button>
                </>
              )}

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleDownloadBrief}
                style={{ width: '100%', justifyContent: 'center' }}
              >
                <Download size={14} />
                <span>Download Brief (.md)</span>
              </Button>
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
};
