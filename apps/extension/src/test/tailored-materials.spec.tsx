// @vitest-environment jsdom
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import {
  BYOK_ERROR_CODE,
  type ExtractedJobData,
  type TailoredCoverLetterResponse,
  type TailoredResumeResponse,
} from '@runglane/shared-types';
import { TailoredMaterialsCard } from '../sidepanel/TailoredMaterialsCard';
import type { MaterialUiDescriptor } from '../sidepanel/material-registry';
import { SidePanel } from '../sidepanel/SidePanel';

const sampleCoverLetter: TailoredCoverLetterResponse = {
  id: 'cl-1',
  jobId: 'job-db-1',
  language: 'en',
  subjectLine: 'Platform Engineer Role',
  contentMarkdown: 'Dear Hiring Team,\n\nI built reliable distributed systems.',
  groundedHighlights: ['TypeScript', 'PostgreSQL'],
  provider: 'gemini',
  model: 'gemini-2.5-flash',
  cached: true,
};

const sampleResume: TailoredResumeResponse = {
  id: 'res-1',
  jobId: 'job-db-1',
  language: 'en',
  candidateName: 'Jane Doe',
  contactLine: 'jane@example.com',
  targetTitle: 'Senior Platform Engineer',
  professionalSummary: 'Experienced backend engineer.',
  highlightedSkills: ['Node.js', 'PostgreSQL'],
  tailoredExperiences: [
    {
      title: 'Senior Engineer',
      company: 'Acme',
      period: '2021 - Present',
      location: 'Remote',
      bullets: ['Scaled event processing pipeline 4x.'],
    },
  ],
  education: ['B.S. Computer Science'],
  certifications: ['AWS SAA'],
  gapsNotClaimed: ['Terraform'],
  contentMarkdown: '# Jane Doe\n\nSenior Platform Engineer',
  provider: 'gemini',
  model: 'gemini-2.5-flash',
  cached: false,
};

const sampleJob: ExtractedJobData = {
  sourceJobId: 'job-101',
  canonicalUrl: 'https://example.com/jobs/101',
  applyUrl: 'https://example.com/jobs/101/apply',
  title: 'Senior Platform Engineer',
  company: 'Acme',
  location: 'Remote',
  workMode: 'remote',
  description: 'Build reliable backend systems.',
  confidence: 95,
  extractor: 'json-ld',
};

describe('TailoredMaterialsCard', () => {
  beforeEach(() => {
    delete (globalThis as any).chrome;
    vi.restoreAllMocks();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.useRealTimers();
  });

  it('supports ARIA tab switching, keyboard arrows, copy, PDF download, and collapsible resume preview with gaps', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const onGenerate = vi.fn();
    const onDownloadPdf = vi.fn();
    const onToast = vi.fn();

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        React.createElement(TailoredMaterialsCard, {
          jobId: 'job-db-1',
          materialsState: {
            jobId: 'job-db-1',
            cacheLoaded: true,
            items: {
              coverLetter: { status: 'ready', data: sampleCoverLetter, error: null },
              tailoredResume: { status: 'ready', data: sampleResume, error: null },
            },
          },
          safeWebBaseUrl: 'http://localhost:5173',
          downloadingKey: null,
          downloadError: null,
          onGenerate,
          onDownloadPdf,
          onRetryLoadCache: vi.fn(),
          onToast,
        }),
      );
    });

    const tabs = Array.from(container.querySelectorAll('[role="tab"]')) as HTMLButtonElement[];
    expect(tabs).toHaveLength(2);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(tabs[1].getAttribute('aria-selected')).toBe('false');

    // Copy & download cover letter
    const dlBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Download PDF'),
    )!;
    const copyBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Copy Text'),
    )!;
    await act(async () => {
      dlBtn.click();
      copyBtn.click();
    });
    expect(onDownloadPdf).toHaveBeenCalledWith('coverLetter');
    expect(writeText).toHaveBeenCalledWith(sampleCoverLetter.contentMarkdown);

    // Keyboard ArrowRight switches to Resume tab
    await act(async () => {
      tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');

    // Preview starts collapsed, expands cleanly and displays gapsNotClaimed
    const previewToggle = container.querySelector('.report-toggle-btn') as HTMLButtonElement;
    expect(previewToggle.getAttribute('aria-expanded')).toBe('false');
    await act(async () => {
      previewToggle.click();
    });
    expect(previewToggle.getAttribute('aria-expanded')).toBe('true');
    expect(container.textContent).toContain('Jane Doe');
    expect(container.textContent).toContain('Terraform');
    expect(container.textContent).toContain('AWS SAA');

    await act(async () => {
      root.unmount();
    });
  });

  it('shows skeleton shimmer and slow-generation hint after 8s, and safe Open Profile link on missing CV error', async () => {
    vi.useFakeTimers();
    const start = Date.now();
    vi.setSystemTime(start);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        React.createElement(TailoredMaterialsCard, {
          jobId: 'job-db-1',
          materialsState: {
            jobId: 'job-db-1',
            cacheLoaded: true,
            items: {
              coverLetter: {
                status: 'generating',
                data: null,
                error: null,
                startedAt: start,
              },
              tailoredResume: {
                status: 'error',
                data: null,
                error: 'Upload a primary CV or add profile skills before generating.',
              },
            },
          },
          safeWebBaseUrl: 'http://localhost:5173',
          downloadingKey: null,
          downloadError: null,
          onGenerate: vi.fn(),
          onDownloadPdf: vi.fn(),
          onRetryLoadCache: vi.fn(),
          onToast: vi.fn(),
        }),
      );
    });

    expect(container.textContent).toContain('Generating cover letter...');

    await act(async () => {
      vi.advanceTimersByTime(9000);
    });
    expect(container.textContent).toContain('Still generating — this can take up to a minute.');

    const resumeTab = container.querySelectorAll('[role="tab"]')[1] as HTMLButtonElement;
    await act(async () => {
      resumeTab.click();
    });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Upload a primary CV');
    const profileLink = container.querySelector('a[href="http://localhost:5173/profile"]');
    expect(profileLink).toBeTruthy();

    await act(async () => {
      root.unmount();
    });
  });

  it('renders extensible text-only material descriptors with Copy as primary and no Download PDF button', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    const textOnlyMaterial: MaterialUiDescriptor<{ answer: string }> = {
      key: 'whyJoin',
      label: 'Why Join?',
      emptyDescription: 'Draft a tailored answer for this application question.',
      generateLabel: 'Generate Answer',
      regenerateLabel: 'Regenerate',
      copyLabel: 'Copy Answer',
      supportsPdf: false,
      getCopyText: (d) => d.answer,
      renderPreview: (d) => React.createElement('p', null, d.answer),
    };

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        React.createElement(TailoredMaterialsCard, {
          jobId: 'job-db-1',
          materials: [textOnlyMaterial],
          materialsState: {
            jobId: 'job-db-1',
            cacheLoaded: true,
            items: {
              whyJoin: {
                status: 'ready',
                data: { answer: 'I admire Acme reliability engineering work.' },
                error: null,
              },
            },
          },
          safeWebBaseUrl: 'http://localhost:5173',
          downloadingKey: null,
          downloadError: null,
          onGenerate: vi.fn(),
          onDownloadPdf: vi.fn(),
          onRetryLoadCache: vi.fn(),
          onToast: vi.fn(),
        }),
      );
    });

    expect(container.textContent).not.toContain('Download PDF');
    const copyBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Copy Answer'),
    )!;
    expect(copyBtn.className).toContain('btn-primary');

    await act(async () => {
      copyBtn.click();
    });
    expect(writeText).toHaveBeenCalledWith('I admire Acme reliability engineering work.');

    await act(async () => {
      root.unmount();
    });
  });

  it('auto-loads cached materials in SidePanel and opens BYOK modal on 428 response', async () => {
    const sentMessages: any[] = [];
    const tabState = {
      tabId: 21,
      url: sampleJob.canonicalUrl,
      status: 'completed',
      detection: {
        isJobPage: true,
        confidence: 95,
        reasons: ['JSON-LD'],
        job: sampleJob,
      },
      saveResult: {
        success: true,
        job: {
          id: 'job-db-1',
          title: sampleJob.title,
          company: sampleJob.company,
          canonicalUrl: sampleJob.canonicalUrl,
          applyUrl: sampleJob.applyUrl,
          ownerUserId: 'u1',
          isNew: false,
        },
        ranking: {
          score: 0.85,
          verdict: 'APPLY',
          explanation: 'Strong fit.',
          matchedSkills: ['Node.js'],
          missingSkills: [],
          rankingVersion: 'gemini-test',
        },
      },
      tailoredMaterials: null as any,
      error: null,
      updatedAt: Date.now(),
    };

    (globalThis as any).chrome = {
      tabs: {
        query: vi.fn((_q: any, cb?: any) => {
          cb?.([{ id: 21, url: sampleJob.canonicalUrl, active: true }]);
        }),
        sendMessage: vi.fn((_id: number, _msg: any, cb?: any) => {
          cb?.({ success: true, data: tabState.detection });
        }),
        onActivated: { addListener: vi.fn(), removeListener: vi.fn() },
        onUpdated: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      runtime: {
        sendMessage: vi.fn((msg: any, cb?: any) => {
          sentMessages.push(msg);
          if (msg.type === 'GET_TAB_STATE') {
            cb?.({ success: true, data: tabState });
          } else if (msg.type === 'GET_FEEDBACK_CONFIG') {
            cb?.({ success: true, data: { enabled: false } });
          } else if (msg.type === 'BYOK_GET_STATUS') {
            cb?.({ success: true, data: { unlocked: false, hasVault: false } });
          } else if (msg.type === 'LOAD_TAILORED_MATERIALS') {
            tabState.tailoredMaterials = {
              jobId: 'job-db-1',
              cacheLoaded: true,
              items: {
                coverLetter: { status: 'idle', data: null, error: null },
                tailoredResume: { status: 'idle', data: null, error: null },
              },
            };
            cb?.({ success: true, data: tabState.tailoredMaterials });
          } else if (msg.type === 'GENERATE_TAILORED_MATERIAL') {
            cb?.({
              success: false,
              error: 'AI key required',
              errorCode: BYOK_ERROR_CODE.KEY_REQUIRED,
            });
          } else {
            cb?.({ success: true, data: {} });
          }
        }),
        onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      storage: {
        local: {
          get: vi.fn((_k: any, cb?: any) => {
            cb?.({
              accessToken: 'jwt-1',
              refreshToken: 'ref-1',
              userId: 'u1',
              userEmail: 'u1@example.com',
            });
          }),
          set: vi.fn((_i: any, cb?: () => void) => cb?.()),
        },
        onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
      },
    };

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(React.createElement(SidePanel));
    });

    // Mode tabs expose proper ARIA roles
    expect(container.querySelector('.mode-tabs-bar')?.getAttribute('role')).toBe('tablist');
    expect(
      sentMessages.some((m) => m.type === 'LOAD_TAILORED_MATERIALS' && m.jobId === 'job-db-1'),
    ).toBe(true);
    expect(container.textContent).toContain('Application Materials');

    // Does NOT proactively block on !byokStatus.unlocked — dispatches to server and opens modal on 428
    const genBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Generate Cover Letter'),
    )!;
    await act(async () => {
      genBtn.click();
    });
    expect(
      sentMessages.some(
        (m) => m.type === 'GENERATE_TAILORED_MATERIAL' && m.materialKey === 'coverLetter',
      ),
    ).toBe(true);
    expect(container.textContent).toMatch(/api key|ai key/i);

    await act(async () => {
      root.unmount();
    });
  });
});
