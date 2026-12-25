import { BoardDiscovery } from '../boards/board-discovery';
import { ConnectorError } from '../../common/errors';
import { Injectable, Logger } from '@nestjs/common';
import { NormalizedJob, SearchPreferences } from '@runglane/shared-types';
import { JobSourceConnector } from '../contracts/job-source-connector';
import { extractSalaryFromText, inferSeniority, stripHtml } from '../../common/text-utils';
import { HttpClientService } from '../../common/http/http-client.service';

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

  constructor(
    private readonly httpClient: HttpClientService = new HttpClientService(),
    private readonly discovery?: BoardDiscovery,
  ) {}

  async fetchJobs(_preferences: SearchPreferences<Date>): Promise<NormalizedJob[]> {
    try {
      this.logger.log(
        `Fetching remote tech jobs from Remotive API (${RemotiveConnector.API_URL})...`,
      );

      const res = await this.httpClient.get<RemotiveApiResponse>(RemotiveConnector.API_URL, {
        serviceName: 'Remotive',
        headers: {
          Accept: 'application/json',
          'User-Agent': 'runglane-OpenSource/1.0',
        },
        timeoutMs: 12000,
        maxRetries: 2,
      });

      const body = res.data;
      if (!body?.jobs || !Array.isArray(body.jobs)) {
        this.logger.warn('Remotive API returned unexpected payload structure');
        return [];
      }

      await this.discovery
        ?.capture(body.jobs.flatMap((item) => [item.url, item.description]))
        .catch((err) => {
          throw new ConnectorError(this.sourceId, err.message, err);
        });
      const normalizedJobs: NormalizedJob[] = body.jobs.map((item) => {
        const cleanDesc = stripHtml(item.description);
        const seniority = inferSeniority(item.title, cleanDesc);
        const rawSalary = item.salary?.trim() || extractSalaryFromText(cleanDesc);

        return {
          sourceId: this.sourceId,
          sourceJobId: String(item.id),
          canonicalUrl: item.url,
          company: item.company_name?.trim() || 'Unknown Company',
          title: item.title?.trim() || 'Untitled Position',
          description: cleanDesc || null,
          location: item.candidate_required_location?.trim() || 'Remote',
          workMode: 'remote',
          ...(rawSalary ? { rawSalary } : {}),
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
      if (err instanceof ConnectorError) throw err;
      this.logger.error(`Failed to fetch jobs from Remotive: ${err.message}`);
      return [];
    }
  }
}
