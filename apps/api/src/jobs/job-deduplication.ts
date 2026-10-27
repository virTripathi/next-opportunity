import { NormalizedJob, JobRecord } from '@next-opportunity/shared-types';
import crypto from 'crypto';

const TRACKING_PARAMS = new Set([
  // UTM parameters
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_id',
  'utm_reader',
  'utm_place',
  // Click identifiers
  'fbclid',
  'gclid',
  'msclkid',
  'dclid',
  'twclid',
  'ttclid',
  'li_fat_id',
  'igshid',
  'mc_cid',
  'mc_eid',
  // Referrals & session tokens
  'ref',
  'refid',
  'trackingid',
  'trk',
  'midtoken',
  'origin',
  'source',
  'context',
  'sessionid',
  'session_id',
  '_gl',
  '_ga',
  // ATS tracking queries
  'gh_src',
  'lever-source',
  'ashby_jid',
  'src',
  'iis',
  'iisn',
  // Search pagination / transient params
  'keywords',
  'position',
  'pagenum',
  'start',
  'from',
  'vjs',
]);

/**
 * Extracts platform-specific job identifiers from known job boards and ATS platforms.
 */
export function extractPlatformJobId(url: string): { platform: string; jobId: string } | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const path = parsed.pathname;

    // 1. LinkedIn
    if (host.includes('linkedin.com')) {
      const currentJobId = parsed.searchParams.get('currentJobId');
      if (currentJobId && /^\d+$/.test(currentJobId)) {
        return { platform: 'linkedin', jobId: currentJobId };
      }
      const viewMatch = path.match(/\/jobs\/view\/(\d+)/i);
      if (viewMatch) {
        return { platform: 'linkedin', jobId: viewMatch[1] };
      }
    }

    // 2. Indeed
    if (host.includes('indeed.com')) {
      const jk = parsed.searchParams.get('jk') || parsed.searchParams.get('vjk');
      if (jk && /^[a-z0-9_-]+$/i.test(jk)) {
        return { platform: 'indeed', jobId: jk.toLowerCase() };
      }
    }

    // 3. Greenhouse
    if (host.includes('greenhouse.io')) {
      const ghMatch = path.match(/\/jobs\/(\d+)/i);
      if (ghMatch) {
        return { platform: 'greenhouse', jobId: ghMatch[1] };
      }
    } else {
      const ghJid = parsed.searchParams.get('gh_jid');
      if (ghJid && /^\d+$/.test(ghJid)) {
        return { platform: 'greenhouse', jobId: ghJid };
      }
    }

    // 4. Lever
    if (host.includes('lever.co')) {
      const leverMatch = path.match(
        /\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})/i,
      );
      if (leverMatch) {
        return { platform: 'lever', jobId: leverMatch[1].toLowerCase() };
      }
    }

    // 5. Ashby
    if (host.includes('ashbyhq.com')) {
      const ashbyMatch = path.match(
        /\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})/i,
      );
      if (ashbyMatch) {
        return { platform: 'ashby', jobId: ashbyMatch[1].toLowerCase() };
      }
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Normalizes a URL by:
 * - Lowercasing protocol and hostname
 * - Stripping default ports and leading www.
 * - Stripping tracking/referral parameters (UTMs, refId, etc.)
 * - Stripping hash fragments
 * - Sorting remaining query parameters deterministically
 * - Stripping trailing slash
 */
export function normalizeJobUrl(url: string): string {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    const protocol = parsed.protocol.toLowerCase();
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const pathname = parsed.pathname.replace(/\/$/, '') || '/';

    // Remove tracking queries
    const cleanParams = new URLSearchParams();
    const sortedKeys = Array.from(parsed.searchParams.keys()).sort();

    for (const key of sortedKeys) {
      if (!TRACKING_PARAMS.has(key.toLowerCase())) {
        const val = parsed.searchParams.get(key);
        if (val !== null && val.trim().length > 0) {
          cleanParams.set(key, val);
        }
      }
    }

    const search = cleanParams.toString();
    const queryPart = search ? `?${search}` : '';

    return `${protocol}//${host}${pathname}${queryPart}`;
  } catch {
    return url.trim().toLowerCase().replace(/\/$/, '');
  }
}

export function normalizeCompany(name: string): string {
  return (name || '')
    .toLowerCase()
    .replace(/[.,/#!$%^&*;:{}=\-_`~()]/g, ' ')
    .replace(
      /\b(inc|llc|ltd|limited|corp|corporation|gmbh|technologies|technology|software|group|holdings)\b/g,
      '',
    )
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeTitle(title: string): string {
  return (title || '')
    .toLowerCase()
    .replace(/\[[^\]]*\]|\([^\)]*\)/g, ' ') // Strip bracketed tags e.g. (Remote), [US]
    .replace(/[.,/#!$%^&*;:{}=\-_`~()]/g, ' ')
    .replace(/\b(sr|sr\.)\b/g, 'senior')
    .replace(/\b(jr|jr\.)\b/g, 'junior')
    .replace(/\b(mgr)\b/g, 'manager')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Builds a stable deduplication key for a job.
 *
 * Strategy (in priority order):
 * 1. sourceId + sourceJobId   — explicit ID from source or platform
 * 2. platformId from URL      — recognized platform ID (LinkedIn, Indeed, Greenhouse, Lever, Ashby)
 * 3. normalized canonicalUrl  — clean URL without tracking parameters
 * 4. normalized hash          — normalized company + title fallback
 */
export function buildDeduplicationKey(job: NormalizedJob): string {
  const prefix = job.ownerUserId ? `user::${job.ownerUserId}::` : '';

  if (job.sourceJobId) {
    return `${prefix}${job.sourceId}::id::${job.sourceJobId}`;
  }

  if (job.canonicalUrl) {
    const platform = extractPlatformJobId(job.canonicalUrl);
    if (platform) {
      return `${prefix}${platform.platform}::id::${platform.jobId}`;
    }
    const normalized = normalizeJobUrl(job.canonicalUrl);
    return `${prefix}url::${normalized}`;
  }

  // Fallback: hash of source + normalized company + normalized title
  const normComp = normalizeCompany(job.company);
  const normTit = normalizeTitle(job.title);
  const payload = `${job.sourceId}|${normComp}|${normTit}`;
  const hash = crypto.createHash('sha256').update(payload).digest('hex').slice(0, 16);
  return `${prefix}hash::${hash}`;
}

export const normalizeUrl = normalizeJobUrl;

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
