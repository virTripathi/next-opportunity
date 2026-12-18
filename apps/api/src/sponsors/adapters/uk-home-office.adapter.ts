import { Injectable } from '@nestjs/common';
import { HttpClientService } from '../../common/http/http-client.service';
import { NormalizedSponsorRecord, SponsorSourceAdapter } from '../contracts/sponsor-source-adapter';
import { normalizeCompanyForSponsorMatch, parseCsvRows } from '../sponsor-name-normalizer.util';

const GOV_UK_CONTENT_API =
  'https://www.gov.uk/api/content/government/publications/register-of-licensed-sponsors-workers';

function collectCsvUrls(node: unknown, out: string[] = []): string[] {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) collectCsvUrls(item, out);
    return out;
  }
  const obj = node as Record<string, unknown>;
  if (typeof obj.url === 'string' && /\.csv(\?|$)/i.test(obj.url)) {
    out.push(obj.url);
  }
  for (const val of Object.values(obj)) {
    collectCsvUrls(val, out);
  }
  return out;
}

export function extractUkCsvUrlFromGovUkContent(payload: unknown): string | null {
  const candidates = collectCsvUrls(payload);
  return candidates[0] ?? null;
}

export function parseUkSponsorsCsv(csvText: string): NormalizedSponsorRecord[] {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) return [];

  const header = rows[0].map((h) => h.toLowerCase());
  const orgIdx = header.findIndex((h) => h.includes('organisation'));
  const cityIdx = header.findIndex((h) => h.includes('town') || h.includes('city'));
  const typeIdx = header.findIndex((h) => h.includes('type') || h.includes('rating'));
  const routeIdx = header.findIndex((h) => h.includes('route'));

  if (orgIdx === -1) return [];

  const aggregated = new Map<string, NormalizedSponsorRecord>();
  for (let i = 1; i < rows.length; i++) {
    const cols = rows[i];
    const legalName = (cols[orgIdx] ?? '').trim();
    if (!legalName) continue;

    const normalizedName = normalizeCompanyForSponsorMatch(legalName);
    if (!normalizedName) continue;

    const city = cityIdx >= 0 ? (cols[cityIdx] ?? '').trim() || null : null;
    const rating = typeIdx >= 0 ? (cols[typeIdx] ?? '').trim() : '';
    const route = routeIdx >= 0 ? (cols[routeIdx] ?? '').trim() : '';
    const routeLabel = [route, rating].filter(Boolean).join(' · ');

    const key = `${normalizedName}::${(city ?? '').toLowerCase()}`;
    const existing = aggregated.get(key);
    if (existing) {
      if (routeLabel && !existing.routes.includes(routeLabel)) {
        existing.routes.push(routeLabel);
      }
    } else {
      aggregated.set(key, {
        countryIso2: 'GB',
        sourceId: 'uk_home_office',
        legalName,
        normalizedName,
        registryIdentifier: city ? city.toLowerCase() : '',
        status: 'active',
        routes: routeLabel ? [routeLabel] : ['Skilled Worker'],
        city,
      });
    }
  }

  return Array.from(aggregated.values());
}

@Injectable()
export class UkHomeOfficeSponsorAdapter extends SponsorSourceAdapter {
  readonly sourceId = 'uk_home_office';
  readonly displayName = 'UK Home Office Register of Licensed Sponsors';
  readonly countryIso2 = 'GB';
  readonly coverageType = 'active_register' as const;

  constructor(private readonly httpClient: HttpClientService) {
    super();
  }

  async fetchSponsors(): Promise<NormalizedSponsorRecord[]> {
    const metaRes = await this.httpClient.get<Record<string, unknown>>(GOV_UK_CONTENT_API, {
      serviceName: 'GOVUK-Content-API',
      timeoutMs: 20_000,
    });

    const csvUrl = extractUkCsvUrlFromGovUkContent(metaRes.data);
    if (!csvUrl) {
      throw new Error('Could not locate CSV attachment URL in GOV.UK Content API payload');
    }

    const resolvedUrl = csvUrl.startsWith('http') ? csvUrl : `https://www.gov.uk${csvUrl}`;
    const csvRes = await this.httpClient.get<string>(resolvedUrl, {
      serviceName: 'GOVUK-Sponsor-CSV',
      responseType: 'text',
      timeoutMs: 60_000,
    });

    const records = parseUkSponsorsCsv(csvRes.data);
    if (records.length === 0) {
      throw new Error('UK Home Office CSV parsed 0 sponsor rows');
    }
    return records;
  }
}
