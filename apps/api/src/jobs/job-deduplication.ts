import { NormalizedJob, JobRecord } from '@next-opportunity/shared-types';
import crypto from 'crypto';

/**
 * Builds a stable deduplication key for a job.
 *
 * Strategy (in priority order):
 * 1. sourceId + sourceJobId   — most stable; preferred when the source provides an ID
 * 2. canonicalUrl             — stable for most public postings
 * 3. hash of sourceId + company + title — deterministic fallback for poorly-identified sources
 *
 * We do NOT collapse jobs that merely have similar titles.
 */
export function buildDeduplicationKey(job: NormalizedJob): string {
  const prefix = job.ownerUserId ? `user::${job.ownerUserId}::` : '';

  if (job.sourceJobId) {
    return `${prefix}${job.sourceId}::id::${job.sourceJobId}`;
  }

  if (job.canonicalUrl) {
    // Normalize the URL slightly (strip trailing slash, lowercase scheme+host)
    const normalized = normalizeUrl(job.canonicalUrl);
    return `${prefix}url::${normalized}`;
  }

  // Fallback: hash of source + company + title
  const payload = `${job.sourceId}|${job.company.toLowerCase()}|${job.title.toLowerCase()}`;
  const hash = crypto.createHash('sha256').update(payload).digest('hex').slice(0, 16);
  return `${prefix}hash::${hash}`;
}

function normalizeUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host.toLowerCase()}${parsed.pathname.replace(/\/$/, '')}${parsed.search}`;
  } catch {
    return url.toLowerCase();
  }
}

/**
 * Maps a Prisma Job row to a JobRecord domain object.
 * Kept here to avoid scattering Prisma-to-domain mapping across files.
 */
export function toJobRecord(row: {
  id: string;
  sourceId: string;
  sourceJobId: string | null;
  ownerUserId?: string | null;
  deduplicationKey: string;
  canonicalUrl: string;
  applyUrl?: string | null;
  rawSalary?: string | null;
  company: string;
  title: string;
  description: string | null;
  location: string | null;
  workMode: string | null;
  employmentType: string | null;
  seniority: string | null;
  postedAt: Date | null;
  firstSeenAt: Date;
  lastSeenAt: Date;
  createdAt: Date;
  updatedAt: Date;
}): JobRecord {
  return {
    id: row.id,
    sourceId: row.sourceId,
    sourceJobId: row.sourceJobId,
    ownerUserId: row.ownerUserId ?? null,
    deduplicationKey: row.deduplicationKey,
    canonicalUrl: row.canonicalUrl,
    applyUrl: row.applyUrl ?? null,
    rawSalary: row.rawSalary ?? null,
    company: row.company,
    title: row.title,
    description: row.description,
    location: row.location,
    workMode: row.workMode as JobRecord['workMode'],
    employmentType: row.employmentType as JobRecord['employmentType'],
    seniority: row.seniority as JobRecord['seniority'],
    postedAt: row.postedAt,
    firstSeenAt: row.firstSeenAt,
    lastSeenAt: row.lastSeenAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
