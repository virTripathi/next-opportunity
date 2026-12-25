import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  BYOK_ERROR_CODE,
  type TailoredCoverLetterResponse,
  type TailoredResumeResponse,
} from '@runglane/shared-types';
import { getTabState, handleRuntimeMessage, setTabState } from './index';
import {
  handleDownloadTailoredPdf,
  handleGenerateTailoredMaterial,
  handleLoadTailoredMaterials,
  MATERIAL_GENERATORS,
} from './tailoring-relay.service';

const sampleCoverLetter: TailoredCoverLetterResponse = {
  id: 'cl-1',
  jobId: 'job-1',
  language: 'en',
  subjectLine: 'Senior Engineer Application',
  contentMarkdown: 'Dear Team,\n\nI would love to join.',
  groundedHighlights: ['TypeScript', 'NestJS'],
  provider: 'gemini',
  model: 'gemini-2.5-flash',
  cached: true,
};

const sampleResume: TailoredResumeResponse = {
  id: 'res-1',
  jobId: 'job-1',
  language: 'en',
  candidateName: 'Jane Doe',
  contactLine: 'jane@example.com',
  targetTitle: 'Senior Engineer',
  professionalSummary: 'Full-stack engineer.',
  highlightedSkills: ['React', 'Node.js'],
  tailoredExperiences: [
    {
      title: 'Lead Engineer',
      company: 'Acme',
      period: '2022 - Present',
      location: 'Remote',
      bullets: ['Built distributed APIs.'],
    },
  ],
  education: ['B.S. CS'],
  certifications: [],
  gapsNotClaimed: ['Kubernetes'],
  contentMarkdown: '# Jane Doe',
  provider: 'gemini',
  model: 'gemini-2.5-flash',
  cached: false,
};

describe('Tailoring Relay Service & Binary PDF Fetch', () => {
  let sessionData: Record<string, any> = {};
  let localData: Record<string, any> = {};
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    sessionData = {};
    localData = {
      accessToken: 'jwt-valid',
      refreshToken: 'ref-valid',
      userId: 'u1',
      userEmail: 'u1@example.com',
    };
    (globalThis as any).chrome = {
      storage: {
        session: {
          get: vi.fn((keys: string[], cb: (res: any) => void) => {
            const out: Record<string, any> = {};
            for (const k of keys) {
              if (sessionData[k] !== undefined) out[k] = sessionData[k];
            }
            cb(out);
          }),
          set: vi.fn((items: Record<string, any>, cb?: () => void) => {
            Object.assign(sessionData, items);
            cb?.();
          }),
          remove: vi.fn((keys: string[], cb?: () => void) => {
            for (const k of keys) delete sessionData[k];
            cb?.();
          }),
        },
        local: {
          setAccessLevel: vi.fn().mockResolvedValue(undefined),
          get: vi.fn((keys: string[], cb: (res: any) => void) => {
            const out: Record<string, any> = {};
            for (const k of keys) out[k] = localData[k];
            cb(out);
          }),
          set: vi.fn((items: Record<string, any>, cb?: () => void) => {
            Object.assign(localData, items);
            cb?.();
          }),
          remove: vi.fn((keys: string[], cb?: () => void) => {
            for (const k of keys) delete localData[k];
            cb?.();
          }),
        },
      },
      sidePanel: { setPanelBehavior: vi.fn().mockResolvedValue(undefined) },
      runtime: {
        onInstalled: { addListener: vi.fn() },
        onMessage: { addListener: vi.fn() },
      },
      tabs: {
        onRemoved: { addListener: vi.fn() },
        onUpdated: { addListener: vi.fn() },
      },
    };
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    delete MATERIAL_GENERATORS['customQuestion'];
    vi.restoreAllMocks();
  });

  it('loads cached drafts via GET /search/jobs/:id/detail without issuing POST', async () => {
    await setTabState(1, {
      status: 'completed',
      saveResult: {
        success: true,
        job: {
          id: 'job-1',
          title: 'Senior Engineer',
          company: 'Acme',
          canonicalUrl: 'https://example.com/jobs/1',
          ownerUserId: 'u1',
          isNew: false,
        },
      },
    });

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            tailoredDocuments: {
              coverLetter: sampleCoverLetter,
              tailoredResume: null,
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    globalThis.fetch = fetchMock as typeof fetch;

    const loaded = await handleLoadTailoredMaterials(1, 'job-1');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('/search/jobs/job-1/detail');
    expect(fetchMock.mock.calls[0][1]?.method).toBe('GET');
    expect(loaded?.cacheLoaded).toBe(true);
    expect(loaded?.items.coverLetter?.status).toBe('ready');
    expect(loaded?.items.coverLetter?.data).toEqual(sampleCoverLetter);
    expect(loaded?.items.tailoredResume?.status).toBe('idle');
    expect(loaded?.items.tailoredResume?.data).toBeNull();
  });

  it('deduplicates concurrent generations and preserves prior draft on regeneration error', async () => {
    await setTabState(2, {
      status: 'completed',
      saveResult: {
        success: true,
        job: {
          id: 'job-1',
          title: 'Senior Engineer',
          company: 'Acme',
          canonicalUrl: 'https://example.com/jobs/1',
          ownerUserId: 'u1',
          isNew: false,
        },
      },
    });

    let resolvePost!: (res: Response) => void;
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolvePost = resolve;
        }),
    );
    globalThis.fetch = fetchMock as typeof fetch;

    const p1 = handleGenerateTailoredMaterial(2, 'job-1', 'tailoredResume', { regenerate: false });
    const p2 = handleGenerateTailoredMaterial(2, 'job-1', 'tailoredResume', { regenerate: false });

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    resolvePost(
      new Response(JSON.stringify({ success: true, data: sampleResume }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toEqual(sampleResume);
    expect(r2).toEqual(sampleResume);

    // Regeneration fails with BYOK 428 — prior draft must remain intact
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: BYOK_ERROR_CODE.KEY_REQUIRED,
          message: 'Add an AI key to generate documents.',
        }),
        { status: 428, headers: { 'Content-Type': 'application/json' } },
      ),
    ) as typeof fetch;

    await expect(
      handleGenerateTailoredMaterial(2, 'job-1', 'tailoredResume', { regenerate: true }),
    ).rejects.toThrow('Add an AI key');

    const state = await getTabState(2);
    expect(state?.tailoredMaterials?.items.tailoredResume?.status).toBe('error');
    expect(state?.tailoredMaterials?.items.tailoredResume?.errorCode).toBe(
      BYOK_ERROR_CODE.KEY_REQUIRED,
    );
    expect(state?.tailoredMaterials?.items.tailoredResume?.data).toEqual(sampleResume);
  });

  it('discards stale responses if the tab switched to a different job mid-flight', async () => {
    await setTabState(3, {
      status: 'completed',
      saveResult: {
        success: true,
        job: {
          id: 'job-old',
          title: 'Old Job',
          company: 'OldCo',
          canonicalUrl: 'https://example.com/jobs/old',
          ownerUserId: 'u1',
          isNew: false,
        },
      },
    });

    let resolvePost!: (res: Response) => void;
    globalThis.fetch = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolvePost = resolve;
        }),
    ) as typeof fetch;

    const genPromise = handleGenerateTailoredMaterial(3, 'job-old', 'coverLetter');
    await vi.waitFor(() => {
      expect(resolvePost).toBeDefined();
    });

    // Simulate navigating to another analyzed job
    await setTabState(3, {
      saveResult: {
        success: true,
        job: {
          id: 'job-new',
          title: 'New Job',
          company: 'NewCo',
          canonicalUrl: 'https://example.com/jobs/new',
          ownerUserId: 'u1',
          isNew: false,
        },
      },
      tailoredMaterials: null,
    });

    resolvePost(
      new Response(JSON.stringify({ success: true, data: sampleCoverLetter }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await genPromise;
    const state = await getTabState(3);
    expect(state?.tailoredMaterials).toBeNull();
  });

  it('downloads binary PDF payloads as base64 and refreshes once on 401', async () => {
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]); // %PDF-1.4
    let pdfAttempts = 0;

    globalThis.fetch = vi.fn((url: RequestInfo | URL, init?: RequestInit) => {
      const target = String(url);
      if (target.endsWith('/auth/refresh')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ data: { accessToken: 'jwt-fresh', refreshToken: 'ref-fresh' } }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      }
      if (target.includes('/jobs/job-1/cover-letter/pdf')) {
        pdfAttempts += 1;
        const auth = (init?.headers as Record<string, string>)?.Authorization;
        if (auth === 'Bearer jwt-valid') {
          return Promise.resolve(
            new Response(JSON.stringify({ message: 'Expired' }), { status: 401 }),
          );
        }
        return Promise.resolve(
          new Response(pdfBytes, {
            status: 200,
            headers: {
              'Content-Type': 'application/pdf',
              'Content-Disposition': 'attachment; filename="cover-letter-acme.pdf"',
            },
          }),
        );
      }
      return Promise.resolve(new Response('{}', { status: 404 }));
    }) as typeof fetch;

    const result = await handleDownloadTailoredPdf('job-1', 'coverLetter');
    expect(pdfAttempts).toBe(2);
    expect(result.mimeType).toBe('application/pdf');
    expect(result.fileName).toBe('cover-letter-acme.pdf');
    expect(atob(result.base64)).toBe('%PDF-1.4');
  });

  it('rejects PDF download for text-only registered material descriptors', async () => {
    MATERIAL_GENERATORS['customQuestion'] = {
      key: 'customQuestion',
      generateEndpoint: (jobId) => `/jobs/${encodeURIComponent(jobId)}/questions/why-join`,
    };

    await expect(handleDownloadTailoredPdf('job-1', 'customQuestion')).rejects.toThrow(
      'PDF export is not available for "customQuestion"',
    );
  });

  it('blocks tailoring messages sent from content scripts and clears tailoredMaterials on job change', async () => {
    for (const type of [
      'LOAD_TAILORED_MATERIALS',
      'GENERATE_TAILORED_MATERIAL',
      'DOWNLOAD_TAILORED_PDF',
    ]) {
      const resp = await new Promise<any>((resolve) => {
        const isAsync = handleRuntimeMessage(
          { type, tabId: 4, jobId: 'job-1', materialKey: 'coverLetter' },
          { tab: { id: 4 } as chrome.tabs.Tab },
          resolve,
        );
        expect(isAsync).toBe(false);
      });
      expect(resp).toEqual({ success: false, error: 'Unauthorized sender context' });
    }

    await setTabState(4, {
      status: 'completed',
      detection: {
        isJobPage: true,
        confidence: 90,
        reasons: [],
        job: {
          canonicalUrl: 'https://example.com/jobs/1',
          sourceJobId: '1',
          title: 'Role 1',
          company: 'Co',
          confidence: 90,
          extractor: 'heuristic',
        },
      },
      tailoredMaterials: {
        jobId: 'job-1',
        cacheLoaded: true,
        items: { coverLetter: { status: 'ready', data: sampleCoverLetter, error: null } },
      },
    });

    await new Promise<void>((resolve) => {
      handleRuntimeMessage(
        {
          type: 'SET_TAB_DETECTION',
          tabId: 4,
          url: 'https://example.com/jobs/2',
          detection: {
            isJobPage: true,
            confidence: 90,
            reasons: [],
            job: {
              canonicalUrl: 'https://example.com/jobs/2',
              sourceJobId: '2',
              title: 'Role 2',
              company: 'Co',
              confidence: 90,
              extractor: 'heuristic',
            },
          },
        },
        {},
        () => resolve(),
      );
    });

    const updated = await getTabState(4);
    expect(updated?.tailoredMaterials).toBeNull();
  });
});
