import { Injectable } from '@nestjs/common';
import { JobBoard } from '@prisma/client';
import { NormalizedJob } from '@runglane/shared-types';
import { z } from 'zod';
import { HttpClientService } from '../../common/http/http-client.service';
import {
  stripHtml,
  inferSeniority,
  inferWorkMode,
  extractSalaryFromText,
} from '../../common/text-utils';

const text = z.string().trim().min(1);
const url = text.url().regex(/^https?:\/\//i);
const date = z.coerce
  .date()
  .transform((d) => d.toISOString())
  .nullish();
const greenhouse = z.object({
  jobs: z.array(
    z.object({
      id: z.number().int(),
      title: text,
      absolute_url: url,
      company_name: z.string().nullish(),
      content: z.string().nullish(),
      location: z.object({ name: z.string() }).nullish(),
      first_published: date,
    }),
  ),
});
const lever = z.array(
  z.object({
    id: text,
    text,
    hostedUrl: url,
    applyUrl: url,
    createdAt: date,
    categories: z.object({ location: z.string().optional(), commitment: z.string().optional() }),
    workplaceType: z.string().optional(),
    descriptionPlain: z.string().nullish(),
    lists: z.array(z.object({ text: z.string(), content: z.string() })).optional(),
    additionalPlain: z.string().nullish(),
  }),
);
const ashby = z.object({ jobs: z.array(z.object({ isListed: z.boolean() }).passthrough()) });
const listed = z.object({
  id: text,
  title: text,
  jobUrl: url,
  applyUrl: url,
  location: z.string().nullish(),
  descriptionPlain: z.string().nullish(),
  employmentType: z.string().nullish(),
  workplaceType: z.string().nullish(),
  isRemote: z.boolean().nullish(),
  publishedAt: date,
});

type Board = Pick<JobBoard, 'sourceId' | 'slug' | 'region' | 'company'>;
type Posting = NormalizedJob<string> & { sourceJobId: string };
function employmentType(value?: string | null) {
  switch (value?.toLowerCase().replace(/[-_ ]/g, '')) {
    case 'fulltime':
      return 'full_time';
    case 'parttime':
      return 'part_time';
    case 'intern':
    case 'internship':
      return 'internship';
    case 'contract':
    case 'contractor':
      return 'contract';
    default:
      return value ?? null;
  }
}

function normalize(
  board: Board,
  fields: Pick<Posting, 'sourceJobId' | 'title' | 'canonicalUrl'> & Partial<Posting>,
  mode?: string | null,
): Posting {
  const description = stripHtml(fields.description) || null;
  const workplace = mode?.toLowerCase().replace('-', '');
  return {
    sourceId: board.sourceId,
    company: board.company || board.slug,
    location: null,

    postedAt: null,
    ...fields,
    employmentType: employmentType(fields.employmentType),
    description,
    seniority: inferSeniority(fields.title, description ?? ''),
    rawSalary: extractSalaryFromText(description ?? '') ?? null,
    workMode:
      workplace && ['remote', 'hybrid', 'onsite'].includes(workplace)
        ? workplace
        : inferWorkMode(fields.location, fields.title, false, description),
  };
}

@Injectable()
export class BoardApi {
  constructor(private readonly http: HttpClientService) {}
  async fetch(board: Board): Promise<Posting[]> {
    const slug = encodeURIComponent(board.slug);
    switch (board.sourceId) {
      case 'greenhouse': {
        const { data } = await this.http.get(
          'https://boards-api.greenhouse.io/v1/boards/' + slug + '/jobs?content=true',
        );
        return greenhouse.parse(data).jobs.map((j) =>
          normalize(board, {
            sourceJobId: String(j.id),
            title: j.title,
            company: j.company_name?.trim() || board.company || board.slug,
            canonicalUrl: j.absolute_url,
            applyUrl: j.absolute_url,
            location: j.location?.name ?? null,
            postedAt: j.first_published ?? null,
            description: j.content,
          }),
        );
      }
      case 'lever': {
        const host = board.region === 'eu' ? 'api.eu.lever.co' : 'api.lever.co';
        const { data } = await this.http.get(
          'https://' + host + '/v0/postings/' + slug + '?mode=json',
        );
        return lever.parse(data).map((j) =>
          normalize(
            board,
            {
              sourceJobId: j.id,
              title: j.text,
              canonicalUrl: j.hostedUrl,
              applyUrl: j.applyUrl,
              location: j.categories.location ?? null,
              employmentType: j.categories.commitment ?? null,
              postedAt: j.createdAt ?? null,
              description: [
                j.descriptionPlain,
                ...(j.lists ?? []).map((l) => l.text + '\n' + l.content),
                j.additionalPlain,
              ]
                .filter(Boolean)
                .join('\n'),
            },
            j.workplaceType,
          ),
        );
      }
      case 'ashby': {
        const { data } = await this.http.get(
          'https://api.ashbyhq.com/posting-api/job-board/' + slug,
        );
        return ashby
          .parse(data)
          .jobs.filter((j) => j.isListed)
          .map((raw) => {
            const j = listed.parse(raw);
            return normalize(
              board,
              {
                sourceJobId: j.id,
                title: j.title,
                canonicalUrl: j.jobUrl,
                applyUrl: j.applyUrl,
                location: j.location ?? null,
                employmentType: j.employmentType ?? null,
                description: j.descriptionPlain,
                postedAt: j.publishedAt ?? null,
              },
              j.workplaceType ?? (j.isRemote ? 'remote' : null),
            );
          });
      }
      default:
        throw new Error('Unknown board source ' + board.sourceId);
    }
  }
}
