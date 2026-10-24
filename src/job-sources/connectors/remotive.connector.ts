import { Injectable, Logger } from '@nestjs/common';
import { NormalizedJob } from '../../common/types';
import { StoredPreferences } from '../../preferences/preferences.repository';
import { JobSourceConnector } from '../contracts/job-source-connector';
import { inferSeniority, stripHtml } from '../../common/text-utils';

interface RemotiveJobItem {
  id: number | string;
  url: string;
  title: string;
  company_name: string;
  category: string;
  tags: string[];
  job_type: string;
  publication_date: string;
  candidate_required_location: string;
  salary: string;
  description: string;
}

interface RemotiveApiResponse {
  'job-count': number;
  jobs: RemotiveJobItem[];
}

/**
 * RemotiveConnector — fetches curated remote tech jobs from Remotive's open public API.
 * 100% free, unauthenticated, zero API key required.
 */
@Injectable()
export class RemotiveConnector implements JobSourceConnector {
  readonly sourceId = 'remotive';
  readonly displayName = 'Remotive (Remote Tech API)';

  private readonly logger = new Logger(RemotiveConnector.name);
  private static readonly API_URL = 'https://remotive.com/api/remote-jobs?category=software-dev';

  async fetchJobs(_preferences: StoredPreferences): Promise<NormalizedJob[]> {
    try {
      this.logger.log(
        `Fetching remote tech jobs from Remotive API (${RemotiveConnector.API_URL})...`,
      );

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 12000);

      const response = await fetch(RemotiveConnector.API_URL, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'NextOpportunity-OpenSource/1.0',
        },
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        this.logger.warn(`Remotive API returned HTTP ${response.status}: ${response.statusText}`);
        return [];
      }

      const body = (await response.json()) as RemotiveApiResponse;
      if (!body?.jobs || !Array.isArray(body.jobs)) {
        this.logger.warn('Remotive API returned unexpected payload structure');
        return [];
      }

      const normalizedJobs: NormalizedJob[] = body.jobs.map((item) => {
        const cleanDesc = stripHtml(item.description);
        const seniority = inferSeniority(item.title, cleanDesc);

        return {
          sourceId: this.sourceId,
          sourceJobId: String(item.id),
          canonicalUrl: item.url,
          company: item.company_name?.trim() || 'Unknown Company',
          title: item.title?.trim() || 'Untitled Position',
          description: cleanDesc || null,
          location: item.candidate_required_location?.trim() || 'Remote',
          workMode: 'remote',
          employmentType: 'full_time',
          seniority,
          postedAt: item.publication_date ? new Date(item.publication_date) : new Date(),
        };
      });

      this.logger.log(
        `RemotiveConnector: discovered ${normalizedJobs.length} normalized remote jobs`,
      );
      return normalizedJobs;
    } catch (err: any) {
      this.logger.error(`Failed to fetch jobs from Remotive: ${err.message}`);
      return [];
    }
  }
}
