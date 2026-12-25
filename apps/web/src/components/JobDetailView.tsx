import React, { useState, useEffect, useCallback } from 'react';
import { ArrowLeft, CheckCircle2, AlertCircle, MapPin, DollarSign, RefreshCw } from 'lucide-react';
import {
  isSafeHttpUrl,
  type ApplicationStatus,
  type JobDetailResponse,
  type JobNoteRecord,
  type JobRecord,
  type JobTranslationResponse,
  type TailoredCoverLetterResponse,
  type TailoredPitchResponse,
  type TailoredResumeResponse,
} from '@runglane/shared-types';
import { api } from '../api/client';
import { formatScoreOutOfTen, getScoreBadgeVariant } from '../utils/score';
import { cleanTypography } from '../utils/typography';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { Card, CardContent } from './ui/card';
import { CollapsibleSectionCard } from './job-detail/CollapsibleSectionCard';
import { APPLICATION_STATUS_OPTIONS, JobDetailRail } from './job-detail/JobDetailRail';
import { JobReportSection } from './job-detail/JobReportSection';
import { TailoredMaterialsCard } from './job-detail/TailoredMaterialsCard';
import { FeasibilityBadge } from './job-detail/FeasibilityBadge';

function triggerPdfDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

interface JobDetailViewProps {
  jobId: string;
  fromTab?: 'radar' | 'tracker' | 'outreach';
  onBack: () => void;
  onApplyJob: (job: JobRecord) => Promise<void> | void;
  onApplicationsChanged?: () => void;
  onNavigateConnections?: () => void;
  refreshSignal?: number;
}

export const JobDetailView: React.FC<JobDetailViewProps> = ({
  jobId,
  fromTab = 'radar',
  onBack,
  onApplyJob,
  onApplicationsChanged,
  refreshSignal = 0,
}) => {
  const [detail, setDetail] = useState<JobDetailResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [notes, setNotes] = useState<JobNoteRecord[]>([]);
  const [notesDraft, setNotesDraft] = useState('');
  const [isSavingStatus, setIsSavingStatus] = useState(false);
  const [isSavingNote, setIsSavingNote] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [translationData, setTranslationData] = useState<JobTranslationResponse | null>(null);
  const [showingTranslation, setShowingTranslation] = useState(false);
  const [isTranslating, setIsTranslating] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);

  const [isReranking, setIsReranking] = useState(false);
  const [isGeneratingReport, setIsGeneratingReport] = useState(false);
  const [isDraftingPitch, setIsDraftingPitch] = useState(false);
  const [pitchData, setPitchData] = useState<TailoredPitchResponse | null>(null);
  const [pitchError, setPitchError] = useState<string | null>(null);

  const [coverLetterData, setCoverLetterData] = useState<TailoredCoverLetterResponse | null>(null);
  const [isGeneratingCoverLetter, setIsGeneratingCoverLetter] = useState(false);
  const [isDownloadingCoverLetterPdf, setIsDownloadingCoverLetterPdf] = useState(false);
  const [coverLetterError, setCoverLetterError] = useState<string | null>(null);

  const [resumeData, setResumeData] = useState<TailoredResumeResponse | null>(null);
  const [isGeneratingResume, setIsGeneratingResume] = useState(false);
  const [isDownloadingResumePdf, setIsDownloadingResumePdf] = useState(false);
  const [resumeError, setResumeError] = useState<string | null>(null);

  const [openSections, setOpenSections] = useState({
    fitSummary: true,
    strategyReport: false,
    description: false,
    materials: false,
  });

  const toggleSection = (key: keyof typeof openSections) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const fetchDetail = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await api.getJobDetail(jobId);
      setDetail(res);
      setNotes(res.notes ?? res.application?.notesList ?? []);
      setTranslationData(res.cachedTranslation ?? null);
      setCoverLetterData(res.tailoredDocuments?.coverLetter ?? null);
      setResumeData(res.tailoredDocuments?.tailoredResume ?? null);
    } catch (err: any) {
      setLoadError(err?.message || 'Failed to load job details.');
    } finally {
      setIsLoading(false);
    }
  }, [jobId]);

  useEffect(() => {
    setPitchData(null);
    setPitchError(null);
    setCoverLetterData(null);
    setCoverLetterError(null);
    setResumeData(null);
    setResumeError(null);
    setTranslationData(null);
    setShowingTranslation(false);
    setTranslateError(null);
    setNotes([]);
    setNotesDraft('');
    setStatusNotice(null);
    setActionError(null);
    setOpenSections({
      fitSummary: true,
      strategyReport: false,
      description: false,
      materials: false,
    });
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
        await api.removeBookmark(detail.application.id);
        setDetail((prev) =>
          prev?.application
            ? { ...prev, application: { ...prev.application, status: 'VIEWED' } }
            : prev,
        );
        onApplicationsChanged?.();
        showTempNotice('Removed from saved jobs.');
      } else if (!detail.application || detail.application.status === 'VIEWED') {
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

  const handleCreateNote = async () => {
    if (!detail) return;
    const trimmed = notesDraft.trim();
    if (!trimmed) return;
    setIsSavingNote(true);
    setActionError(null);
    try {
      const created = await api.createJobNote(detail.job.id, { content: trimmed });
      setNotes((prev) => [created, ...prev]);
      setNotesDraft('');
      onApplicationsChanged?.();
      showTempNotice('Note saved.');
    } catch (err: any) {
      setActionError(err?.message || 'Could not save note.');
    } finally {
      setIsSavingNote(false);
    }
  };

  const handleUpdateNote = async (noteId: string, content: string) => {
    if (!detail) return;
    setIsSavingNote(true);
    setActionError(null);
    try {
      const updated = await api.updateJobNote(detail.job.id, noteId, { content });
      setNotes((prev) => prev.map((n) => (n.id === noteId ? updated : n)));
      onApplicationsChanged?.();
      showTempNotice('Note updated.');
    } catch (err: any) {
      setActionError(err?.message || 'Could not update note.');
    } finally {
      setIsSavingNote(false);
    }
  };

  const handleDeleteNote = async (noteId: string) => {
    if (!detail) return;
    setIsSavingNote(true);
    setActionError(null);
    try {
      await api.deleteJobNote(detail.job.id, noteId);
      setNotes((prev) => prev.filter((n) => n.id !== noteId));
      onApplicationsChanged?.();
      showTempNotice('Note deleted.');
    } catch (err: any) {
      setActionError(err?.message || 'Could not delete note.');
    } finally {
      setIsSavingNote(false);
    }
  };

  const handleToggleTranslation = async () => {
    if (!detail) return;
    if (showingTranslation) {
      setShowingTranslation(false);
      return;
    }
    if (translationData) {
      setShowingTranslation(true);
      return;
    }

    setIsTranslating(true);
    setTranslateError(null);
    try {
      const translated = await api.translateJob(detail.job.id, 'en');
      setTranslationData(translated);
      setShowingTranslation(true);
    } catch (err: any) {
      setTranslateError(err?.message || 'Could not translate role description.');
    } finally {
      setIsTranslating(false);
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

  const handleGenerateReport = async () => {
    if (!detail) return;
    setIsGeneratingReport(true);
    setActionError(null);
    try {
      const refreshed = await api.generateJobReport(detail.job.id);
      setDetail(refreshed);
      setOpenSections((prev) => ({ ...prev, strategyReport: true }));
      showTempNotice('Fit report generated.');
    } catch (err: any) {
      setActionError(err?.message || 'Failed to generate fit report.');
    } finally {
      setIsGeneratingReport(false);
    }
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

  const handleGenerateCoverLetter = async (regenerate = false) => {
    if (!detail) return;
    setIsGeneratingCoverLetter(true);
    setCoverLetterError(null);
    try {
      const result = await api.generateCoverLetter(detail.job.id, { regenerate });
      setCoverLetterData(result);
    } catch (err: any) {
      setCoverLetterError(err?.message || 'Failed to generate cover letter.');
    } finally {
      setIsGeneratingCoverLetter(false);
    }
  };

  const handleDownloadCoverLetterPdf = async () => {
    if (!detail) return;
    setIsDownloadingCoverLetterPdf(true);
    setCoverLetterError(null);
    try {
      const { blob, fileName } = await api.downloadCoverLetterPdf(detail.job.id);
      triggerPdfDownload(blob, fileName);
    } catch (err: any) {
      setCoverLetterError(err?.message || 'Failed to download cover letter PDF.');
    } finally {
      setIsDownloadingCoverLetterPdf(false);
    }
  };

  const handleGenerateResume = async (regenerate = false) => {
    if (!detail) return;
    setIsGeneratingResume(true);
    setResumeError(null);
    try {
      const result = await api.generateTailoredResume(detail.job.id, { regenerate });
      setResumeData(result);
    } catch (err: any) {
      setResumeError(err?.message || 'Failed to generate tailored resume.');
    } finally {
      setIsGeneratingResume(false);
    }
  };

  const handleDownloadResumePdf = async () => {
    if (!detail) return;
    setIsDownloadingResumePdf(true);
    setResumeError(null);
    try {
      const { blob, fileName } = await api.downloadTailoredResumePdf(detail.job.id);
      triggerPdfDownload(blob, fileName);
    } catch (err: any) {
      setResumeError(err?.message || 'Failed to download tailored resume PDF.');
    } finally {
      setIsDownloadingResumePdf(false);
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
            color: 'var(--status-red-text)',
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

  const { job, ranking, application } = detail;
  const isBaselineScore = Boolean(ranking?.rankingVersion?.startsWith('baseline-'));
  const rerankButtonLabel = isReranking
    ? 'Evaluating...'
    : isBaselineScore
      ? 'Run AI Evaluation'
      : ranking
        ? 'Re-evaluate Fit'
        : 'Evaluate Fit';
  const applyHref = job.applyUrl || job.canonicalUrl;
  const hasSafeApplyUrl = isSafeHttpUrl(applyHref);
  const currentStatus = application?.status ?? null;
  const isAppliedOrFurther =
    currentStatus === 'APPLIED' ||
    currentStatus === 'INTERVIEWING' ||
    currentStatus === 'OFFERED' ||
    currentStatus === 'REJECTED';
  const currentStatusLabel = currentStatus
    ? APPLICATION_STATUS_OPTIONS.find((opt) => opt.value === currentStatus)?.label || currentStatus
    : null;
  const displayedDescription =
    showingTranslation && translationData ? translationData.translatedDescription : job.description;

  const scoreOutOfTen = ranking ? formatScoreOutOfTen(ranking.score) : null;
  const scoreBadgeVariant = ranking ? getScoreBadgeVariant(ranking.score) : 'subtle';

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
              Status: {currentStatusLabel}
            </Badge>
          )}
          {scoreOutOfTen !== null && (
            <Badge variant={scoreBadgeVariant}>{scoreOutOfTen} / 10 Fit</Badge>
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
                  {ranking?.feasibility?.sponsorship && (
                    <FeasibilityBadge sponsorship={ranking.feasibility.sponsorship} />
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
            color: 'var(--status-red-text)',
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
          <CollapsibleSectionCard
            title="Why this fits your profile"
            isOpen={openSections.fitSummary}
            onToggle={() => toggleSection('fitSummary')}
            headerBadge={
              scoreOutOfTen !== null ? (
                <Badge variant={scoreBadgeVariant}>{scoreOutOfTen} / 10</Badge>
              ) : undefined
            }
            headerActions={
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={isReranking}
                onClick={() => {
                  setOpenSections((prev) => ({ ...prev, fitSummary: true }));
                  void handleRerankJob();
                }}
              >
                <RefreshCw size={13} className={isReranking ? 'animate-spin' : undefined} />
                <span>{rerankButtonLabel}</span>
              </Button>
            }
          >
            {ranking ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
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

                {ranking.feasibility && (
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: 8,
                      border: '1px solid var(--border-subtle)',
                      backgroundColor: 'var(--bg-card-subtle)',
                      fontSize: '0.82rem',
                      color: 'var(--text-dim)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    <div>
                      <strong style={{ color: 'var(--text-main)' }}>Location:</strong>{' '}
                      {ranking.feasibility.location.detail}
                      {ranking.feasibility.locationPenalty > 0 &&
                        ` (-${Math.round(ranking.feasibility.locationPenalty * 100)}%)`}
                    </div>
                    <div>
                      <strong style={{ color: 'var(--text-main)' }}>Visa Sponsorship:</strong>{' '}
                      {ranking.feasibility.sponsorship.detail}
                      {ranking.feasibility.sponsorshipPenalty > 0 &&
                        ` (-${Math.round(ranking.feasibility.sponsorshipPenalty * 100)}%)`}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-dim)' }}>
                No fit evaluation recorded yet. Run an evaluation against your current profile and
                preferences.
              </p>
            )}
          </CollapsibleSectionCard>

          {/* Structured Fit & Strategy Report (when available or eligible on demand) */}
          {ranking?.reportData ? (
            <JobReportSection
              reportData={ranking.reportData}
              isOpen={openSections.strategyReport}
              onToggle={() => toggleSection('strategyReport')}
            />
          ) : (
            ranking &&
            ranking.score >= 0.6 && (
              <Card>
                <CardContent
                  style={{
                    padding: '16px 20px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ fontSize: '0.86rem', color: 'var(--text-dim)' }}>
                    Detailed fit &amp; strategy breakdown is generated on demand.
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={isGeneratingReport}
                    onClick={() => void handleGenerateReport()}
                  >
                    {isGeneratingReport ? 'Generating...' : 'Generate Fit Report'}
                  </Button>
                </CardContent>
              </Card>
            )
          )}

          {/* Full Role Overview / Description */}
          <CollapsibleSectionCard
            title="Role Description"
            isOpen={openSections.description}
            onToggle={() => toggleSection('description')}
            headerBadge={
              showingTranslation && translationData ? (
                <Badge variant="subtle">Translated</Badge>
              ) : undefined
            }
            headerActions={
              openSections.description && job.description ? (
                <button
                  type="button"
                  disabled={isTranslating}
                  onClick={() => void handleToggleTranslation()}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    color: 'var(--accent-primary, #4f46e5)',
                    cursor: isTranslating ? 'wait' : 'pointer',
                    opacity: isTranslating ? 0.65 : 1,
                  }}
                >
                  {isTranslating
                    ? 'Translating...'
                    : showingTranslation
                      ? 'Show original'
                      : 'Translate'}
                </button>
              ) : undefined
            }
          >
            {translateError && (
              <div
                role="alert"
                style={{ fontSize: '0.84rem', color: 'var(--status-red-text)', marginBottom: 10 }}
              >
                {translateError}
              </div>
            )}
            {displayedDescription ? (
              <div
                style={{
                  fontSize: '0.92rem',
                  lineHeight: 1.7,
                  color: 'var(--text-main)',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                }}
              >
                {cleanTypography(displayedDescription)}
              </div>
            ) : (
              <p style={{ margin: 0, color: 'var(--text-dim)', fontSize: '0.88rem' }}>
                No description was supplied by the source feed.
              </p>
            )}
          </CollapsibleSectionCard>

          {/* On-Demand Pitch, Cover Letter & Role-Specific Resume */}
          <TailoredMaterialsCard
            isOpen={openSections.materials}
            onToggle={() => toggleSection('materials')}
            pitchData={pitchData}
            isDraftingPitch={isDraftingPitch}
            pitchError={pitchError}
            onDraftPitch={() => void handleDraftPitch()}
            coverLetterData={coverLetterData}
            isGeneratingCoverLetter={isGeneratingCoverLetter}
            isDownloadingCoverLetterPdf={isDownloadingCoverLetterPdf}
            coverLetterError={coverLetterError}
            onGenerateCoverLetter={(regenerate) => void handleGenerateCoverLetter(regenerate)}
            onDownloadCoverLetterPdf={() => void handleDownloadCoverLetterPdf()}
            resumeData={resumeData}
            isGeneratingResume={isGeneratingResume}
            isDownloadingResumePdf={isDownloadingResumePdf}
            resumeError={resumeError}
            onGenerateResume={(regenerate) => void handleGenerateResume(regenerate)}
            onDownloadResumePdf={() => void handleDownloadResumePdf()}
          />
        </div>

        <JobDetailRail
          job={job}
          hasSafeApplyUrl={hasSafeApplyUrl}
          currentStatus={currentStatus}
          isAppliedOrFurther={isAppliedOrFurther}
          notes={notes}
          notesDraft={notesDraft}
          setNotesDraft={setNotesDraft}
          isSavingStatus={isSavingStatus}
          isSavingNote={isSavingNote}
          onApplyJob={onApplyJob}
          onToggleBookmark={handleToggleBookmark}
          onStatusChange={handleStatusChange}
          onCreateNote={handleCreateNote}
          onUpdateNote={handleUpdateNote}
          onDeleteNote={handleDeleteNote}
        />
      </div>
    </div>
  );
};
