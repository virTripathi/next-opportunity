import { Injectable } from '@nestjs/common';
import { HttpClientService } from '../../common/http/http-client.service';
import { stripHtml } from '../../common/text-utils';
import { NormalizedSponsorRecord, SponsorSourceAdapter } from '../contracts/sponsor-source-adapter';
import { normalizeCompanyForSponsorMatch } from '../sponsor-name-normalizer.util';

const DK_SIRI_URL = 'https://www.nyidanmark.dk/en-GB/Words-and-concepts/SIRI/Certified-companies/';

export function parseDkSiriHtml(html: string): NormalizedSponsorRecord[] {
  const records: NormalizedSponsorRecord[] = [];
  const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  const cellRegex = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;

  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRegex.exec(html)) !== null) {
    const cells: string[] = [];
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRegex.exec(rowMatch[1])) !== null) {
      cells.push(stripHtml(cellMatch[1]).trim());
    }
    cellRegex.lastIndex = 0;

    if (cells.length < 2) continue;
    const legalName = cells[0];
    const cvr = cells[1].replace(/\s+/g, '');
    if (!legalName || !/^\d{6,10}$/.test(cvr)) continue;

    const normalizedName = normalizeCompanyForSponsorMatch(legalName);
    if (!normalizedName) continue;

    records.push({
      countryIso2: 'DK',
      sourceId: 'dk_siri',
      legalName,
      normalizedName,
      registryIdentifier: cvr,
      status: 'active',
      routes: ['SIRI Fast-Track Certified'],
    });
  }

  return records;
}

@Injectable()
export class DkSiriSponsorAdapter extends SponsorSourceAdapter {
  readonly sourceId = 'dk_siri';
  readonly displayName = 'Denmark SIRI Certified Companies (Fast-Track)';
  readonly countryIso2 = 'DK';
  readonly coverageType = 'active_register' as const;

  constructor(private readonly httpClient: HttpClientService) {
    super();
  }

  async fetchSponsors(): Promise<NormalizedSponsorRecord[]> {
    const res = await this.httpClient.get<string>(DK_SIRI_URL, {
      serviceName: 'DK-SIRI-Certified',
      responseType: 'text',
      timeoutMs: 30_000,
    });

    const records = parseDkSiriHtml(res.data);
    if (records.length === 0) {
      throw new Error('Denmark SIRI certified companies page parsed 0 rows');
    }
    return records;
  }
}
