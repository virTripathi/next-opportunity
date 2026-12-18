import { Injectable } from '@nestjs/common';
import { HttpClientService } from '../../common/http/http-client.service';
import { NormalizedSponsorRecord, SponsorSourceAdapter } from '../contracts/sponsor-source-adapter';
import { normalizeCompanyForSponsorMatch, parseCsvRows } from '../sponsor-name-normalizer.util';

const USCIS_DATA_HUB_FILES_URL =
  'https://www.uscis.gov/tools/reports-and-studies/h-1b-employer-data-hub';

export function extractLatestUsH1bCsvUrl(html: string): string | null {
  const matches = Array.from(html.matchAll(/href=["']([^"']*h1b[^"']*\.csv)["']/gi)).map(
    (m) => m[1],
  );
  if (matches.length === 0) {
    const genericCsv = html.match(/href=["']([^"']*employer[^"']*\.csv)["']/i);
    if (!genericCsv) return null;
    return genericCsv[1].startsWith('http')
      ? genericCsv[1]
      : `https://www.uscis.gov${genericCsv[1]}`;
  }
  matches.sort().reverse();
  const top = matches[0];
  return top.startsWith('http') ? top : `https://www.uscis.gov${top}`;
}

export function parseUsH1bCsv(csvText: string): NormalizedSponsorRecord[] {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) return [];

  const header = rows[0].map((h) => h.toLowerCase());
  const empIdx = header.findIndex((h) => h.includes('employer'));
  const cityIdx = header.findIndex((h) => h.includes('city'));
  const stateIdx = header.findIndex((h) => h.includes('state'));
  const taxIdx = header.findIndex((h) => h.includes('tax id'));
  const initAppIdx = header.findIndex((h) => h.includes('initial approval'));
  const contAppIdx = header.findIndex((h) => h.includes('continuing approval'));

  if (empIdx === -1) return [];

  const aggregated = new Map<string, NormalizedSponsorRecord & { totalApprovals: number }>();

  for (let i = 1; i < rows.length; i++) {
    const cols = rows[i];
    const legalName = (cols[empIdx] ?? '').trim();
    if (!legalName) continue;

    const initialApprovals =
      initAppIdx >= 0 ? Number.parseInt((cols[initAppIdx] ?? '0').replace(/,/g, ''), 10) || 0 : 0;
    const continuingApprovals =
      contAppIdx >= 0 ? Number.parseInt((cols[contAppIdx] ?? '0').replace(/,/g, ''), 10) || 0 : 0;
    const totalApprovals = initialApprovals + continuingApprovals;
    if ((initAppIdx >= 0 || contAppIdx >= 0) && totalApprovals <= 0) {
      continue;
    }

    const normalizedName = normalizeCompanyForSponsorMatch(legalName);
    if (!normalizedName) continue;

    const city = cityIdx >= 0 ? (cols[cityIdx] ?? '').trim() : '';
    const state = stateIdx >= 0 ? (cols[stateIdx] ?? '').trim() : '';
    const taxId = taxIdx >= 0 ? (cols[taxIdx] ?? '').trim() : '';

    const existing = aggregated.get(normalizedName);
    if (existing) {
      existing.totalApprovals += totalApprovals;
      existing.routes = [`H-1B (${existing.totalApprovals} approvals)`];
    } else {
      aggregated.set(normalizedName, {
        countryIso2: 'US',
        sourceId: 'us_uscis',
        legalName,
        normalizedName,
        registryIdentifier: taxId,
        status: 'historical',
        totalApprovals,
        routes: [totalApprovals > 0 ? `H-1B (${totalApprovals} approvals)` : 'H-1B Petitioner'],
        city: [city, state].filter(Boolean).join(', ') || null,
      });
    }
  }

  return Array.from(aggregated.values()).map(({ totalApprovals, ...rec }) => ({
    ...rec,
    meta: { totalApprovals },
  }));
}

@Injectable()
export class UsUscisSponsorAdapter extends SponsorSourceAdapter {
  readonly sourceId = 'us_uscis';
  readonly displayName = 'USCIS H-1B Employer Data Hub';
  readonly countryIso2 = 'US';
  readonly coverageType = 'historical_dataset' as const;

  constructor(private readonly httpClient: HttpClientService) {
    super();
  }

  async fetchSponsors(): Promise<NormalizedSponsorRecord[]> {
    const pageRes = await this.httpClient.get<string>(USCIS_DATA_HUB_FILES_URL, {
      serviceName: 'USCIS-H1B-Page',
      responseType: 'text',
      timeoutMs: 30_000,
    });

    const csvUrl = extractLatestUsH1bCsvUrl(pageRes.data);
    if (!csvUrl) {
      throw new Error('Could not locate USCIS H-1B CSV download link');
    }

    const csvRes = await this.httpClient.get<string>(csvUrl, {
      serviceName: 'USCIS-H1B-CSV',
      responseType: 'text',
      timeoutMs: 60_000,
    });

    const records = parseUsH1bCsv(csvRes.data);
    if (records.length === 0) {
      throw new Error('USCIS H-1B CSV parsed 0 approved employer rows');
    }
    return records;
  }
}
