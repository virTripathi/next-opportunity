import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { HttpClientService } from '../../common/http/http-client.service';
import { BoardDiscovery, candidate } from './board-discovery';
import { HnWhoIsHiringConnector } from '../connectors/hn-who-is-hiring.connector';

const listing = z.object({ platform: z.string(), companySlug: z.string(), company: z.string() });

@Injectable()
export class BoardFeeds {
  constructor(
    private readonly http: HttpClientService,
    private readonly discovery: BoardDiscovery,
  ) {}

  async publicList() {
    const repo = 'gubidonius/ats-job-boards-reference';
    const directory = await this.http.get(
      'https://api.github.com/repos/' + repo + '/contents/data',
    );
    const latest = z
      .array(z.object({ name: z.string() }))
      .parse(directory.data)
      .map((file) => file.name)
      .filter((name) => /^jobs-\d{4}-\d{2}-\d{2}\.json$/.test(name))
      .sort()
      .pop();
    if (!latest) throw new Error('No public job list found in ' + repo);
    const { data } = await this.http.get(
      'https://raw.githubusercontent.com/' + repo + '/HEAD/data/' + latest,
    );
    const unique = new Map<string, ReturnType<typeof candidate>>();
    for (const row of listing.array().nonempty().parse(data)) {
      const board = candidate(row.platform, row.companySlug, 'global', row.company);
      if (board) unique.set(board.id, board);
    }
    if (!unique.size) throw new Error('No supported boards in public job list');
    await this.discovery.register([...unique.values()]);
  }

  async hiringThreads(historical: boolean) {
    const { data } = await this.http.get(HnWhoIsHiringConnector.STORY_SEARCH_URL, {
      params: { hitsPerPage: 36 },
    });
    const stories = z
      .object({
        hits: z.array(z.object({ objectID: z.string().regex(/^\d+$/), title: z.string() })),
      })
      .parse(data);
    const threads = stories.hits
      .filter((hit) => /who is hiring/i.test(hit.title))
      .slice(0, historical ? 12 : 1);
    if (!threads.length) throw new Error('No HN hiring threads found');
    for (const story of threads) {
      const response = await this.http.get(
        HnWhoIsHiringConnector.ITEM_BASE_URL + '/' + story.objectID,
      );
      const { children } = z
        .object({ children: z.array(z.object({ text: z.string().nullish() })) })
        .parse(response.data);
      await this.discovery.capture(children.map((c) => c.text ?? ''));
    }
  }
}
