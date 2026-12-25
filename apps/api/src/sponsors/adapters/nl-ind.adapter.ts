import { Injectable } from '@nestjs/common';
import { HttpClientService } from '../../common/http/http-client.service';
import { stripHtml } from '../../common/text-utils';
import { NormalizedSponsorRecord, SponsorSourceAdapter } from '../contracts/sponsor-source-adapter';
import { normalizeCompanyForSponsorMatch } from '../sponsor-name-normalizer.util';

const IND_PUBLIC_REGISTER_WORK_URL = 'https://ind.nl/en/public-register-work';

export function parseNlIndHtml(html: string): NormalizedSponsorRecord[] {
  const records: NormalizedSponsorRecord[] = [];
  const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  const cellRegex = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;

  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRegex.exec(html)) !== null) {
    const rowHtml = rowMatch[1];
    const cells: string[] = [];
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRegex.exec(rowHtml)) !== null) {
      cells.push(stripHtml(cellMatch[1]).trim());
    }
    cellRegex.lastIndex = 0;

    if (cells.length < 2) continue;
    const legalName = cells[0];
    const kvkCandidate = cells[1].replace(/\s+/g, '');
    if (
      !legalName ||
      /^organisation|^name|^company/i.test(legalName) ||
      !/^\d{6,10}$/.test(kvkCandidate)
    ) {
      continue;
    }

    const normalizedName = normalizeCompanyForSponsorMatch(legalName);
    if (!normalizedName) continue;

    records.push({
      countryIso2: 'NL',
      sourceId: 'nl_ind',
      legalName,
      normalizedName,
      registryIdentifier: kvkCandidate,
      status: 'active',
      routes: ['Regular Labour & Highly Skilled Migrant (Kennismigrant)'],
    });
  }

  return records;
}

@Injectable()
export class NlIndSponsorAdapter extends SponsorSourceAdapter {
  readonly sourceId = 'nl_ind';
  readonly displayName = 'Netherlands IND Public Register of Recognised Sponsors';
  readonly countryIso2 = 'NL';
  readonly coverageType = 'active_register' as const;

  constructor(private readonly httpClient: HttpClientService) {
    super();
  }

  async fetchSponsors(): Promise<NormalizedSponsorRecord[]> {
    const res = await this.httpClient.get<string>(IND_PUBLIC_REGISTER_WORK_URL, {
      serviceName: 'NL-IND-Register',
      responseType: 'text',
      timeoutMs: 45_000,
      headers: {
        Accept: 'text/html',
        'User-Agent': 'runglane-SponsorSync/1.0',
      },
    });

    const records = parseNlIndHtml(res.data);
    if (records.length === 0) {
      throw new Error('IND public register HTML parsed 0 sponsor rows');
    }
    return records;
  }
}
