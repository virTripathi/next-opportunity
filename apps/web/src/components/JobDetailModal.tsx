import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  MapPin,
  DollarSign,
  Heart,
  ExternalLink,
  Copy,
  Download,
  FileText,
  ChevronDown,
  ChevronUp,
  Target,
} from 'lucide-react';
import { isSafeHttpUrl, type RankingScoreBreakdown } from '@next-opportunity/shared-types';
import { useLanguage } from '../i18n/LanguageContext';
import { cleanTypography } from '../utils/typography';
import { api } from '../api/client';
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogContent,
  DialogFooter,
  DialogClose,
} from './ui/dialog';
import { Badge } from './ui/badge';
import { Button } from './ui/button';

export interface JobDetailItem {
  id: string;
  title: string;
  company: string;
  logoInitial?: string;
  logoBg?: string;
  location: string;
  workMode?: 'remote' | 'hybrid' | 'onsite' | string;
  workModeLabel?: string;
  seniority?: string;
  salary?: string;
  salaryRange?: string;
  salaryMin?: number;
  salaryMax?: number;
  matchScore?: number;
  postedTimeAgo?: string;
  aiRecommendation?: string;
  matchExplanation?: string;
  matchedSkills?: string[];
  missingSkills?: string[];
  description?: string;
  responsibilities?: string[];
  requirements?: string[];
  benefits?: string[];
  companyOverview?: string;
  applyUrl?: string;
  verdict?: 'APPLY' | 'PRIORITIZE' | 'SKIP' | string;
  suggestedFilename?: string;
  reportMarkdown?: string;
  reportWebViewUrl?: string;
  breakdown?: RankingScoreBreakdown | null;
}

interface JobDetailModalProps {
  job: JobDetailItem | null;
  isOpen: boolean;
  onClose: () => void;
  isSaved: boolean;
  onToggleSave: (id: string) => void;
  onApply: (job: JobDetailItem) => void;
  hasApplied: boolean;
}

export const JobDetailModal: React.FC<JobDetailModalProps> = ({
  job,
  isOpen,
  onClose,
  isSaved,
  onToggleSave,
  onApply,
  hasApplied,
}) => {
  const { t } = useLanguage();
  const [copiedReport, setCopiedReport] = useState(false);
  const [showFullReport, setShowFullReport] = useState(true);
  const [isDraftingPitch, setIsDraftingPitch] = useState(false);
  const [pitchError, setPitchError] = useState<string | null>(null);
  const [pitchData, setPitchData] = useState<{
    pitchMarkdown: string;
    keyStrengths: string[];
  } | null>(null);
  const [copiedPitch, setCopiedPitch] = useState(false);

  useEffect(() => {
    setPitchData(null);
    setPitchError(null);
    setCopiedPitch(false);
  }, [job?.id]);

  if (!isOpen || !job) return null;

  const handleDraftPitch = async () => {
    setIsDraftingPitch(true);
    setPitchError(null);
    try {
      const result = await api.tailorPitch(job.id);
      setPitchData(result);
    } catch (err: any) {
      setPitchError(err?.message || 'Failed to draft pitch.');
    } finally {
      setIsDraftingPitch(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      {/* Header */}
      <DialogHeader>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: 'var(--vira-radius-sm, 10px)',
              backgroundColor: job.logoBg,
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 800,
              fontSize: '1.3rem',
              boxShadow: 'var(--vira-shadow)',
              flexShrink: 0,
            }}
          >
            {job.logoInitial}
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-dim)' }}>
                {cleanTypography(job.company)}
              </span>
              {job.verdict && (
                <span
                  style={{
                    fontSize: '0.72rem',
                    fontWeight: 800,
                    padding: '2px 8px',
                    borderRadius: 6,
                    backgroundColor:
                      job.verdict === 'PRIORITIZE'
                        ? 'rgba(16, 185, 129, 0.15)'
                        : job.verdict === 'APPLY'
                          ? 'rgba(124, 58, 237, 0.15)'
                          : 'rgba(148, 163, 184, 0.15)',
                    color:
                      job.verdict === 'PRIORITIZE'
                        ? '#10b981'
                        : job.verdict === 'APPLY'
                          ? '#7c3aed'
                          : '#94a3b8',
                    border: `1px solid ${job.verdict === 'PRIORITIZE' ? 'rgba(16, 185, 129, 0.3)' : job.verdict === 'APPLY' ? 'rgba(124, 58, 237, 0.3)' : 'rgba(148, 163, 184, 0.3)'}`,
                    letterSpacing: '0.5px',
                  }}
                >
                  {job.verdict}
                </span>
              )}
              {job.seniority && <Badge variant="purple">{job.seniority}</Badge>}
              {job.workModeLabel && <Badge variant="blue">{job.workModeLabel}</Badge>}
            </div>
            <DialogTitle style={{ marginTop: 4 }}>{cleanTypography(job.title)}</DialogTitle>
          </div>
        </div>

        <DialogClose onClose={onClose} />
      </DialogHeader>

      {/* Body Content */}
      <DialogContent>
        {/* Quick Facts Banner */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: 12,
            padding: 14,
            borderRadius: 'var(--vira-radius-sm, 10px)',
            backgroundColor: 'var(--bg-card-subtle)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                padding: 8,
                borderRadius: 8,
                backgroundColor: 'rgba(16, 185, 129, 0.1)',
                color: '#10b981',
              }}
            >
              <DollarSign size={18} />
            </div>
            <div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)', fontWeight: 600 }}>
                COMPENSATION
              </div>
              <div style={{ fontWeight: 700, fontSize: '0.92rem', color: '#10b981' }}>
                {job.salaryRange || job.salary || 'Not specified'}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                padding: 8,
                borderRadius: 8,
                backgroundColor: 'rgba(59, 130, 246, 0.1)',
                color: '#3b82f6',
              }}
            >
              <MapPin size={18} />
            </div>
            <div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)', fontWeight: 600 }}>
                LOCATION
              </div>
              <div style={{ fontWeight: 600, fontSize: '0.88rem' }}>
                {cleanTypography(job.location)}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                padding: 8,
                borderRadius: 8,
                backgroundColor: 'rgba(99, 102, 241, 0.1)',
                color: 'var(--accent-primary)',
              }}
            >
              <Target size={18} />
            </div>
            <div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)', fontWeight: 600 }}>
                MATCH FIT
              </div>
              <div style={{ fontWeight: 700, fontSize: '0.92rem', color: 'var(--accent-primary)' }}>
                {job.matchScore}% Match
              </div>
            </div>
          </div>
        </div>

        {/* Match Summary Box */}
        <div
          style={{
            padding: 16,
            borderRadius: 'var(--vira-radius-sm, 8px)',
            border: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-card-subtle)',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              marginBottom: 8,
              color: 'var(--accent-primary)',
              fontWeight: 700,
              fontSize: '0.9rem',
            }}
          >
            <Target size={16} />
            {t.whyFitTitle}
          </div>
          <p style={{ fontSize: '0.88rem', color: 'var(--text-main)', lineHeight: 1.6 }}>
            {cleanTypography(job.matchExplanation || job.aiRecommendation || '')}
          </p>

          {job.breakdown && (
            <div
              style={{
                marginTop: 12,
                padding: '10px 12px',
                borderRadius: 8,
                backgroundColor: 'rgba(99, 102, 241, 0.06)',
                border: '1px solid rgba(99, 102, 241, 0.15)',
              }}
            >
              <div
                style={{
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  color: '#6366f1',
                  marginBottom: 6,
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                }}
              >
                Weighted Score Breakdown
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
                  gap: 6,
                  fontSize: '0.78rem',
                }}
              >
                <div>
                  <span style={{ color: 'var(--text-dim)' }}>
                    Experience ({(job.breakdown.appliedWeights.experience * 100).toFixed(0)}%):
                  </span>{' '}
                  <strong>{(job.breakdown.experienceScore * 100).toFixed(0)}%</strong>
                </div>
                <div>
                  <span style={{ color: 'var(--text-dim)' }}>
                    Skills ({(job.breakdown.appliedWeights.skills * 100).toFixed(0)}%):
                  </span>{' '}
                  <strong>{(job.breakdown.skillsScore * 100).toFixed(0)}%</strong>
                </div>
                <div>
                  <span style={{ color: 'var(--text-dim)' }}>
                    Title ({(job.breakdown.appliedWeights.title * 100).toFixed(0)}%):
                  </span>{' '}
                  <strong>{(job.breakdown.titleScore * 100).toFixed(0)}%</strong>
                </div>
                <div>
                  <span style={{ color: 'var(--text-dim)' }}>
                    Work Mode ({(job.breakdown.appliedWeights.workMode * 100).toFixed(0)}%):
                  </span>{' '}
                  <strong>{(job.breakdown.workModeScore * 100).toFixed(0)}%</strong>
                </div>
              </div>
            </div>
          )}

          <div style={{ marginTop: 12, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {job.matchedSkills?.map((skill) => (
              <Badge key={skill} variant="green">
                <CheckCircle2 size={12} /> {skill}
              </Badge>
            ))}
            {job.missingSkills?.map((gap) => (
              <Badge key={gap} variant="subtle">
                <AlertCircle size={12} /> {gap} (Growth potential)
              </Badge>
            ))}
          </div>
        </div>

        {/* Career Strategy Report */}
        {job.reportMarkdown && (
          <div
            style={{
              padding: 18,
              borderRadius: 'var(--vira-radius-sm, 12px)',
              border: '1px solid rgba(124, 58, 237, 0.3)',
              backgroundColor: 'rgba(124, 58, 237, 0.04)',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <FileText size={18} color="var(--vira-accent)" />
                <h4 style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--text-main)' }}>
                  Career Strategy & Evaluation Report
                </h4>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    navigator.clipboard.writeText(job.reportMarkdown || '');
                    setCopiedReport(true);
                    setTimeout(() => setCopiedReport(false), 2000);
                  }}
                  style={{ fontSize: '0.78rem' }}
                >
                  <Copy size={13} style={{ marginRight: 4 }} />
                  {copiedReport ? 'Copied!' : 'Copy (.md)'}
                </Button>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const blob = new Blob([job.reportMarkdown || ''], { type: 'text/markdown' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download =
                      job.suggestedFilename || `${job.company.replace(/\s+/g, '_')}_Strategy.md`;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  style={{ fontSize: '0.78rem' }}
                >
                  <Download size={13} style={{ marginRight: 4 }} />
                  Download (.md)
                </Button>

                {job.reportWebViewUrl && isSafeHttpUrl(job.reportWebViewUrl) && (
                  <a
                    href={job.reportWebViewUrl}
                    target="_blank"
                    rel="noreferrer"
                    style={{ textDecoration: 'none' }}
                  >
                    <Button variant="outline" size="sm" style={{ fontSize: '0.78rem' }}>
                      <ExternalLink size={13} style={{ marginRight: 4 }} />
                      Workspace
                    </Button>
                  </a>
                )}
              </div>
            </div>

            {job.suggestedFilename && (
              <div
                style={{
                  fontFamily: 'monospace',
                  fontSize: '0.8rem',
                  color: 'var(--accent-primary)',
                  backgroundColor: 'var(--bg-card-subtle)',
                  padding: '4px 10px',
                  borderRadius: 6,
                  alignSelf: 'flex-start',
                }}
              >
                {job.suggestedFilename}
              </div>
            )}

            <button
              onClick={() => setShowFullReport(!showFullReport)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                background: 'transparent',
                border: 'none',
                color: 'var(--text-dim)',
                fontSize: '0.82rem',
                cursor: 'pointer',
                padding: 0,
                alignSelf: 'flex-start',
              }}
            >
              <span>{showFullReport ? 'Collapse Report Preview' : 'Expand Full Report'}</span>
              {showFullReport ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>

            {showFullReport && (
              <div
                style={{
                  maxHeight: 320,
                  overflowY: 'auto',
                  backgroundColor: 'var(--bg-card)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 8,
                  padding: 16,
                }}
              >
                <pre
                  style={{
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                    fontFamily: 'inherit',
                    fontSize: '0.84rem',
                    lineHeight: 1.6,
                    color: 'var(--text-main)',
                    margin: 0,
                  }}
                >
                  {job.reportMarkdown}
                </pre>
              </div>
            )}
          </div>
        )}

        {/* Tailored Application Pitch (On-Demand) */}
        <div
          style={{
            padding: 14,
            borderRadius: 'var(--vira-radius-sm, 8px)',
            border: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-card-subtle)',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <span style={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--text-main)' }}>
              Application Pitch
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleDraftPitch}
              disabled={isDraftingPitch}
            >
              {isDraftingPitch ? 'Drafting...' : 'Draft tailored pitch'}
            </Button>
          </div>

          {pitchError && (
            <p style={{ marginTop: 8, fontSize: '0.82rem', color: '#ef4444' }}>{pitchError}</p>
          )}

          {pitchData && (
            <div style={{ marginTop: 12 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  marginBottom: 8,
                }}
              >
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {pitchData.keyStrengths?.map((strength, idx) => (
                    <Badge key={idx} variant="outline" style={{ fontSize: '0.72rem' }}>
                      {strength}
                    </Badge>
                  ))}
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    navigator.clipboard.writeText(pitchData.pitchMarkdown);
                    setCopiedPitch(true);
                    setTimeout(() => setCopiedPitch(false), 1800);
                  }}
                >
                  <Copy size={13} />
                  {copiedPitch ? 'Copied' : 'Copy'}
                </Button>
              </div>
              <div
                style={{
                  whiteSpace: 'pre-line',
                  fontSize: '0.84rem',
                  lineHeight: 1.55,
                  padding: 12,
                  borderRadius: 6,
                  backgroundColor: 'var(--bg-card)',
                  border: '1px solid var(--border-subtle)',
                  color: 'var(--text-main)',
                }}
              >
                {pitchData.pitchMarkdown}
              </div>
            </div>
          )}
        </div>

        {/* Overview */}
        <div>
          <h4
            style={{
              fontSize: '0.95rem',
              fontWeight: 700,
              marginBottom: 8,
              color: 'var(--text-main)',
            }}
          >
            {t.modalCompanyAbout}
          </h4>
          {job.companyOverview && (
            <p
              style={{
                fontSize: '0.88rem',
                color: 'var(--text-dim)',
                lineHeight: 1.6,
                marginBottom: 12,
              }}
            >
              {cleanTypography(job.companyOverview)}
            </p>
          )}
          <p style={{ fontSize: '0.88rem', color: 'var(--text-main)', lineHeight: 1.6 }}>
            {cleanTypography(job.description || '')}
          </p>
        </div>

        {/* Responsibilities */}
        {job.responsibilities && job.responsibilities.length > 0 && (
          <div>
            <h4
              style={{
                fontSize: '0.95rem',
                fontWeight: 700,
                marginBottom: 10,
                color: 'var(--text-main)',
              }}
            >
              {t.modalRequirements}
            </h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {job.responsibilities.map((resp, i) => (
                <div
                  key={i}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 10,
                    fontSize: '0.86rem',
                    color: 'var(--text-muted)',
                  }}
                >
                  <div
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: '50%',
                      backgroundColor: 'var(--vira-accent)',
                      marginTop: 8,
                      flexShrink: 0,
                    }}
                  />
                  <span style={{ lineHeight: 1.5 }}>{cleanTypography(resp)}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Perks */}
        {job.benefits && job.benefits.length > 0 && (
          <div>
            <h4
              style={{
                fontSize: '0.95rem',
                fontWeight: 700,
                marginBottom: 10,
                color: 'var(--text-main)',
              }}
            >
              {t.modalPerks}
            </h4>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: 8,
              }}
            >
              {job.benefits.map((benefit, i) => (
                <div
                  key={i}
                  style={{
                    padding: '8px 12px',
                    borderRadius: 'var(--vira-radius-sm, 10px)',
                    backgroundColor: 'var(--bg-card-subtle)',
                    border: '1px solid var(--border-subtle)',
                    fontSize: '0.82rem',
                    color: 'var(--text-muted)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <CheckCircle2 size={14} color="#10b981" style={{ flexShrink: 0 }} />
                  <span>{cleanTypography(benefit)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </DialogContent>

      {/* Footer Actions */}
      <DialogFooter>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => onToggleSave(job.id)}
          style={{ display: 'flex', alignItems: 'center', gap: 6 }}
        >
          <Heart
            size={15}
            fill={isSaved ? '#ef4444' : 'transparent'}
            color={isSaved ? '#ef4444' : 'currentColor'}
          />
          {isSaved ? t.btnSaved : t.btnSaveJob}
        </Button>

        <Button variant="ghost" size="sm" onClick={onClose}>
          {t.modalClose}
        </Button>

        <Button
          variant={hasApplied ? 'success' : 'default'}
          size="sm"
          onClick={() => onApply(job)}
          style={{ minWidth: 150 }}
        >
          {hasApplied ? (
            <>
              <CheckCircle2 size={15} /> Application Sent!
            </>
          ) : (
            <>
              <ExternalLink size={15} /> {t.modalApplyNow}
            </>
          )}
        </Button>
      </DialogFooter>
    </Dialog>
  );
};
