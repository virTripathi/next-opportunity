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

interface HnAlgoliaStoryHit {
  objectID: string;
  title: string;
  created_at: string;
}

interface HnAlgoliaStoryResponse {
  hits: HnAlgoliaStoryHit[];
}

interface HnCommentItem {
  id: number;
  author: string;
  text?: string;
  created_at?: string;
  children?: HnCommentItem[];
}

interface HnItemResponse {
  id: number;
  title: string;
  children?: HnCommentItem[];
}

/**
 * HnWhoIsHiringConnector — fetches real-time startup & tech jobs from the monthly
 * Hacker News "Who is Hiring?" thread via the official Algolia search API.
 * 100% free, unauthenticated, zero API keys required.
 */
@Injectable()
export class HnWhoIsHiringConnector implements JobSourceConnector {
  readonly sourceId = 'hn-who-is-hiring';
  readonly displayName = 'Hacker News (Who is Hiring?)';

  private readonly logger = new Logger(HnWhoIsHiringConnector.name);
  static readonly STORY_SEARCH_URL =
    'https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&query=hiring';
  static readonly ITEM_BASE_URL = 'https://hn.algolia.com/api/v1/items';

  constructor(
    private readonly httpClient: HttpClientService = new HttpClientService(),
    private readonly discovery?: BoardDiscovery,
  ) {}

  async fetchJobs(_preferences: SearchPreferences<Date>): Promise<NormalizedJob[]> {
    try {
      this.logger.log('HnWhoIsHiringConnector: discovering latest monthly hiring thread...');

      // 1. Discover latest thread
      const storyRes = await this.httpClient.get<HnAlgoliaStoryResponse>(
        HnWhoIsHiringConnector.STORY_SEARCH_URL,
        {
          serviceName: 'HN-Algolia',
          headers: { Accept: 'application/json' },
          timeoutMs: 12000,
          maxRetries: 2,
        },
      );

      const storyData = storyRes.data;
      const latestStory = storyData.hits?.find((hit) => /who is hiring/i.test(hit.title));

      if (!latestStory) {
        this.logger.warn('Could not locate an active "Who is hiring?" story on Hacker News');
        return [];
      }

      const storyId = latestStory.objectID;
      this.logger.log(
        `Found HN thread: "${latestStory.title}" (ID: ${storyId}). Fetching comments...`,
      );

      // 2. Fetch comments for this thread
      const itemRes = await this.httpClient.get<HnItemResponse>(
        `${HnWhoIsHiringConnector.ITEM_BASE_URL}/${storyId}`,
        {
          serviceName: 'HN-Item',
          headers: { Accept: 'application/json' },
          timeoutMs: 15000,
          maxRetries: 2,
        },
      );

      const itemData = itemRes.data;
      const comments = itemData.children ?? [];

      this.logger.log(`Retrieved ${comments.length} top-level comments from HN thread.`);

      await this.discovery?.capture(comments.map((c) => c.text ?? '')).catch((err) => {
        throw new ConnectorError(this.sourceId, err.message, err);
      });
      // 3. Parse and normalize comments
      const normalizedJobs: NormalizedJob[] = [];

      for (const comment of comments.slice(0, 150)) {
        if (!comment.text || comment.text.trim().length < 40) {
          continue; // Skip empty or deleted comments
        }

        const parsed = this.parseHnComment(comment);
        if (parsed) {
          normalizedJobs.push(parsed);
        }
      }

      this.logger.log(
        `HnWhoIsHiringConnector: successfully normalized ${normalizedJobs.length} jobs`,
      );
      return normalizedJobs;
    } catch (err: any) {
      if (err instanceof ConnectorError) throw err;
      this.logger.error(`Failed to fetch HN Who is Hiring jobs: ${err.message}`);
      return [];
    }
  }

  /**
   * Parses Hacker News standard comment format:
   * e.g. "Acme Corp | Senior Backend Engineer | San Francisco, CA | REMOTE | Full-time | $150k"
   */
  private parseHnComment(comment: HnCommentItem): NormalizedJob | null {
    const rawClean = stripHtml(comment.text);
    if (!rawClean) return null;

    // Usually the first line or first paragraph contains the pipe-delimited summary
    const lines = rawClean
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const firstLine = lines[0] || rawClean.slice(0, 120);

    let company = comment.author;
    let title = 'Software Engineer';
    let location: string | null = null;
    const isRemote = /remote/i.test(firstLine) || /remote/i.test(rawClean.slice(0, 300));

    if (firstLine.includes('|')) {
      const parts = firstLine.split('|').map((p) => p.trim());
      if (parts[0]) company = parts[0];
      if (parts[1]) title = parts[1];
      if (parts[2]) location = parts[2];
    } else {
      // Fallback title detection
      const match = firstLine.match(
        /\b(?:senior|junior|lead|staff|principal|full[- ]?stack|backend|frontend|devops|engineer|developer|designer|manager)\b[^\n,.]*/i,
      );
      if (match) {
        title = match[0].trim();
      }
    }

    const workMode = inferWorkMode(location, title, isRemote, rawClean);
    const seniority = inferSeniority(title, rawClean);
    const rawSalary = extractSalaryFromText(rawClean);
    const canonicalUrl = `https://news.ycombinator.com/item?id=${comment.id}`;

    return {
      sourceId: this.sourceId,
      sourceJobId: String(comment.id),
      canonicalUrl,
      company: company.slice(0, 80),
      title: title.slice(0, 120),
      description: rawClean,
      location: location ? location.slice(0, 80) : isRemote ? 'Remote' : null,
      workMode,
      ...(rawSalary ? { rawSalary } : {}),
      employmentType: 'full_time',
      seniority,
      postedAt: comment.created_at ? new Date(comment.created_at) : new Date(),
    };
  }
}
