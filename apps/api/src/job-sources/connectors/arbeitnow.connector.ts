import { BoardDiscovery } from '../boards/board-discovery';
import { ConnectorError } from '../../common/errors';
import { Injectable, Logger } from '@nestjs/common';
import { NormalizedJob, SearchPreferences } from '@runglane/shared-types';
import { JobSourceConnector } from '../contracts/job-source-connector';
import {
  extractSalaryFromText,
  inferSeniority,
  inferWorkMode,
  stripHtml,
} from '../../common/text-utils';
import { HttpClientService } from '../../common/http/http-client.service';

interface ArbeitnowJobItem {
  slug: string;
  company_name: string;
  title: string;
  description: string;
  remote: boolean;
  url: string;
  tags: string[];
  job_types: string[];
  location: string;
  created_at: number; // Unix timestamp in seconds
}

interface ArbeitnowApiResponse {
  data: ArbeitnowJobItem[];
  links?: {
    next?: string | null;
  };
}

/**
 * ArbeitnowConnector — fetches real-time jobs from the open Arbeitnow Job Board API.
 * 100% free, unauthenticated, zero API key required.
 */
@Injectable()
export class ArbeitnowConnector implements JobSourceConnector {
  readonly sourceId = 'arbeitnow';
  readonly displayName = 'Arbeitnow (Public API)';

  private readonly logger = new Logger(ArbeitnowConnector.name);
  private static readonly API_URL = 'https://www.arbeitnow.com/api/job-board-api';

  constructor(
    private readonly httpClient: HttpClientService = new HttpClientService(),
    private readonly discovery?: BoardDiscovery,
  ) {}

  async fetchJobs(_preferences: SearchPreferences<Date>): Promise<NormalizedJob[]> {
    try {
      this.logger.log(`Fetching public jobs from Arbeitnow API (${ArbeitnowConnector.API_URL})...`);

      const res = await this.httpClient.get<ArbeitnowApiResponse>(ArbeitnowConnector.API_URL, {
        serviceName: 'Arbeitnow',
        headers: {
          Accept: 'application/json',
          'User-Agent': 'runglane-OpenSource/1.0',
        },
        timeoutMs: 12000,
        maxRetries: 2,
      });

      const body = res.data;
      if (!body?.data || !Array.isArray(body.data)) {
        this.logger.warn('Arbeitnow API returned unexpected payload structure');
        return [];
      }

      await this.discovery
        ?.capture(body.data.flatMap((item) => [item.url, item.description]))
        .catch((err) => {
          throw new ConnectorError(this.sourceId, err.message, err);
        });
      const normalizedJobs: NormalizedJob[] = body.data.map((item) => {
        const cleanDesc = stripHtml(item.description);
        const workMode = inferWorkMode(item.location, item.title, item.remote, cleanDesc);
        const seniority = inferSeniority(item.title, cleanDesc);
        const rawSalary = extractSalaryFromText(cleanDesc);

        return {
          sourceId: this.sourceId,
          sourceJobId: item.slug,
          canonicalUrl: item.url,
          company: item.company_name?.trim() || 'Unknown Company',
          title: item.title?.trim() || 'Untitled Position',
          description: cleanDesc || null,
          location: item.location?.trim() || (item.remote ? 'Remote' : null),
          workMode,
          ...(rawSalary ? { rawSalary } : {}),
          employmentType: 'full_time',
          seniority,
          postedAt: item.created_at ? new Date(item.created_at * 1000) : new Date(),
        };
      });

      this.logger.log(`ArbeitnowConnector: discovered ${normalizedJobs.length} normalized jobs`);
      return normalizedJobs;
    } catch (err: any) {
      if (err instanceof ConnectorError) throw err;
      this.logger.error(`Failed to fetch jobs from Arbeitnow: ${err.message}`);
      return [];
    }
  }
}
