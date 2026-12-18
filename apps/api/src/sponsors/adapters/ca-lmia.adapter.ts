import { Injectable } from '@nestjs/common';
import { HttpClientService } from '../../common/http/http-client.service';
import { NormalizedSponsorRecord, SponsorSourceAdapter } from '../contracts/sponsor-source-adapter';
import { normalizeCompanyForSponsorMatch, parseCsvRows } from '../sponsor-name-normalizer.util';

const OPEN_CANADA_CKAN_URL =
  'https://open.canada.ca/data/en/api/3/action/package_show?id=90fed587-1364-4f33-a9ee-208181dc0b97';

interface CkanResource {
  format?: string;
  url?: string;
  name?: string;
  created?: string;
}

interface CkanPackageResponse {
  success?: boolean;
  result?: {
    resources?: CkanResource[];
  };
}

export function extractLatestCanadaLmiaCsvUrls(
  payload: CkanPackageResponse,
  maxFiles = 2,
): string[] {
  const resources = payload?.result?.resources ?? [];
  return resources
    .filter(
      (r) =>
        typeof r.url === 'string' &&
        (r.format?.toUpperCase() === 'CSV' || /\.csv(\?|$)/i.test(r.url)),
    )
    .sort((a, b) => (b.created ?? '').localeCompare(a.created ?? ''))
    .slice(0, maxFiles)
    .map((r) => r.url!)
    .filter(Boolean);
}

export function parseCaLmiaCsv(csvText: string): NormalizedSponsorRecord[] {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) return [];

  // Open Canada LMIA CSVs sometimes have title banner lines before the real header
  const headerIdx = rows.findIndex((r) =>
    r.some((c) => /employer/i.test(c) && !/positive lmia/i.test(c)),
  );
  if (headerIdx === -1) return [];

  const header = rows[headerIdx].map((h) => h.toLowerCase());
  const empIdx = header.findIndex((h) => h.includes('employer'));
  const provIdx = header.findIndex((h) => h.includes('province') || h.includes('territory'));
  const streamIdx = header.findIndex((h) => h.includes('stream') || h.includes('program'));

  if (empIdx === -1) return [];

  const aggregated = new Map<string, NormalizedSponsorRecord>();
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const cols = rows[i];
    const legalName = (cols[empIdx] ?? '').trim();
    if (!legalName) continue;

    const normalizedName = normalizeCompanyForSponsorMatch(legalName);
    if (!normalizedName) continue;

    const province = provIdx >= 0 ? (cols[provIdx] ?? '').trim() || null : null;
    const stream = streamIdx >= 0 ? (cols[streamIdx] ?? '').trim() : 'TFWP LMIA';

    const existing = aggregated.get(normalizedName);
    if (existing) {
      if (stream && !existing.routes.includes(stream)) {
        existing.routes.push(stream);
      }
    } else {
      aggregated.set(normalizedName, {
        countryIso2: 'CA',
        sourceId: 'ca_lmia',
        legalName,
        normalizedName,
        registryIdentifier: '',
        status: 'historical',
        routes: stream ? [stream] : ['TFWP Positive LMIA'],
        city: province,
      });
    }
  }

  return Array.from(aggregated.values());
}

@Injectable()
export class CaLmiaSponsorAdapter extends SponsorSourceAdapter {
  readonly sourceId = 'ca_lmia';
  readonly displayName = 'Canada ESDC Positive LMIA Employers Dataset';
  readonly countryIso2 = 'CA';
  readonly coverageType = 'historical_dataset' as const;

  constructor(private readonly httpClient: HttpClientService) {
    super();
  }

  async fetchSponsors(): Promise<NormalizedSponsorRecord[]> {
    const pkgRes = await this.httpClient.get<CkanPackageResponse>(OPEN_CANADA_CKAN_URL, {
      serviceName: 'OpenCanada-CKAN',
      timeoutMs: 25_000,
    });

    const csvUrls = extractLatestCanadaLmiaCsvUrls(pkgRes.data, 2);
    if (csvUrls.length === 0) {
      throw new Error('No CSV resources found in Open Canada Positive LMIA CKAN package');
    }

    const allRecords: NormalizedSponsorRecord[] = [];
    for (const csvUrl of csvUrls) {
      const csvRes = await this.httpClient.get<string>(csvUrl, {
        serviceName: 'OpenCanada-LMIA-CSV',
        responseType: 'text',
        timeoutMs: 45_000,
      });
      allRecords.push(...parseCaLmiaCsv(csvRes.data));
    }

    if (allRecords.length === 0) {
      throw new Error('Canada LMIA CSV resources parsed 0 employer rows');
    }
    return allRecords;
  }
}
