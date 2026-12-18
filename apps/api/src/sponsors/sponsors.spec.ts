import {
  detectJdSponsorshipSignal,
  normalizeCompanyForSponsorMatch,
  parseCsvRows,
} from './sponsor-name-normalizer.util';
import {
  extractUkCsvUrlFromGovUkContent,
  parseUkSponsorsCsv,
} from './adapters/uk-home-office.adapter';
import { parseNlIndHtml } from './adapters/nl-ind.adapter';
import { extractLatestCanadaLmiaCsvUrls, parseCaLmiaCsv } from './adapters/ca-lmia.adapter';
import { extractLatestUsH1bCsvUrl, parseUsH1bCsv } from './adapters/us-uscis.adapter';
import { extractIeDeteCsvUrls, parseIeDeteCsv } from './adapters/ie-dete.adapter';
import { parseDkSiriHtml } from './adapters/dk-siri.adapter';
import { parseAuAbfSanctionsHtml, parseAuSponsorCsv } from './adapters/au-abf-sanctions.adapter';
import { NormalizedSponsorRecord, SponsorSourceAdapter } from './contracts/sponsor-source-adapter';
import { SponsorEntityRecord, SponsorsRepository } from './sponsors.repository';
import { SponsorAdapterRegistry } from './sponsor-adapter.registry';
import { SponsorSyncService } from './sponsor-sync.service';
import { SponsorLookupService } from './sponsor-lookup.service';

class InMemorySponsorsRepository extends SponsorsRepository {
  entities: SponsorEntityRecord[] = [];
  runs: Array<{ id: string; status: string; count: number; errorMessage?: string | null }> = [];

  async replaceSourceSponsors(
    sourceId: string,
    countryIso2: string,
    records: NormalizedSponsorRecord[],
  ): Promise<number> {
    this.entities = this.entities.filter(
      (e) => !(e.sourceId === sourceId && e.countryIso2 === countryIso2),
    );
    records.forEach((r, idx) => {
      this.entities.push({
        id: `${sourceId}-${idx}`,
        countryIso2: r.countryIso2,
        sourceId: r.sourceId,
        legalName: r.legalName,
        normalizedName: r.normalizedName,
        registryIdentifier: r.registryIdentifier,
        status: r.status,
        routes: r.routes,
        city: r.city ?? null,
      });
    });
    return records.length;
  }

  async findExactMatches(
    countryIso2: string,
    normalizedName: string,
  ): Promise<SponsorEntityRecord[]> {
    return this.entities.filter(
      (e) => e.countryIso2 === countryIso2 && e.normalizedName === normalizedName,
    );
  }

  async findPrefixMatches(
    countryIso2: string,
    prefixToken: string,
  ): Promise<SponsorEntityRecord[]> {
    return this.entities.filter(
      (e) => e.countryIso2 === countryIso2 && e.normalizedName.startsWith(prefixToken),
    );
  }

  async countCountryEntities(countryIso2: string): Promise<number> {
    return this.entities.filter((e) => e.countryIso2 === countryIso2).length;
  }

  async startSyncRun(sourceId: string): Promise<string> {
    const id = `run-${this.runs.length + 1}-${sourceId}`;
    this.runs.push({ id, status: 'running', count: 0 });
    return id;
  }

  async finishSyncRun(
    runId: string,
    status: 'completed' | 'failed',
    recordsProcessed: number,
    errorMessage?: string | null,
  ): Promise<void> {
    const run = this.runs.find((r) => r.id === runId);
    if (run) {
      run.status = status;
      run.count = recordsProcessed;
      run.errorMessage = errorMessage;
    }
  }
}

describe('SponsorsModule', () => {
  it('normalizes corporate legal suffixes and parses RFC 4180 CSV', () => {
    expect(normalizeCompanyForSponsorMatch('Stripe Payments UK Limited')).toBe(
      'stripe payments uk',
    );
    expect(normalizeCompanyForSponsorMatch('Booking.com B.V.')).toBe('booking');
    expect(normalizeCompanyForSponsorMatch('Acme Systems Pty Ltd')).toBe('acme systems');

    const rows = parseCsvRows('\uFEFF"Org, Name","City"\n"Acme ""Tech"" Ltd","London"');
    expect(rows).toEqual([
      ['Org, Name', 'City'],
      ['Acme "Tech" Ltd', 'London'],
    ]);
  });

  it('detects explicit JD sponsorship signals', () => {
    expect(
      detectJdSponsorshipSignal('We are unable to offer visa sponsorship for this role.'),
    ).toBe('explicit_no');
    expect(
      detectJdSponsorshipSignal('Visa sponsorship is available for qualified candidates.'),
    ).toBe('explicit_yes');
    expect(detectJdSponsorshipSignal('Build distributed systems in TypeScript.')).toBe('neutral');
  });

  it('parses UK, NL, CA, US, IE, DK, and AU official formats', () => {
    const ukUrl = extractUkCsvUrlFromGovUkContent({
      details: { documents: [{ url: 'https://assets.publishing.service.gov.uk/sponsors.csv' }] },
    });
    expect(ukUrl).toContain('sponsors.csv');

    const ukRecords = parseUkSponsorsCsv(
      '"Organisation Name","Town/City","County","Type & Rating","Route"\n"Monzo Bank Limited","London","","Worker (A rating)","Skilled Worker"\n"Monzo Bank Limited","London","","Worker (A rating)","Global Business Mobility"',
    );
    expect(ukRecords).toHaveLength(1);
    expect(ukRecords[0].normalizedName).toBe('monzo bank');
    expect(ukRecords[0].routes).toHaveLength(2);

    const nlRecords = parseNlIndHtml(
      '<table><tr><th>Name</th><th>KvK</th></tr><tr><td>Adyen N.V.</td><td>34259528</td></tr></table>',
    );
    expect(nlRecords).toHaveLength(1);
    expect(nlRecords[0].registryIdentifier).toBe('34259528');

    const caUrls = extractLatestCanadaLmiaCsvUrls({
      result: {
        resources: [
          { format: 'CSV', url: 'https://open.canada.ca/q1.csv', created: '2026-01-01' },
          { format: 'XLSX', url: 'https://open.canada.ca/q1.xlsx', created: '2026-05-01' },
        ],
      },
    });
    expect(caUrls).toEqual(['https://open.canada.ca/q1.csv']);

    const caRecords = parseCaLmiaCsv(
      'Province/Territory,Program Stream,Employer,Approved Positions\nOntario,High-wage,Shopify Inc.,5',
    );
    expect(caRecords).toHaveLength(1);
    expect(caRecords[0].status).toBe('historical');

    expect(
      extractLatestUsH1bCsvUrl('<a href="/sites/default/files/h1b_datahubexport-2026.csv">CSV</a>'),
    ).toContain('h1b_datahubexport-2026.csv');
    const usRecords = parseUsH1bCsv(
      'Employer,Initial Approval,Continuing Approval,Tax ID,City,State\nStripe Inc,10,5,1234,San Francisco,CA\nZero Corp,0,0,9999,Austin,TX',
    );
    expect(usRecords).toHaveLength(1);
    expect(usRecords[0].routes[0]).toContain('15 approvals');

    expect(
      extractIeDeteCsvUrls('<a href="/docs/companies-issued-permits.csv">CSV</a>')[0],
    ).toContain('companies-issued-permits.csv');
    expect(parseIeDeteCsv('Company Name,County\nWorkday Limited,Dublin')).toHaveLength(1);

    expect(parseDkSiriHtml('<tr><td>Novo Nordisk A/S</td><td>24256790</td></tr>')).toHaveLength(1);

    expect(
      parseAuAbfSanctionsHtml(
        '<tr><td>Bad Co Pty Ltd</td><td>12345678901</td><td>Barred</td></tr>',
      )[0].status,
    ).toBe('sanctioned');
    expect(
      parseAuSponsorCsv('Sponsor Name,ABN,Type\nAtlassian Pty Ltd,53102443916,Accredited'),
    ).toHaveLength(1);
  });

  it('isolates sync failures across adapters in SponsorSyncService', async () => {
    const repo = new InMemorySponsorsRepository();
    const registry = new SponsorAdapterRegistry();

    class OkAdapter extends SponsorSourceAdapter {
      sourceId = 'ok_adapter';
      displayName = 'OK';
      countryIso2 = 'GB';
      coverageType = 'active_register' as const;
      async fetchSponsors(): Promise<NormalizedSponsorRecord[]> {
        return [
          {
            countryIso2: 'GB',
            sourceId: 'ok_adapter',
            legalName: 'Monzo Bank Limited',
            normalizedName: 'monzo bank',
            registryIdentifier: 'london',
            status: 'active',
            routes: ['Skilled Worker'],
          },
        ];
      }
    }

    class BrokenAdapter extends SponsorSourceAdapter {
      sourceId = 'broken_adapter';
      displayName = 'Broken';
      countryIso2 = 'NL';
      coverageType = 'active_register' as const;
      async fetchSponsors(): Promise<NormalizedSponsorRecord[]> {
        throw new Error('Upstream 503');
      }
    }

    registry.register(new OkAdapter());
    registry.register(new BrokenAdapter());

    const syncService = new SponsorSyncService(registry, repo);
    const results = await syncService.syncAll();

    expect(results).toHaveLength(2);
    expect(results[0].status).toBe('completed');
    expect(results[0].recordsProcessed).toBe(1);
    expect(results[1].status).toBe('failed');
    expect(results[1].errorMessage).toContain('503');
  });

  it('evaluates sponsorship neutrally across domestic, verified, unconfirmed, and non-register markets', async () => {
    const repo = new InMemorySponsorsRepository();
    await repo.replaceSourceSponsors('uk_home_office', 'GB', [
      {
        countryIso2: 'GB',
        sourceId: 'uk_home_office',
        legalName: 'Stripe Payments UK Limited',
        normalizedName: 'stripe payments uk',
        registryIdentifier: 'london',
        status: 'active',
        routes: ['Skilled Worker'],
      },
    ]);
    await repo.replaceSourceSponsors('au_abf_sanctions', 'AU', [
      {
        countryIso2: 'AU',
        sourceId: 'au_abf_sanctions',
        legalName: 'Sanctioned Builders Pty Ltd',
        normalizedName: 'sanctioned builders',
        registryIdentifier: '11111111111',
        status: 'sanctioned',
        routes: ['ABF Sanctioned Sponsor'],
      },
    ]);

    const lookup = new SponsorLookupService(repo);

    // 1. Domestic job in authorized country -> not_required
    const indiaDomestic = await lookup.assessSponsorship({
      company: 'Flipkart',
      jobCountryIso2: 'IN',
      jobCountryName: 'India',
      isGlobalRemote: false,
      authorizedCountries: ['IN'],
    });
    expect(indiaDomestic.status).toBe('not_required');
    expect(indiaDomestic.requiresSponsorshipForUser).toBe(false);

    // 2. Foreign UK verified sponsor (prefix token match)
    const ukVerified = await lookup.assessSponsorship({
      company: 'Stripe',
      jobCountryIso2: 'GB',
      jobCountryName: 'United Kingdom',
      isGlobalRemote: false,
      authorizedCountries: ['IN'],
    });
    expect(ukVerified.status).toBe('verified_active');
    expect(ukVerified.requiresSponsorshipForUser).toBe(true);

    // 3. Foreign UK unconfirmed when register is synced
    const ukUnconfirmed = await lookup.assessSponsorship({
      company: 'Unknown Tiny Startup',
      jobCountryIso2: 'GB',
      jobCountryName: 'United Kingdom',
      isGlobalRemote: false,
      authorizedCountries: ['IN'],
    });
    expect(ukUnconfirmed.status).toBe('unconfirmed');
    expect(ukUnconfirmed.badgeLabel).toContain('Not in United Kingdom Register');

    // 4. Country with no public register (Germany)
    const deNoReg = await lookup.assessSponsorship({
      company: 'Personio',
      jobCountryIso2: 'DE',
      jobCountryName: 'Germany',
      isGlobalRemote: false,
      authorizedCountries: ['IN'],
    });
    expect(deNoReg.status).toBe('no_public_register');

    // 5. Register-backed country with 0 synced rows yet (Netherlands) -> Register Not Synced
    const nlUnsynced = await lookup.assessSponsorship({
      company: 'Adyen',
      jobCountryIso2: 'NL',
      jobCountryName: 'Netherlands',
      isGlobalRemote: false,
      authorizedCountries: ['IN'],
    });
    expect(nlUnsynced.registerCoverage).toBe('unknown');

    // 6. Sanctioned sponsor in AU
    const auSanctioned = await lookup.assessSponsorship({
      company: 'Sanctioned Builders',
      jobCountryIso2: 'AU',
      jobCountryName: 'Australia',
      isGlobalRemote: false,
      authorizedCountries: ['IN'],
    });
    expect(auSanctioned.status).toBe('sanctioned');
  });
});
