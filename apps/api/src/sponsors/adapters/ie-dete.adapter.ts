import { Injectable } from '@nestjs/common';
import { HttpClientService } from '../../common/http/http-client.service';
import { NormalizedSponsorRecord, SponsorSourceAdapter } from '../contracts/sponsor-source-adapter';
import { normalizeCompanyForSponsorMatch, parseCsvRows } from '../sponsor-name-normalizer.util';

const IE_DETE_STATS_URL =
  'https://enterprise.gov.ie/en/what-we-do/workplace-and-skills/employment-permits/statistics/';

export function extractIeDeteCsvUrls(html: string): string[] {
  const urls = Array.from(
    html.matchAll(/href=["']([^"']*(?:company|companies|employer|permit)[^"']*\.csv)["']/gi),
  ).map((m) => (m[1].startsWith('http') ? m[1] : `https://enterprise.gov.ie${m[1]}`));
  return Array.from(new Set(urls));
}

export function parseIeDeteCsv(csvText: string): NormalizedSponsorRecord[] {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) return [];

  const headerIdx = rows.findIndex((r) => r.some((c) => /company|employer/i.test(c)));
  if (headerIdx === -1) return [];

  const header = rows[headerIdx].map((h) => h.toLowerCase());
  const empIdx = header.findIndex((h) => h.includes('company') || h.includes('employer'));
  const countyIdx = header.findIndex((h) => h.includes('county') || h.includes('location'));

  if (empIdx === -1) return [];

  const aggregated = new Map<string, NormalizedSponsorRecord>();
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const cols = rows[i];
    const legalName = (cols[empIdx] ?? '').trim();
    if (!legalName || /^total$/i.test(legalName)) continue;

    const normalizedName = normalizeCompanyForSponsorMatch(legalName);
    if (!normalizedName) continue;

    const county = countyIdx >= 0 ? (cols[countyIdx] ?? '').trim() || null : null;
    if (!aggregated.has(normalizedName)) {
      aggregated.set(normalizedName, {
        countryIso2: 'IE',
        sourceId: 'ie_dete',
        legalName,
        normalizedName,
        registryIdentifier: '',
        status: 'historical',
        routes: ['Employment Permit Issued (DETE)'],
        city: county,
      });
    }
  }

  return Array.from(aggregated.values());
}

@Injectable()
export class IeDeteSponsorAdapter extends SponsorSourceAdapter {
  readonly sourceId = 'ie_dete';
  readonly displayName = 'Ireland DETE Employment Permits Issued to Companies';
  readonly countryIso2 = 'IE';
  readonly coverageType = 'historical_dataset' as const;

  constructor(private readonly httpClient: HttpClientService) {
    super();
  }

  async fetchSponsors(): Promise<NormalizedSponsorRecord[]> {
    const pageRes = await this.httpClient.get<string>(IE_DETE_STATS_URL, {
      serviceName: 'IE-DETE-Stats',
      responseType: 'text',
      timeoutMs: 30_000,
    });

    const csvUrls = extractIeDeteCsvUrls(pageRes.data);
    if (csvUrls.length === 0) {
      throw new Error('No downloadable CSV tables found on Ireland DETE statistics page');
    }

    const records: NormalizedSponsorRecord[] = [];
    for (const csvUrl of csvUrls.slice(0, 2)) {
      const csvRes = await this.httpClient.get<string>(csvUrl, {
        serviceName: 'IE-DETE-CSV',
        responseType: 'text',
        timeoutMs: 30_000,
      });
      records.push(...parseIeDeteCsv(csvRes.data));
    }

    if (records.length === 0) {
      throw new Error('Ireland DETE CSV parsed 0 employer rows');
    }
    return records;
  }
}
