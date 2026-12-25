import React from 'react';
import type { TailoredCoverLetterResponse, TailoredResumeResponse } from '@runglane/shared-types';

/**
 * UI descriptor for a generated application material slot.
 * Future text-only generators (e.g., open-ended form questions) set `supportsPdf: false`
 * and register here without changing TailoredMaterialsCard.
 */
export interface MaterialUiDescriptor<TData = any> {
  key: string;
  label: string;
  emptyDescription: string;
  generateLabel: string;
  regenerateLabel: string;
  copyLabel: string;
  supportsPdf: boolean;
  getCopyText: (data: TData) => string;
  renderPreview: (data: TData) => React.ReactNode;
}

const CoverLetterPreview: React.FC<{ data: TailoredCoverLetterResponse }> = ({ data }) => (
  <div className="materials-preview-content">
    {data.subjectLine && (
      <div className="materials-preview-subject">Subject: {data.subjectLine}</div>
    )}
    <div className="materials-preview-prose">{data.contentMarkdown}</div>
    {data.groundedHighlights?.length > 0 && (
      <div className="chips-wrapper">
        {data.groundedHighlights.map((item) => (
          <span key={item} className="report-meta-pill">
            {item}
          </span>
        ))}
      </div>
    )}
  </div>
);

const TailoredResumePreview: React.FC<{ data: TailoredResumeResponse }> = ({ data }) => (
  <div className="materials-preview-content">
    <div>
      <div className="materials-resume-name">{data.candidateName}</div>
      <div className="materials-resume-title">{data.targetTitle}</div>
      {data.contactLine && <div className="materials-resume-meta">{data.contactLine}</div>}
    </div>

    {data.professionalSummary && (
      <div className="materials-resume-section">
        <div className="materials-section-heading">Summary</div>
        <p className="materials-resume-body">{data.professionalSummary}</p>
      </div>
    )}

    {data.highlightedSkills?.length > 0 && (
      <div className="materials-resume-section">
        <div className="materials-section-heading">Core Skills</div>
        <div className="chips-wrapper">
          {data.highlightedSkills.map((skill) => (
            <span key={skill} className="report-meta-pill">
              {skill}
            </span>
          ))}
        </div>
      </div>
    )}

    {data.tailoredExperiences?.length > 0 && (
      <div className="materials-resume-section">
        <div className="materials-section-heading">Experience</div>
        <div className="materials-experience-list">
          {data.tailoredExperiences.map((exp, idx) => (
            <div key={`${exp.title}-${idx}`} className="materials-experience-item">
              <div className="materials-experience-role">
                {[exp.title, exp.company].filter(Boolean).join(' — ')}
              </div>
              {(exp.period || exp.location) && (
                <div className="materials-resume-meta">
                  {[exp.period, exp.location].filter(Boolean).join(' • ')}
                </div>
              )}
              {exp.bullets?.length > 0 && (
                <ul className="report-bullet-list">
                  {exp.bullets.map((bullet, bIdx) => (
                    <li key={bIdx}>{bullet}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      </div>
    )}

    {data.education?.length > 0 && (
      <div className="materials-resume-section">
        <div className="materials-section-heading">Education</div>
        <ul className="report-bullet-list">
          {data.education.map((edu, idx) => (
            <li key={idx}>{edu}</li>
          ))}
        </ul>
      </div>
    )}

    {data.certifications?.length > 0 && (
      <div className="materials-resume-section">
        <div className="materials-section-heading">Certifications</div>
        <ul className="report-bullet-list">
          {data.certifications.map((cert, idx) => (
            <li key={idx}>{cert}</li>
          ))}
        </ul>
      </div>
    )}

    {data.gapsNotClaimed?.length > 0 && (
      <div className="materials-gaps-note">
        <strong>Unmatched requirements (excluded):</strong> {data.gapsNotClaimed.join(', ')}
      </div>
    )}
  </div>
);

export const BUILT_IN_MATERIALS: readonly MaterialUiDescriptor[] = [
  {
    key: 'coverLetter',
    label: 'Cover Letter',
    emptyDescription:
      'Generate an English cover letter grounded in your saved CV, experience, and this posting.',
    generateLabel: 'Generate Cover Letter',
    regenerateLabel: 'Regenerate',
    copyLabel: 'Copy Text',
    supportsPdf: true,
    getCopyText: (data: TailoredCoverLetterResponse) => data.contentMarkdown,
    renderPreview: (data: TailoredCoverLetterResponse) => <CoverLetterPreview data={data} />,
  },
  {
    key: 'tailoredResume',
    label: 'Resume',
    emptyDescription:
      'Generate a role-tailored English resume prioritizing your verified skills and experience.',
    generateLabel: 'Generate Resume',
    regenerateLabel: 'Regenerate',
    copyLabel: 'Copy Markdown',
    supportsPdf: true,
    getCopyText: (data: TailoredResumeResponse) => data.contentMarkdown,
    renderPreview: (data: TailoredResumeResponse) => <TailoredResumePreview data={data} />,
  },
];
