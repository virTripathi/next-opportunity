import React, { useState } from 'react';
import { Copy, Download, FileText, RefreshCw } from 'lucide-react';
import type {
  TailoredCoverLetterResponse,
  TailoredPitchResponse,
  TailoredResumeResponse,
} from '@runglane/shared-types';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { CollapsibleSectionCard } from './CollapsibleSectionCard';

type MaterialTab = 'pitch' | 'cover_letter' | 'tailored_resume';

interface TailoredMaterialsCardProps {
  isOpen: boolean;
  onToggle: () => void;

  pitchData: TailoredPitchResponse | null;
  isDraftingPitch: boolean;
  pitchError: string | null;
  onDraftPitch: () => void;

  coverLetterData: TailoredCoverLetterResponse | null;
  isGeneratingCoverLetter: boolean;
  isDownloadingCoverLetterPdf: boolean;
  coverLetterError: string | null;
  onGenerateCoverLetter: (regenerate?: boolean) => void;
  onDownloadCoverLetterPdf: () => void;

  resumeData: TailoredResumeResponse | null;
  isGeneratingResume: boolean;
  isDownloadingResumePdf: boolean;
  resumeError: string | null;
  onGenerateResume: (regenerate?: boolean) => void;
  onDownloadResumePdf: () => void;
}

const TAB_LABELS: { id: MaterialTab; label: string }[] = [
  { id: 'pitch', label: 'Application Pitch' },
  { id: 'cover_letter', label: 'Cover Letter' },
  { id: 'tailored_resume', label: 'Tailored Resume' },
];

/**
 * Tabbed on-demand tailoring workspace for single-paragraph Pitch, English Cover Letter,
 * and role-specific Tailored Resume with direct PDF downloads.
 */
export const TailoredMaterialsCard: React.FC<TailoredMaterialsCardProps> = ({
  isOpen,
  onToggle,
  pitchData,
  isDraftingPitch,
  pitchError,
  onDraftPitch,
  coverLetterData,
  isGeneratingCoverLetter,
  isDownloadingCoverLetterPdf,
  coverLetterError,
  onGenerateCoverLetter,
  onDownloadCoverLetterPdf,
  resumeData,
  isGeneratingResume,
  isDownloadingResumePdf,
  resumeError,
  onGenerateResume,
  onDownloadResumePdf,
}) => {
  const [activeTab, setActiveTab] = useState<MaterialTab>('pitch');
  const [copiedKey, setCopiedKey] = useState<MaterialTab | null>(null);

  const handleCopy = (key: MaterialTab, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const renderHeaderAction = () => {
    if (activeTab === 'pitch') {
      return (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={onDraftPitch}
          disabled={isDraftingPitch}
        >
          {isDraftingPitch
            ? 'Drafting...'
            : pitchData
              ? 'Regenerate pitch'
              : 'Draft tailored pitch'}
        </Button>
      );
    }
    if (activeTab === 'cover_letter') {
      return (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => onGenerateCoverLetter(Boolean(coverLetterData))}
          disabled={isGeneratingCoverLetter}
        >
          {isGeneratingCoverLetter
            ? 'Generating...'
            : coverLetterData
              ? 'Regenerate cover letter'
              : 'Generate cover letter'}
        </Button>
      );
    }
    return (
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => onGenerateResume(Boolean(resumeData))}
        disabled={isGeneratingResume}
      >
        {isGeneratingResume
          ? 'Generating...'
          : resumeData
            ? 'Regenerate resume'
            : 'Generate tailored resume'}
      </Button>
    );
  };

  const readyCount = [pitchData, coverLetterData, resumeData].filter(Boolean).length;
  const headerBadge =
    readyCount > 0 ? (
      <Badge variant="subtle">
        {readyCount} {readyCount === 1 ? 'draft' : 'drafts'} ready
      </Badge>
    ) : undefined;

  return (
    <CollapsibleSectionCard
      title="Application Materials"
      isOpen={isOpen}
      onToggle={onToggle}
      headerBadge={headerBadge}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
          borderBottom: '1px solid var(--border-subtle)',
          paddingBottom: 12,
          marginBottom: 14,
        }}
      >
        <div
          role="tablist"
          aria-label="Application material generators"
          style={{
            display: 'flex',
            gap: 6,
            flexWrap: 'wrap',
          }}
        >
          {TAB_LABELS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                style={{
                  padding: '6px 12px',
                  borderRadius: 8,
                  border: isActive
                    ? '1px solid var(--accent-primary, #4f46e5)'
                    : '1px solid var(--border-subtle)',
                  backgroundColor: isActive ? 'rgba(79, 70, 229, 0.1)' : 'transparent',
                  color: isActive ? 'var(--accent-primary, #4f46e5)' : 'var(--text-dim)',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
        {renderHeaderAction()}
      </div>

      <div>
        {activeTab === 'pitch' && (
          <div>
            {pitchError && (
              <div role="alert" style={{ fontSize: '0.84rem', color: '#ef4444', marginBottom: 10 }}>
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
                  }}
                >
                  {pitchData.pitchMarkdown}
                </p>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 8,
                  }}
                >
                  {pitchData.keyStrengths?.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {pitchData.keyStrengths.map((s) => (
                        <Badge key={s} variant="subtle">
                          {s}
                        </Badge>
                      ))}
                    </div>
                  )}
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>
                    {pitchData.pitchMarkdown.length} / 600 chars
                  </span>
                </div>
                <div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => handleCopy('pitch', pitchData.pitchMarkdown)}
                  >
                    <Copy size={13} />
                    <span>{copiedKey === 'pitch' ? 'Copied' : 'Copy Pitch'}</span>
                  </Button>
                </div>
              </div>
            ) : (
              <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-dim)' }}>
                Generate a concise single-paragraph pitch (under 600 characters) tailored to this
                role and your profile.
              </p>
            )}
          </div>
        )}

        {activeTab === 'cover_letter' && (
          <div>
            {coverLetterError && (
              <div role="alert" style={{ fontSize: '0.84rem', color: '#ef4444', marginBottom: 10 }}>
                {coverLetterError}
              </div>
            )}
            {coverLetterData ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {coverLetterData.subjectLine && (
                  <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-main)' }}>
                    Subject: {coverLetterData.subjectLine}
                  </div>
                )}
                <div
                  style={{
                    fontSize: '0.9rem',
                    lineHeight: 1.7,
                    color: 'var(--text-main)',
                    whiteSpace: 'pre-wrap',
                    padding: '14px 16px',
                    borderRadius: 8,
                    border: '1px solid var(--border-subtle)',
                    backgroundColor: 'var(--bg-card-subtle)',
                  }}
                >
                  {coverLetterData.contentMarkdown}
                </div>
                {coverLetterData.groundedHighlights.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {coverLetterData.groundedHighlights.map((item) => (
                      <Badge key={item} variant="subtle">
                        {item}
                      </Badge>
                    ))}
                  </div>
                )}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => handleCopy('cover_letter', coverLetterData.contentMarkdown)}
                  >
                    <Copy size={13} />
                    <span>{copiedKey === 'cover_letter' ? 'Copied' : 'Copy Cover Letter'}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    disabled={isDownloadingCoverLetterPdf}
                    onClick={onDownloadCoverLetterPdf}
                  >
                    {isDownloadingCoverLetterPdf ? (
                      <RefreshCw size={13} className="animate-spin" />
                    ) : (
                      <Download size={13} />
                    )}
                    <span>{isDownloadingCoverLetterPdf ? 'Preparing PDF...' : 'Download PDF'}</span>
                  </Button>
                </div>
              </div>
            ) : (
              <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-dim)' }}>
                Generate an English cover letter grounded in your verified CV, experience, and this
                job posting.
              </p>
            )}
          </div>
        )}

        {activeTab === 'tailored_resume' && (
          <div>
            {resumeError && (
              <div role="alert" style={{ fontSize: '0.84rem', color: '#ef4444', marginBottom: 10 }}>
                {resumeError}
              </div>
            )}
            {resumeData ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div
                  style={{
                    padding: '16px 18px',
                    borderRadius: 8,
                    border: '1px solid var(--border-subtle)',
                    backgroundColor: 'var(--bg-card-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                  }}
                >
                  <div>
                    <div
                      style={{
                        fontSize: '1.05rem',
                        fontWeight: 800,
                        color: 'var(--text-main)',
                      }}
                    >
                      {resumeData.candidateName}
                    </div>
                    <div style={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--text-dim)' }}>
                      {resumeData.targetTitle}
                    </div>
                    {resumeData.contactLine && (
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)', marginTop: 2 }}>
                        {resumeData.contactLine}
                      </div>
                    )}
                  </div>

                  {resumeData.professionalSummary && (
                    <div>
                      <div
                        style={{
                          fontSize: '0.76rem',
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          color: 'var(--text-dim)',
                          marginBottom: 4,
                        }}
                      >
                        Summary
                      </div>
                      <p
                        style={{
                          margin: 0,
                          fontSize: '0.88rem',
                          lineHeight: 1.6,
                          color: 'var(--text-main)',
                        }}
                      >
                        {resumeData.professionalSummary}
                      </p>
                    </div>
                  )}

                  {resumeData.highlightedSkills.length > 0 && (
                    <div>
                      <div
                        style={{
                          fontSize: '0.76rem',
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          color: 'var(--text-dim)',
                          marginBottom: 6,
                        }}
                      >
                        Core Skills
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {resumeData.highlightedSkills.map((skill) => (
                          <Badge key={skill} variant="subtle">
                            {skill}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  )}

                  {resumeData.tailoredExperiences.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div
                        style={{
                          fontSize: '0.76rem',
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          color: 'var(--text-dim)',
                        }}
                      >
                        Experience
                      </div>
                      {resumeData.tailoredExperiences.map((exp, idx) => (
                        <div key={`${exp.title}-${idx}`}>
                          <div
                            style={{
                              fontSize: '0.88rem',
                              fontWeight: 700,
                              color: 'var(--text-main)',
                            }}
                          >
                            {[exp.title, exp.company].filter(Boolean).join(' — ')}
                          </div>
                          {(exp.period || exp.location) && (
                            <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
                              {[exp.period, exp.location].filter(Boolean).join(' • ')}
                            </div>
                          )}
                          <ul
                            style={{
                              margin: '6px 0 0',
                              paddingLeft: 18,
                              fontSize: '0.86rem',
                              lineHeight: 1.55,
                              color: 'var(--text-main)',
                            }}
                          >
                            {exp.bullets.map((b, bIdx) => (
                              <li key={bIdx}>{b}</li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  )}

                  {(resumeData.openSource?.length ?? 0) > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div
                        style={{
                          fontSize: '0.76rem',
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          color: 'var(--text-dim)',
                        }}
                      >
                        Open-Source Contributions
                      </div>
                      {resumeData.openSource!.map((item, idx) => (
                        <div key={`${item.name}-${idx}`}>
                          <div
                            style={{
                              fontSize: '0.88rem',
                              fontWeight: 700,
                              color: 'var(--text-main)',
                            }}
                          >
                            {item.name}
                          </div>
                          {item.techStack && (
                            <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
                              {item.techStack}
                            </div>
                          )}
                          <ul
                            style={{
                              margin: '6px 0 0',
                              paddingLeft: 18,
                              fontSize: '0.86rem',
                              lineHeight: 1.55,
                              color: 'var(--text-main)',
                            }}
                          >
                            {item.bullets.map((b, bIdx) => (
                              <li key={bIdx}>{b}</li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  )}

                  {(resumeData.projects?.length ?? 0) > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div
                        style={{
                          fontSize: '0.76rem',
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          color: 'var(--text-dim)',
                        }}
                      >
                        Projects
                      </div>
                      {resumeData.projects!.map((item, idx) => (
                        <div key={`${item.name}-${idx}`}>
                          <div
                            style={{
                              fontSize: '0.88rem',
                              fontWeight: 700,
                              color: 'var(--text-main)',
                            }}
                          >
                            {item.name}
                          </div>
                          {item.techStack && (
                            <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
                              {item.techStack}
                            </div>
                          )}
                          <ul
                            style={{
                              margin: '6px 0 0',
                              paddingLeft: 18,
                              fontSize: '0.86rem',
                              lineHeight: 1.55,
                              color: 'var(--text-main)',
                            }}
                          >
                            {item.bullets.map((b, bIdx) => (
                              <li key={bIdx}>{b}</li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  )}

                  {resumeData.education.length > 0 && (
                    <div>
                      <div
                        style={{
                          fontSize: '0.76rem',
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          color: 'var(--text-dim)',
                          marginBottom: 4,
                        }}
                      >
                        Education
                      </div>
                      <ul
                        style={{
                          margin: 0,
                          paddingLeft: 18,
                          fontSize: '0.85rem',
                          color: 'var(--text-main)',
                        }}
                      >
                        {resumeData.education.map((edu, idx) => (
                          <li key={idx}>{edu}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {resumeData.certifications.length > 0 && (
                    <div>
                      <div
                        style={{
                          fontSize: '0.76rem',
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          color: 'var(--text-dim)',
                          marginBottom: 4,
                        }}
                      >
                        Certifications
                      </div>
                      <ul
                        style={{
                          margin: 0,
                          paddingLeft: 18,
                          fontSize: '0.85rem',
                          color: 'var(--text-main)',
                        }}
                      >
                        {resumeData.certifications.map((cert, idx) => (
                          <li key={idx}>{cert}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {(resumeData.languages?.length ?? 0) > 0 && (
                    <div>
                      <div
                        style={{
                          fontSize: '0.76rem',
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          color: 'var(--text-dim)',
                          marginBottom: 4,
                        }}
                      >
                        Languages
                      </div>
                      <div style={{ fontSize: '0.85rem', color: 'var(--text-main)' }}>
                        {resumeData.languages!.join(' | ')}
                      </div>
                    </div>
                  )}
                </div>

                {resumeData.gapsNotClaimed.length > 0 && (
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: 8,
                      border: '1px solid var(--border-subtle)',
                      fontSize: '0.82rem',
                      color: 'var(--text-dim)',
                    }}
                  >
                    <strong style={{ color: 'var(--text-main)' }}>
                      Unmatched job requirements (excluded from resume):
                    </strong>{' '}
                    {resumeData.gapsNotClaimed.join(', ')}
                  </div>
                )}

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => handleCopy('tailored_resume', resumeData.contentMarkdown)}
                  >
                    <FileText size={13} />
                    <span>{copiedKey === 'tailored_resume' ? 'Copied' : 'Copy Markdown'}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    disabled={isDownloadingResumePdf}
                    onClick={onDownloadResumePdf}
                  >
                    {isDownloadingResumePdf ? (
                      <RefreshCw size={13} className="animate-spin" />
                    ) : (
                      <Download size={13} />
                    )}
                    <span>{isDownloadingResumePdf ? 'Preparing PDF...' : 'Download PDF'}</span>
                  </Button>
                </div>
              </div>
            ) : (
              <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-dim)' }}>
                Build an English, role-tailored ATS resume prioritizing your verified skills and
                experience for this position.
              </p>
            )}
          </div>
        )}
      </div>
    </CollapsibleSectionCard>
  );
};
