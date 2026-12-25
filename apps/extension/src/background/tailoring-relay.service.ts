import {
  BYOK_ERROR_CODE,
  type JobDetailResponse,
  type TailoredCoverLetterResponse,
  type TailoredResumeResponse,
} from '@runglane/shared-types';
import {
  authorizedExtensionBinaryFetch,
  authorizedExtensionFetch,
  ExtensionApiError,
  hasStoredAuthToken,
  type ExtensionBinaryResponse,
} from './auth-session.service';
import {
  mutateTabState,
  type TabTailoredMaterialsState,
  type TailoredMaterialSlotState,
} from './tab-state.store';

export const TAILORING_CACHE_TIMEOUT_MS = 20000;
export const TAILORING_GENERATE_TIMEOUT_MS = 90000;
export const TAILORING_PDF_TIMEOUT_MS = 30000;

export type BuiltInMaterialKey = 'coverLetter' | 'tailoredResume';

export interface MaterialRelayDescriptor<TResult = unknown> {
  key: string;
  generateEndpoint: (jobId: string) => string;
  /** Omit for text-only generated materials (e.g., future open-ended application questions). */
  pdfEndpoint?: (jobId: string) => string;
  defaultPdfFilename?: string;
  buildGenerateBody?: (options: {
    regenerate: boolean;
    input?: Record<string, unknown>;
  }) => unknown;
  extractCached?: (detail: JobDetailResponse) => TResult | null;
}

export const MATERIAL_GENERATORS: Record<string, MaterialRelayDescriptor> = {
  coverLetter: {
    key: 'coverLetter',
    generateEndpoint: (jobId) => `/jobs/${encodeURIComponent(jobId)}/cover-letter`,
    pdfEndpoint: (jobId) => `/jobs/${encodeURIComponent(jobId)}/cover-letter/pdf`,
    defaultPdfFilename: 'cover-letter.pdf',
    buildGenerateBody: ({ regenerate }) => ({ regenerate }),
    extractCached: (detail): TailoredCoverLetterResponse | null =>
      detail.tailoredDocuments?.coverLetter ?? null,
  },
  tailoredResume: {
    key: 'tailoredResume',
    generateEndpoint: (jobId) => `/jobs/${encodeURIComponent(jobId)}/tailored-resume`,
    pdfEndpoint: (jobId) => `/jobs/${encodeURIComponent(jobId)}/tailored-resume/pdf`,
    defaultPdfFilename: 'tailored-resume.pdf',
    buildGenerateBody: ({ regenerate }) => ({ regenerate }),
    extractCached: (detail): TailoredResumeResponse | null =>
      detail.tailoredDocuments?.tailoredResume ?? null,
  },
};

const inFlightCacheLoads = new Map<string, Promise<TabTailoredMaterialsState | null>>();
const inFlightGenerations = new Map<string, Promise<unknown>>();

function resolveDescriptor(key: string): MaterialRelayDescriptor {
  const descriptor = Object.prototype.hasOwnProperty.call(MATERIAL_GENERATORS, key)
    ? MATERIAL_GENERATORS[key]
    : undefined;
  if (!descriptor) {
    throw new Error(`Unknown tailored material key: "${key}"`);
  }
  return descriptor;
}

function getOrCreateMaterialsState(
  existing: TabTailoredMaterialsState | null | undefined,
  jobId: string,
): TabTailoredMaterialsState {
  if (existing && existing.jobId === jobId) {
    return existing;
  }
  return {
    jobId,
    items: {},
    cacheLoaded: false,
    cacheError: null,
  };
}

function getErrorCode(err: unknown): string | undefined {
  if (err instanceof ExtensionApiError) {
    if (err.errorCode) return err.errorCode;
    if (err.statusCode === 428) return BYOK_ERROR_CODE.KEY_REQUIRED;
  }
  return undefined;
}

function isTabStillOnJob(existingJobId: string | undefined, targetJobId: string): boolean {
  // Discard stale responses if the tab switched to a different persisted job
  return !existingJobId || existingJobId === targetJobId;
}

export async function handleLoadTailoredMaterials(
  tabId: number,
  jobId: string,
): Promise<TabTailoredMaterialsState | null> {
  if (!jobId?.trim()) {
    throw new Error('Missing job ID for loading tailored materials.');
  }
  if (!(await hasStoredAuthToken())) {
    return null;
  }

  const cacheKey = `${tabId}:${jobId}`;
  const existingLoad = inFlightCacheLoads.get(cacheKey);
  if (existingLoad) {
    return existingLoad;
  }

  const loadPromise = (async (): Promise<TabTailoredMaterialsState | null> => {
    const cacheableDescriptors = Object.values(MATERIAL_GENERATORS).filter((d) =>
      Boolean(d.extractCached),
    );

    await mutateTabState(tabId, (existing) => {
      if (!isTabStillOnJob(existing.saveResult?.job?.id, jobId)) {
        return null;
      }
      const current = getOrCreateMaterialsState(existing.tailoredMaterials, jobId);
      const nextItems: Record<string, TailoredMaterialSlotState<unknown>> = { ...current.items };
      for (const descriptor of cacheableDescriptors) {
        const slot = nextItems[descriptor.key];
        if (!slot || slot.status === 'idle') {
          nextItems[descriptor.key] = { status: 'loading', data: null, error: null };
        }
      }
      return {
        tailoredMaterials: {
          ...current,
          items: nextItems,
          cacheError: null,
        },
      };
    });

    let detail: JobDetailResponse;
    try {
      detail = await authorizedExtensionFetch<JobDetailResponse>(
        `/search/jobs/${encodeURIComponent(jobId)}/detail`,
        { method: 'GET' },
        { strictJwt: true, requireAuth: true, timeoutMs: TAILORING_CACHE_TIMEOUT_MS },
      );
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err || 'Failed to load drafts');
      await mutateTabState(tabId, (existing) => {
        if (!isTabStillOnJob(existing.saveResult?.job?.id, jobId)) {
          return null;
        }
        const current = getOrCreateMaterialsState(existing.tailoredMaterials, jobId);
        const nextItems: Record<string, TailoredMaterialSlotState<unknown>> = { ...current.items };
        for (const descriptor of cacheableDescriptors) {
          if (nextItems[descriptor.key]?.status === 'loading') {
            nextItems[descriptor.key] = { status: 'idle', data: null, error: null };
          }
        }
        return {
          tailoredMaterials: {
            ...current,
            items: nextItems,
            cacheLoaded: true,
            cacheError: errorMsg,
          },
        };
      });
      throw err instanceof Error ? err : new Error(errorMsg);
    }

    let snapshot: TabTailoredMaterialsState | null = null;
    await mutateTabState(tabId, (existing) => {
      if (!isTabStillOnJob(existing.saveResult?.job?.id, jobId)) {
        return null;
      }
      const current = getOrCreateMaterialsState(existing.tailoredMaterials, jobId);
      const nextItems: Record<string, TailoredMaterialSlotState<unknown>> = { ...current.items };
      for (const descriptor of cacheableDescriptors) {
        const slot = nextItems[descriptor.key];
        // Never overwrite an active generation or already-completed draft
        if (slot && (slot.status === 'generating' || slot.status === 'ready')) {
          continue;
        }
        const cached = descriptor.extractCached?.(detail) ?? null;
        nextItems[descriptor.key] = cached
          ? { status: 'ready', data: cached, error: null }
          : { status: 'idle', data: null, error: null };
      }
      snapshot = {
        ...current,
        items: nextItems,
        cacheLoaded: true,
        cacheError: null,
      };
      return { tailoredMaterials: snapshot };
    });

    return snapshot;
  })().finally(() => {
    inFlightCacheLoads.delete(cacheKey);
  });

  inFlightCacheLoads.set(cacheKey, loadPromise);
  return loadPromise;
}

export async function handleGenerateTailoredMaterial<T = unknown>(
  tabId: number,
  jobId: string,
  key: string,
  options: { regenerate?: boolean; input?: Record<string, unknown> } = {},
): Promise<T> {
  if (!jobId?.trim()) {
    throw new Error('Analyze and save this job before generating tailored materials.');
  }
  const descriptor = resolveDescriptor(key);
  const regenerate = Boolean(options.regenerate);
  const lockKey = `${jobId}:${key}`;

  await mutateTabState(tabId, (existing) => {
    if (!isTabStillOnJob(existing.saveResult?.job?.id, jobId)) {
      return null;
    }
    const current = getOrCreateMaterialsState(existing.tailoredMaterials, jobId);
    const prevSlot = current.items[key];
    return {
      tailoredMaterials: {
        ...current,
        items: {
          ...current.items,
          [key]: {
            status: 'generating',
            data: prevSlot?.data ?? null,
            error: null,
            startedAt: prevSlot?.status === 'generating' ? prevSlot.startedAt : Date.now(),
          },
        },
      },
    };
  });

  const existingFlight = inFlightGenerations.get(lockKey);
  const flightPromise =
    existingFlight ??
    authorizedExtensionFetch<T>(
      descriptor.generateEndpoint(jobId),
      {
        method: 'POST',
        body: JSON.stringify(
          descriptor.buildGenerateBody
            ? descriptor.buildGenerateBody({ regenerate, input: options.input })
            : { regenerate },
        ),
      },
      {
        strictJwt: true,
        requireAuth: true,
        timeoutMs: TAILORING_GENERATE_TIMEOUT_MS,
      },
    ).finally(() => {
      inFlightGenerations.delete(lockKey);
    });

  if (!existingFlight) {
    inFlightGenerations.set(lockKey, flightPromise);
  }

  try {
    const result = (await flightPromise) as T;
    await mutateTabState(tabId, (existing) => {
      if (!isTabStillOnJob(existing.saveResult?.job?.id, jobId)) {
        return null;
      }
      const current = getOrCreateMaterialsState(existing.tailoredMaterials, jobId);
      return {
        tailoredMaterials: {
          ...current,
          items: {
            ...current.items,
            [key]: {
              status: 'ready',
              data: result,
              error: null,
            },
          },
        },
      };
    });
    return result;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err || 'Generation failed');
    const errorCode = getErrorCode(err);
    await mutateTabState(tabId, (existing) => {
      if (!isTabStillOnJob(existing.saveResult?.job?.id, jobId)) {
        return null;
      }
      const current = getOrCreateMaterialsState(existing.tailoredMaterials, jobId);
      const prevData = current.items[key]?.data ?? null;
      return {
        tailoredMaterials: {
          ...current,
          items: {
            ...current.items,
            [key]: {
              status: 'error',
              data: prevData,
              error: errMsg,
              ...(errorCode ? { errorCode } : {}),
            },
          },
        },
      };
    });
    throw err instanceof Error ? err : new Error(errMsg);
  }
}

export async function handleDownloadTailoredPdf(
  jobId: string,
  key: string,
): Promise<ExtensionBinaryResponse> {
  if (!jobId?.trim()) {
    throw new Error('Missing job ID for PDF download.');
  }
  const descriptor = resolveDescriptor(key);
  if (!descriptor.pdfEndpoint) {
    throw new Error(`PDF export is not available for "${key}".`);
  }
  return authorizedExtensionBinaryFetch(
    descriptor.pdfEndpoint(jobId),
    descriptor.defaultPdfFilename ?? 'document.pdf',
    {
      strictJwt: true,
      requireAuth: true,
      timeoutMs: TAILORING_PDF_TIMEOUT_MS,
    },
  );
}
