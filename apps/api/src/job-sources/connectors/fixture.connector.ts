import { Injectable, Logger } from '@nestjs/common';
import { NormalizedJob } from '../../common/types';
import { StoredPreferences } from '../../preferences/preferences.repository';
import { JobSourceConnector } from '../contracts/job-source-connector';

/**
 * FIXTURE CONNECTOR — FOR DEVELOPMENT AND TESTING ONLY
 *
 * Returns deterministic, hard-coded job listings.
 * This connector does NOT make real network requests and does NOT represent
 * real job opportunities.
 *
 * Purpose:
 * - Proves the end-to-end vertical slice without external dependencies
 * - Enables reliable unit and integration tests
 * - Can be used when developing new features without network access
 *
 * To add a real connector:
 * 1. Create a new class in src/job-sources/connectors/ implementing JobSourceConnector
 * 2. Register it in JobSourcesModule providers
 * 3. Add its sourceId to ENABLED_JOB_SOURCES in your .env
 */
@Injectable()
export class FixtureConnector implements JobSourceConnector {
  readonly sourceId = 'fixture';
  readonly displayName = 'Fixture (Development Only)';

  private readonly logger = new Logger(FixtureConnector.name);

  async fetchJobs(_preferences: StoredPreferences): Promise<NormalizedJob[]> {
    this.logger.debug('FixtureConnector: returning deterministic fixture jobs');

    return FIXTURE_JOBS;
  }
}

/**
 * Deterministic fixture job listings.
 * These represent a stable set used for testing deduplication,
 * normalization, ranking, and persistence behavior.
 */
const FIXTURE_JOBS: NormalizedJob[] = [
  {
    sourceId: 'fixture',
    sourceJobId: 'fixture-001',
    canonicalUrl: 'https://example-fixture.local/jobs/1',
    company: 'Acme Corp',
    title: 'Senior Backend Engineer',
    description:
      'We are looking for a senior backend engineer with expertise in Node.js and TypeScript. ' +
      'You will design and build scalable APIs for our platform.',
    location: 'San Francisco, CA',
    workMode: 'remote',
    employmentType: 'full_time',
    seniority: 'senior',
    postedAt: new Date('2025-01-10T00:00:00Z'),
  },
  {
    sourceId: 'fixture',
    sourceJobId: 'fixture-002',
    canonicalUrl: 'https://example-fixture.local/jobs/2',
    company: 'Beta Startup',
    title: 'Full Stack Developer',
    description:
      'Join our small team building a modern SaaS product. ' +
      'Strong React and Node.js skills required.',
    location: 'New York, NY',
    workMode: 'hybrid',
    employmentType: 'full_time',
    seniority: 'mid',
    postedAt: new Date('2025-01-09T00:00:00Z'),
  },
  {
    sourceId: 'fixture',
    sourceJobId: 'fixture-003',
    canonicalUrl: 'https://example-fixture.local/jobs/3',
    company: 'Global Tech Inc',
    title: 'Software Engineer – Platform',
    description: 'Platform engineering role focused on developer tooling and infrastructure.',
    location: null,
    workMode: 'remote',
    employmentType: 'full_time',
    seniority: 'mid',
    postedAt: null,
  },
  {
    sourceId: 'fixture',
    sourceJobId: 'fixture-004',
    canonicalUrl: 'https://example-fixture.local/jobs/4',
    company: 'Consulting Partners LLC',
    title: 'Contract Node.js Developer',
    description: null, // Deliberately no description — tests nullable normalization
    location: 'Remote',
    workMode: 'remote',
    employmentType: 'contract',
    seniority: null,
    postedAt: new Date('2025-01-08T00:00:00Z'),
  },
  {
    sourceId: 'fixture',
    sourceJobId: 'fixture-005',
    canonicalUrl: 'https://example-fixture.local/jobs/5',
    company: 'Acme Corp',
    title: 'Lead Software Architect',
    description: 'Define technical direction for Acme Corp engineering organization.',
    location: 'San Francisco, CA',
    workMode: 'onsite',
    employmentType: 'full_time',
    seniority: 'lead',
    postedAt: new Date('2025-01-07T00:00:00Z'),
  },
];
