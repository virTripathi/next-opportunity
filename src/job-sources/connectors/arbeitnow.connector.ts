import { Injectable, Logger } from '@nestjs/common';
import { NormalizedJob } from '../../common/types';
import { StoredPreferences } from '../../preferences/preferences.repository';
import { JobSourceConnector } from '../contracts/job-source-connector';
import { inferSeniority, inferWorkMode, stripHtml } from '../../common/text-utils';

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

  async fetchJobs(_preferences: StoredPreferences): Promise<NormalizedJob[]> {
    try {
      this.logger.log(`Fetching public jobs from Arbeitnow API (${ArbeitnowConnector.API_URL})...`);

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 12000);

      const response = await fetch(ArbeitnowConnector.API_URL, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'NextOpportunity-OpenSource/1.0',
        },
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        this.logger.warn(`Arbeitnow API returned HTTP ${response.status}: ${response.statusText}`);
        return [];
      }

      const body = (await response.json()) as ArbeitnowApiResponse;
      if (!body?.data || !Array.isArray(body.data)) {
        this.logger.warn('Arbeitnow API returned unexpected payload structure');
        return [];
      }

      const normalizedJobs: NormalizedJob[] = body.data.map((item) => {
        const cleanDesc = stripHtml(item.description);
        const workMode = inferWorkMode(item.location, item.title, item.remote);
        const seniority = inferSeniority(item.title, cleanDesc);

        return {
          sourceId: this.sourceId,
          sourceJobId: item.slug,
          canonicalUrl: item.url,
          company: item.company_name?.trim() || 'Unknown Company',
          title: item.title?.trim() || 'Untitled Position',
          description: cleanDesc || null,
          location: item.location?.trim() || (item.remote ? 'Remote' : null),
          workMode,
          employmentType: 'full_time',
          seniority,
          postedAt: item.created_at ? new Date(item.created_at * 1000) : new Date(),
        };
      });

      this.logger.log(`ArbeitnowConnector: discovered ${normalizedJobs.length} normalized jobs`);
      return normalizedJobs;
    } catch (err: any) {
      this.logger.error(`Failed to fetch jobs from Arbeitnow: ${err.message}`);
      return [];
    }
  }
}
