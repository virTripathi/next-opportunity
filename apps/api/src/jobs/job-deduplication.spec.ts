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

  describe('Deterministic URL Normalization & Tracking Stripping', () => {
    it('should produce identical deduplication keys regardless of UTM parameters', () => {
      const job1: NormalizedJob = {
        ...baseJob,
        canonicalUrl:
          'https://example.com/careers/123?utm_source=linkedin&utm_medium=job_alert&utm_campaign=summer26',
      };
      const job2: NormalizedJob = {
        ...baseJob,
        canonicalUrl:
          'https://example.com/careers/123?utm_source=google&utm_medium=cpc&fbclid=abcdef123',
      };
      const job3: NormalizedJob = {
        ...baseJob,
        canonicalUrl: 'https://example.com/careers/123',
      };

      expect(buildDeduplicationKey(job1)).toBe(buildDeduplicationKey(job2));
      expect(buildDeduplicationKey(job1)).toBe(buildDeduplicationKey(job3));
    });

    it('should sort remaining functional query parameters deterministically', () => {
      const job1: NormalizedJob = {
        ...baseJob,
        canonicalUrl: 'https://example.com/jobs?department=eng&location=sf',
      };
      const job2: NormalizedJob = {
        ...baseJob,
        canonicalUrl: 'https://example.com/jobs?location=sf&department=eng',
      };

      expect(buildDeduplicationKey(job1)).toBe(buildDeduplicationKey(job2));
    });

    it('should strip leading www and trailing slashes', () => {
      const job1: NormalizedJob = {
        ...baseJob,
        canonicalUrl: 'https://www.example.com/jobs/123/',
      };
      const job2: NormalizedJob = {
        ...baseJob,
        canonicalUrl: 'https://example.com/jobs/123',
      };

      expect(buildDeduplicationKey(job1)).toBe(buildDeduplicationKey(job2));
    });
  });

  describe('Platform-Specific Entity Extractors', () => {
    it('should resolve LinkedIn jobs to the same platform ID key from split-view search or direct view', () => {
      const jobSearch: NormalizedJob = {
        ...baseJob,
        canonicalUrl:
          'https://www.linkedin.com/jobs/search/?currentJobId=4258059731&keywords=react&refId=abc',
      };
      const jobView: NormalizedJob = {
        ...baseJob,
        canonicalUrl: 'https://www.linkedin.com/jobs/view/4258059731/?trackingId=xyz&midToken=123',
      };

      const keySearch = buildDeduplicationKey(jobSearch);
      const keyView = buildDeduplicationKey(jobView);

      expect(keySearch).toBe('linkedin::id::4258059731');
      expect(keyView).toBe('linkedin::id::4258059731');
      expect(keySearch).toBe(keyView);
    });

    it('should resolve Greenhouse jobs to greenhouse platform ID regardless of gh_src', () => {
      const job1: NormalizedJob = {
        ...baseJob,
        canonicalUrl: 'https://boards.greenhouse.io/stripe/jobs/56789?gh_src=linkedin_feed',
      };
      const job2: NormalizedJob = {
        ...baseJob,
        canonicalUrl: 'https://boards.greenhouse.io/stripe/jobs/56789',
      };

      expect(buildDeduplicationKey(job1)).toBe('greenhouse::id::56789');
      expect(buildDeduplicationKey(job2)).toBe('greenhouse::id::56789');
      expect(buildDeduplicationKey(job1)).toBe(buildDeduplicationKey(job2));
    });

    it('should resolve Indeed job keys (jk) deterministically', () => {
      const job1: NormalizedJob = {
        ...baseJob,
        canonicalUrl: 'https://www.indeed.com/viewjob?jk=1234abcd5678efgh&from=serp&vjs=3',
      };
      const job2: NormalizedJob = {
        ...baseJob,
        canonicalUrl: 'https://indeed.com/viewjob?jk=1234abcd5678efgh',
      };

      expect(buildDeduplicationKey(job1)).toBe('indeed::id::1234abcd5678efgh');
      expect(buildDeduplicationKey(job2)).toBe('indeed::id::1234abcd5678efgh');
    });

    it('should resolve Lever and Ashby UUIDs deterministically', () => {
      const leverJob: NormalizedJob = {
        ...baseJob,
        canonicalUrl:
          'https://jobs.lever.co/netflix/e4776104-e3c3-487e-ba3f-b6488d75e076?lever-source=linkedin',
      };
      const ashbyJob: NormalizedJob = {
        ...baseJob,
        canonicalUrl: 'https://jobs.ashbyhq.com/linear/a1b2c3d4-e5f6-7890-abcd-ef1234567890',
      };

      expect(buildDeduplicationKey(leverJob)).toBe(
        'lever::id::e4776104-e3c3-487e-ba3f-b6488d75e076',
      );
      expect(buildDeduplicationKey(ashbyJob)).toBe(
        'ashby::id::a1b2c3d4-e5f6-7890-abcd-ef1234567890',
      );
    });

    it('should isolate user-owned jobs with user:: prefix in deduplicationKey', () => {
      const userJob: NormalizedJob = {
        ...baseJob,
        ownerUserId: 'usr-999',
        canonicalUrl: 'https://www.linkedin.com/jobs/view/4258059731/',
      };
      expect(buildDeduplicationKey(userJob)).toBe('user::usr-999::linkedin::id::4258059731');
    });
  });
});
