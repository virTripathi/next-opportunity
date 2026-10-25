import { buildDeduplicationKey } from './job-deduplication';
import { NormalizedJob } from '@next-opportunity/shared-types';

const baseJob: NormalizedJob = {
  sourceId: 'arbeitnow',
  sourceJobId: null,
  canonicalUrl: 'https://example.com/jobs/123',
  company: 'Acme Corp',
  title: 'Senior Engineer',
  description: null,
  location: null,
  workMode: null,
  employmentType: null,
  seniority: null,
  postedAt: null,
};

describe('buildDeduplicationKey', () => {
  it('should use sourceId + sourceJobId when sourceJobId is present', () => {
    const job: NormalizedJob = { ...baseJob, sourceJobId: 'job-123' };
    const key = buildDeduplicationKey(job);
    expect(key).toBe('arbeitnow::id::job-123');
  });

  it('should produce the same key for the same sourceId + sourceJobId', () => {
    const job: NormalizedJob = { ...baseJob, sourceJobId: 'abc' };
    expect(buildDeduplicationKey(job)).toBe(buildDeduplicationKey({ ...job }));
  });

  it('should use normalized URL when no sourceJobId', () => {
    const job: NormalizedJob = {
      ...baseJob,
      sourceJobId: null,
      canonicalUrl: 'https://example.com/jobs/123/',
    };
    const key = buildDeduplicationKey(job);
    // Trailing slash should be stripped
    expect(key).toBe('url::https://example.com/jobs/123');
  });

  it('should normalize URL scheme and host to lowercase', () => {
    const job: NormalizedJob = {
      ...baseJob,
      sourceJobId: null,
      canonicalUrl: 'HTTPS://EXAMPLE.COM/jobs/123',
    };
    const key = buildDeduplicationKey(job);
    expect(key).toContain('https://example.com');
  });

  it('should produce the same key for equivalent URLs', () => {
    const job1: NormalizedJob = {
      ...baseJob,
      sourceJobId: null,
      canonicalUrl: 'https://example.com/jobs/123',
    };
    const job2: NormalizedJob = {
      ...baseJob,
      sourceJobId: null,
      canonicalUrl: 'https://example.com/jobs/123/',
    };
    expect(buildDeduplicationKey(job1)).toBe(buildDeduplicationKey(job2));
  });

  it('should produce different keys for different URLs', () => {
    const job1: NormalizedJob = {
      ...baseJob,
      sourceJobId: null,
      canonicalUrl: 'https://example.com/jobs/1',
    };
    const job2: NormalizedJob = {
      ...baseJob,
      sourceJobId: null,
      canonicalUrl: 'https://example.com/jobs/2',
    };
    expect(buildDeduplicationKey(job1)).not.toBe(buildDeduplicationKey(job2));
  });

  it('should fall back to hash when canonicalUrl is empty', () => {
    const job: NormalizedJob = {
      ...baseJob,
      sourceJobId: null,
      canonicalUrl: '',
    };
    const key = buildDeduplicationKey(job);
    expect(key).toMatch(/^hash::/);
  });

  it('should produce deterministic hash fallback keys', () => {
    const job: NormalizedJob = {
      ...baseJob,
      sourceJobId: null,
      canonicalUrl: '',
    };
    expect(buildDeduplicationKey(job)).toBe(buildDeduplicationKey({ ...job }));
  });

  it('should produce different hash keys for different companies', () => {
    const job1: NormalizedJob = {
      ...baseJob,
      sourceJobId: null,
      canonicalUrl: '',
      company: 'Company A',
    };
    const job2: NormalizedJob = {
      ...baseJob,
      sourceJobId: null,
      canonicalUrl: '',
      company: 'Company B',
    };
    expect(buildDeduplicationKey(job1)).not.toBe(buildDeduplicationKey(job2));
  });
});
