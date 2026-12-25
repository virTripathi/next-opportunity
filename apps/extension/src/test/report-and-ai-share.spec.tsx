// @vitest-environment jsdom
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { ExtractedJobData, JobReportData } from '@runglane/shared-types';
import { JobReportCard } from '../sidepanel/JobReportCard';
import { SidePanel } from '../sidepanel/SidePanel';
import { buildAiCompactPrompt, buildAiTargetUrl, shareJobWithAi } from '../utils/ai-share';

const sampleJob: ExtractedJobData = {
  sourceJobId: 'job-42',
  canonicalUrl: 'https://example.com/jobs/42',
  applyUrl: 'https://example.com/jobs/42/apply',
  title: 'Senior Full-Stack Engineer',
  company: 'Ardo Technologies',
  location: 'Hardenberg, Netherlands',
  workMode: 'onsite',
  rawSalary: 'EUR 3,500 - 4,500 / mo',
  description: 'A'.repeat(3000),
  confidence: 95,
  extractor: 'json-ld',
};

const sampleReportData: JobReportData = {
  headline: 'Strong PHP/Laravel overlap, but strict on-site requirement is a major blocker.',
  blockers: [
    {
      label: 'On-site Location Mismatch',
      detail: 'Role is strictly on-site in Hardenberg without relocation or visa sponsorship.',
      severity: 'high',
    },
  ],
  roleOverview: {
    summary: 'Home energy management platform mitigating grid congestion.',
    location: 'Hardenberg, Netherlands',
    workArrangement: 'On-site',
    compensation: 'EUR 3,500 - 4,500 / mo',
  },
  dimensions: [
    { name: 'Skills Fit', score: 7.5, summary: 'Strong PHP, Laravel, and PostgreSQL overlap.' },
    {
      name: 'Location & Logistics',
      score: 2.0,
      summary: 'On-site requirement conflicts with remote preference.',
    },
  ],
  strongestMatches: ['4+ years of production PHP and Laravel backend experience'],
  gapsAndRisks: ['No prior Flutter or TimescaleDB experience'],
  compensationTakeaway: 'Modest local salary band if relocating internationally.',
  talkingPoints: ['Highlight Laravel to NestJS migration work'],
  nextSteps: ['Confirm whether remote or visa sponsorship is possible before applying'],
};

describe('JobReportCard & AI Share', () => {
  beforeEach(() => {
    delete (globalThis as any).chrome;
    vi.restoreAllMocks();
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('builds compact URL-safe prompts and ChatGPT/Claude URLs', () => {
    const prompt = buildAiCompactPrompt(sampleJob, {
      score: 0.72,
      verdict: 'APPLY',
      explanation: 'Strong backend overlap.',
      matchedSkills: ['PHP', 'Laravel'],
      missingSkills: ['Flutter'],
      reportData: sampleReportData,
      rankingVersion: 'gemini-test',
    });

    expect(prompt.length).toBeLessThanOrEqual(1500);
    expect(prompt).toContain('Senior Full-Stack Engineer at Ardo Technologies');
    expect(prompt).toContain('Match score: 7.2 / 10 (APPLY)');
    expect(prompt).toContain('Gaps noted: Flutter');

    expect(buildAiTargetUrl('chatgpt', 'hello world')).toBe('https://chatgpt.com/?q=hello%20world');
    expect(buildAiTargetUrl('claude', 'hello world')).toBe('https://claude.ai/new?q=hello%20world');
  });

  it('copies full context and opens chrome tab on shareJobWithAi', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const createTab = vi.fn();
    (globalThis as any).chrome = { tabs: { create: createTab } };

    const res = await shareJobWithAi('claude', sampleJob);

    expect(res.copiedFullContext).toBe(true);
    expect(res.url.startsWith('https://claude.ai/new?q=')).toBe(true);
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('A'.repeat(3000)));
    expect(createTab).toHaveBeenCalledWith({ url: res.url });
  });

  it('renders structured report sections and toggles talking points in JobReportCard', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(React.createElement(JobReportCard, { reportData: sampleReportData }));
    });

    expect(container.textContent).toContain('On-site Location Mismatch');
    expect(container.textContent).toContain('Strong PHP/Laravel overlap');
    expect(container.textContent).toContain('7.5/10');
    expect(container.textContent).toContain(
      '4+ years of production PHP and Laravel backend experience',
    );
    expect(container.textContent).toContain('No prior Flutter or TimescaleDB experience');
    expect(container.textContent).toContain('Modest local salary band');
    expect(container.textContent).not.toContain('Highlight Laravel to NestJS migration work');

    const prepToggle = container.querySelector('.report-toggle-btn') as HTMLButtonElement;
    await act(async () => {
      prepToggle.click();
    });

    expect(container.textContent).toContain('Highlight Laravel to NestJS migration work');
    expect(container.textContent).toContain(
      'Confirm whether remote or visa sponsorship is possible',
    );

    await act(async () => {
      root.unmount();
    });
  });

  it('renders Open in ChatGPT, Open in Claude, Copy Markdown, and structured report without Download .md in SidePanel', async () => {
    const createTab = vi.fn();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    const tabState = {
      tabId: 11,
      url: sampleJob.canonicalUrl,
      status: 'ranked',
      detection: {
        isJobPage: true,
        confidence: 95,
        reasons: ['JSON-LD'],
        job: sampleJob,
      },
      saveResult: {
        success: true,
        job: {
          id: 'job-db-11',
          title: sampleJob.title,
          company: sampleJob.company,
          canonicalUrl: sampleJob.canonicalUrl,
          applyUrl: sampleJob.applyUrl,
          ownerUserId: 'u1',
          isNew: true,
        },
        ranking: {
          score: 0.72,
          verdict: 'APPLY',
          explanation: 'Strong PHP/Laravel overlap with location friction.',
          matchedSkills: ['PHP', 'Laravel'],
          missingSkills: ['Flutter'],
          reportData: sampleReportData,
          rankingVersion: 'gemini-test',
        },
      },
      error: null,
      updatedAt: Date.now(),
    };

    const setStorage = vi.fn((_items: any, cb?: () => void) => cb?.());
    (globalThis as any).chrome = {
      tabs: {
        query: vi.fn((_q: any, cb?: any) => {
          const tabs = [{ id: 11, url: sampleJob.canonicalUrl, active: true }];
          if (cb) cb(tabs);
          return Promise.resolve(tabs);
        }),
        sendMessage: vi.fn((_id: number, _msg: any, cb?: any) => {
          cb?.({ success: true, data: tabState.detection });
        }),
        create: createTab,
        onActivated: { addListener: vi.fn(), removeListener: vi.fn() },
        onUpdated: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      runtime: {
        sendMessage: vi.fn((msg: any, cb?: any) => {
          if (msg.type === 'GET_TAB_STATE') {
            cb?.({ success: true, data: tabState });
          } else if (msg.type === 'GET_FEEDBACK_CONFIG') {
            cb?.({ success: true, data: { enabled: false } });
          } else {
            cb?.({ success: true, data: {} });
          }
        }),
        onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      storage: {
        local: {
          get: vi.fn((_k: any, cb?: any) => {
            const val = {
              accessToken: 'jwt-1',
              refreshToken: 'ref-1',
              userId: 'u1',
              userEmail: 'u1@example.com',
            };
            cb?.(val);
            return Promise.resolve(val);
          }),
          set: setStorage,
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

    expect(container.textContent).toContain('7.2 / 10');
    expect(container.textContent).not.toContain('72%');
    expect(container.textContent).toContain('Copy Markdown');
    expect(container.textContent).toContain('Open in ChatGPT');
    expect(container.textContent).toContain('Open in Claude');
    expect(container.textContent).toContain('On-site Location Mismatch');
    expect(container.textContent).not.toContain('Download .md');
    expect(container.textContent).not.toContain('Strategy Report');

    const themeBtn = container.querySelector(
      'button[aria-label*="Switch to dark theme"], button[aria-label*="Switch to light theme"]',
    ) as HTMLButtonElement;
    expect(themeBtn).toBeTruthy();
    await act(async () => {
      themeBtn.click();
    });
    expect(setStorage).toHaveBeenCalledWith(
      expect.objectContaining({ sidepanelTheme: expect.stringMatching(/light|dark/) }),
    );

    const chatGptBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Open in ChatGPT'),
    )!;
    await act(async () => {
      chatGptBtn.click();
    });
    expect(createTab).toHaveBeenCalledWith({
      url: expect.stringMatching(/^https:\/\/chatgpt\.com\/\?q=/),
    });

    await act(async () => {
      root.unmount();
    });
  });

  it('renders error toast with role="alert" and toast-error class when GET_FEEDBACK_CONFIG fails', async () => {
    const errorText =
      'Unable to reach the server. Check your internet connection or try again shortly.';
    (globalThis as any).chrome = {
      tabs: {
        query: vi.fn((_q: any, cb?: any) => {
          const tabs = [{ id: 12, url: sampleJob.canonicalUrl, active: true }];
          if (cb) cb(tabs);
          return Promise.resolve(tabs);
        }),
        sendMessage: vi.fn((_id: number, _msg: any, cb?: any) => {
          cb?.({ success: true, data: { isJobPage: false, confidence: 0, reasons: [] } });
        }),
        onActivated: { addListener: vi.fn(), removeListener: vi.fn() },
        onUpdated: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      runtime: {
        sendMessage: vi.fn((msg: any, cb?: any) => {
          if (msg.type === 'GET_FEEDBACK_CONFIG') {
            cb?.({ success: false, error: errorText });
          } else {
            cb?.({ success: true, data: {} });
          }
        }),
        onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      storage: {
        local: {
          get: vi.fn((_k: any, cb?: any) => {
            cb?.({});
            return Promise.resolve({});
          }),
          set: vi.fn((_items: any, cb?: () => void) => cb?.()),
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

    const alert = container.querySelector('.toast-banner.toast-error') as HTMLElement | null;
    expect(alert).toBeTruthy();
    expect(alert?.getAttribute('role')).toBe('alert');
    expect(alert?.getAttribute('aria-live')).toBe('assertive');
    expect(alert?.textContent).toContain(errorText);

    await act(async () => {
      root.unmount();
    });
  });
});
