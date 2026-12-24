import { decodeHtmlEntitiesOnce } from '../../common/text-utils';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../storage/prisma.service';

import { providers, Provider, isBoardSource } from './providers';
const hosts = new Map<string, Provider>([
  ['boards.greenhouse.io', 'greenhouse'],
  ['job-boards.greenhouse.io', 'greenhouse'],
  ['jobs.lever.co', 'lever'],
  ['jobs.eu.lever.co', 'lever'],
  ['jobs.ashbyhq.com', 'ashby'],
]);

export function candidate(sourceId: string, slug: string, region = 'global', company?: string) {
  if (
    !isBoardSource(sourceId) ||
    !/^[a-z0-9][a-z0-9._-]{0,99}$/i.test(slug) ||
    /^(embed|leverdemo)$/i.test(slug)
  )
    return null;
  return { id: [sourceId, region, slug].join(':'), sourceId, region, slug, company };
}

export function* extractBoards(text: string) {
  for (const [link] of decodeHtmlEntitiesOnce(text).matchAll(/https?:\/\/[^\s"'<>()[\]]+/gi)) {
    const url = URL.parse(link);
    if (!url || url.username || url.password || url.port) continue;
    const provider = hosts.get(url.hostname);
    if (!provider) continue;
    const slug = url.pathname.startsWith('/embed/')
      ? url.searchParams.get('for')
      : url.pathname.split('/')[1];
    if (slug)
      yield candidate(provider, slug, url.hostname === 'jobs.eu.lever.co' ? 'eu' : 'global');
  }
}

@Injectable()
export class BoardDiscovery {
  readonly enabled: Provider[];
  constructor(
    private readonly db: PrismaService,
    config: ConfigService,
  ) {
    const sources = String(config.get('ENABLED_JOB_SOURCES'))
      .split(',')
      .map((s) => s.trim());
    this.enabled = providers.filter((p) => sources.includes(p));
  }

  async capture(texts: string[]) {
    if (this.enabled.length) await this.register(texts.flatMap((t) => [...extractBoards(t)]));
  }

  async register(boards: ReturnType<typeof candidate>[]) {
    const data = boards.filter(
      (b): b is NonNullable<typeof b> => !!b && this.enabled.some((p) => p === b.sourceId),
    );
    if (data.length) await this.db.jobBoard.createMany({ data, skipDuplicates: true });
  }
}
