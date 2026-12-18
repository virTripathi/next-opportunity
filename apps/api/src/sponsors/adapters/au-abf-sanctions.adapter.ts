import { Injectable } from '@nestjs/common';
import { HttpClientService } from '../../common/http/http-client.service';
import { stripHtml } from '../../common/text-utils';
import {
  NormalizedSponsorRecord,
  SponsorEntityStatus,
  SponsorSourceAdapter,
} from '../contracts/sponsor-source-adapter';
import { normalizeCompanyForSponsorMatch, parseCsvRows } from '../sponsor-name-normalizer.util';

const AU_ABF_SANCTIONS_URL =
  'https://www.abf.gov.au/about-us/what-we-do/border-protection/sponsor-sanctions/register-of-sanctioned-sponsors';

export function parseAuAbfSanctionsHtml(html: string): NormalizedSponsorRecord[] {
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
    if (!legalName || /^(sponsor|business|name|trading name)/i.test(legalName)) continue;

    const abnMatch = cells.join(' ').match(/\b(\d{11})\b/);
    const abn = abnMatch ? abnMatch[1] : '';
    const normalizedName = normalizeCompanyForSponsorMatch(legalName);
    if (!normalizedName) continue;

    records.push({
      countryIso2: 'AU',
      sourceId: 'au_abf_sanctions',
      legalName,
      normalizedName,
      registryIdentifier: abn,
      status: 'sanctioned',
      routes: ['ABF Sanctioned Sponsor'],
    });
  }

  return records;
}

/**
 * Parses official Home Affairs FOI / Section 140GD CSV exports for local import.
 */
export function parseAuSponsorCsv(
  csvText: string,
  sourceId = 'au_home_affairs_foi',
  status: SponsorEntityStatus = 'historical',
): NormalizedSponsorRecord[] {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) return [];

  const header = rows[0].map((h) => h.toLowerCase());
  const nameIdx = header.findIndex((h) => h.includes('name') || h.includes('sponsor'));
  const abnIdx = header.findIndex((h) => h.includes('abn'));
  const typeIdx = header.findIndex(
    (h) => h.includes('type') || h.includes('accredit') || h.includes('kind'),
  );

  if (nameIdx === -1) return [];

  const records: NormalizedSponsorRecord[] = [];
  for (let i = 1; i < rows.length; i++) {
    const cols = rows[i];
    const legalName = (cols[nameIdx] ?? '').trim();
    if (!legalName) continue;
    const normalizedName = normalizeCompanyForSponsorMatch(legalName);
    if (!normalizedName) continue;

    const abn = abnIdx >= 0 ? (cols[abnIdx] ?? '').replace(/\s+/g, '') : '';
    const kind = typeIdx >= 0 ? (cols[typeIdx] ?? '').trim() : 'Approved Work Sponsor';

    records.push({
      countryIso2: 'AU',
      sourceId,
      legalName,
      normalizedName,
      registryIdentifier: abn,
      status,
      routes: [kind || 'Approved Work Sponsor'],
    });
  }
  return records;
}

@Injectable()
export class AuAbfSanctionsAdapter extends SponsorSourceAdapter {
  readonly sourceId = 'au_abf_sanctions';
  readonly displayName = 'Australian Border Force Register of Sanctioned Sponsors';
  readonly countryIso2 = 'AU';
  readonly coverageType = 'sanction_register' as const;

  constructor(private readonly httpClient: HttpClientService) {
    super();
  }

  async fetchSponsors(): Promise<NormalizedSponsorRecord[]> {
    const res = await this.httpClient.get<string>(AU_ABF_SANCTIONS_URL, {
      serviceName: 'AU-ABF-Sanctions',
      responseType: 'text',
      timeoutMs: 30_000,
    });

    return parseAuAbfSanctionsHtml(res.data);
  }
}
