import { Injectable } from '@nestjs/common';
import type { SponsorshipAssessment } from '@runglane/shared-types';
import { getRegisterCoverageForCountry } from '../locations/location-normalizer.util';
import {
  detectJdSponsorshipSignal,
  normalizeCompanyForSponsorMatch,
} from './sponsor-name-normalizer.util';
import { SponsorEntityRecord, SponsorsRepository } from './sponsors.repository';

const SOURCE_LABELS: Record<string, string> = {
  uk_home_office: 'UK Home Office',
  nl_ind: 'NL IND',
  us_uscis: 'USCIS H-1B',
  ca_lmia: 'Canada ESDC LMIA',
  ie_dete: 'Ireland DETE',
  dk_siri: 'Denmark SIRI',
  au_abf_sanctions: 'AU ABF Sanctions',
  au_home_affairs_foi: 'AU Home Affairs',
};

export interface AssessSponsorshipInput {
  company: string;
  jobCountryIso2: string | null;
  jobCountryName: string | null;
  isGlobalRemote: boolean;
  description?: string | null;
  authorizedCountries?: string[];
  needsVisaSponsorship?: boolean;
}

@Injectable()
export class SponsorLookupService {
  constructor(private readonly sponsorsRepo: SponsorsRepository) {}

  async assessSponsorship(input: AssessSponsorshipInput): Promise<SponsorshipAssessment> {
    const countryIso2 = input.jobCountryIso2?.toUpperCase() || null;
    const countryLabel = input.jobCountryName || countryIso2 || 'target country';
    const authorized = new Set(
      (input.authorizedCountries ?? []).map((c) => c.trim().toUpperCase()).filter(Boolean),
    );

    // Global remote with no fixed country or job inside user's authorized country -> no sponsorship needed
    if (input.isGlobalRemote) {
      return {
        status: 'not_required',
        badgeLabel: 'Global Remote',
        detail: 'Global remote role with no country-specific relocation requirement detected.',
        jobCountryIso2: null,
        jobCountryName: null,
        registerCoverage: 'unknown',
        requiresSponsorshipForUser: false,
      };
    }

    if (countryIso2 && authorized.has(countryIso2)) {
      return {
        status: 'not_required',
        badgeLabel: `Work Authorized (${countryLabel})`,
        detail: `Job is located in ${countryLabel}, where you indicated existing work authorization.`,
        jobCountryIso2: countryIso2,
        jobCountryName: input.jobCountryName,
        registerCoverage: getRegisterCoverageForCountry(countryIso2),
        requiresSponsorshipForUser: false,
      };
    }

    const requiresSponsorshipForUser = Boolean(
      countryIso2 && (authorized.size > 0 || input.needsVisaSponsorship),
    );
    const jdSignal = detectJdSponsorshipSignal(input.description);
    const baseCoverage = getRegisterCoverageForCountry(countryIso2);

    // Lookup company in local Postgres sponsor registry when country is known
    const matchedEntity = countryIso2
      ? await this.findBestCompanyMatch(countryIso2, input.company)
      : null;

    if (matchedEntity?.status === 'sanctioned') {
      return {
        status: 'sanctioned',
        badgeLabel: `Sanctioned Sponsor (${SOURCE_LABELS[matchedEntity.sourceId] ?? matchedEntity.sourceId})`,
        detail: `Matched "${matchedEntity.legalName}" on ${SOURCE_LABELS[matchedEntity.sourceId] ?? matchedEntity.sourceId}.`,
        jobCountryIso2: countryIso2,
        jobCountryName: input.jobCountryName,
        matchedEntityName: matchedEntity.legalName,
        registrySource: matchedEntity.sourceId,
        registerCoverage: baseCoverage,
        requiresSponsorshipForUser,
      };
    }

    if (jdSignal === 'explicit_no' && requiresSponsorshipForUser) {
      return {
        status: 'explicit_no_sponsorship',
        badgeLabel: 'No Visa Sponsorship Stated',
        detail:
          'Job description states that visa sponsorship is not offered or existing work rights are required.',
        jobCountryIso2: countryIso2,
        jobCountryName: input.jobCountryName,
        matchedEntityName: matchedEntity?.legalName ?? null,
        registrySource: matchedEntity?.sourceId ?? null,
        registerCoverage: baseCoverage,
        requiresSponsorshipForUser,
      };
    }

    if (matchedEntity) {
      const sourceLabel = SOURCE_LABELS[matchedEntity.sourceId] ?? matchedEntity.sourceId;
      const isActive = matchedEntity.status === 'active';
      const routePreview = matchedEntity.routes.slice(0, 2).join(', ');
      return {
        status: isActive ? 'verified_active' : 'verified_historical',
        badgeLabel: isActive
          ? `Verified Sponsor · ${sourceLabel}`
          : `Historical Sponsor · ${sourceLabel}`,
        detail: routePreview
          ? `Matched "${matchedEntity.legalName}" in ${sourceLabel} (${routePreview}).`
          : `Matched "${matchedEntity.legalName}" in ${sourceLabel}.`,
        jobCountryIso2: countryIso2,
        jobCountryName: input.jobCountryName,
        matchedEntityName: matchedEntity.legalName,
        registrySource: matchedEntity.sourceId,
        registerCoverage: baseCoverage,
        requiresSponsorshipForUser,
      };
    }

    if (jdSignal === 'explicit_yes') {
      return {
        status: 'jd_confirmed',
        badgeLabel: 'Sponsorship Mentioned in JD',
        detail: 'Job description explicitly mentions visa sponsorship availability.',
        jobCountryIso2: countryIso2,
        jobCountryName: input.jobCountryName,
        registerCoverage: baseCoverage,
        requiresSponsorshipForUser,
      };
    }

    if (!countryIso2) {
      return {
        status: 'unconfirmed',
        badgeLabel: 'Location Unspecified',
        detail: 'Job country could not be determined for sponsor register lookup.',
        jobCountryIso2: null,
        jobCountryName: null,
        registerCoverage: 'unknown',
        requiresSponsorshipForUser,
      };
    }

    if (baseCoverage === 'no_public_register') {
      return {
        status: 'no_public_register',
        badgeLabel: `No Public Register (${countryLabel})`,
        detail: `${countryLabel} does not publish an official employer sponsor whitelist; confirm sponsorship directly in JD or with recruiter.`,
        jobCountryIso2: countryIso2,
        jobCountryName: input.jobCountryName,
        registerCoverage: 'no_public_register',
        requiresSponsorshipForUser,
      };
    }

    // Check if the local DB actually has synced rows for this register-backed country
    const syncedCount = await this.sponsorsRepo.countCountryEntities(countryIso2);
    if (syncedCount === 0) {
      return {
        status: 'unconfirmed',
        badgeLabel: `Register Not Synced (${countryLabel})`,
        detail: `No ${countryLabel} sponsor register records synced yet; run sponsors:sync to enable local checks.`,
        jobCountryIso2: countryIso2,
        jobCountryName: input.jobCountryName,
        registerCoverage: 'unknown',
        requiresSponsorshipForUser,
      };
    }

    return {
      status: 'unconfirmed',
      badgeLabel: `Not in ${countryLabel} Register`,
      detail: `Company was not matched in the ${countryLabel} register (trading name may differ from legal entity).`,
      jobCountryIso2: countryIso2,
      jobCountryName: input.jobCountryName,
      registerCoverage: baseCoverage,
      requiresSponsorshipForUser,
    };
  }

  private async findBestCompanyMatch(
    countryIso2: string,
    company: string,
  ): Promise<SponsorEntityRecord | null> {
    const normalized = normalizeCompanyForSponsorMatch(company);
    if (!normalized) return null;

    const exactMatches = await this.sponsorsRepo.findExactMatches(countryIso2, normalized);
    if (exactMatches.length > 0) {
      return this.prioritizeEntity(exactMatches);
    }

    const queryTokens = normalized.split(' ').filter(Boolean);
    const primaryToken = queryTokens[0];
    if (!primaryToken || primaryToken.length < 4) {
      return null;
    }

    const candidates = await this.sponsorsRepo.findPrefixMatches(countryIso2, primaryToken, 20);
    const qualified = candidates.filter((cand) => {
      const candTokens = cand.normalizedName.split(' ').filter(Boolean);
      if (queryTokens.length === 1) {
        // Require primary token exact match (e.g. "stripe" matches "stripe payments uk", not "stripey")
        return candTokens[0] === primaryToken;
      }
      const candSet = new Set(candTokens);
      const overlap = queryTokens.filter((t) => candSet.has(t)).length;
      return overlap / queryTokens.length >= 0.75;
    });

    if (qualified.length === 0) return null;
    return this.prioritizeEntity(qualified);
  }

  private prioritizeEntity(entities: SponsorEntityRecord[]): SponsorEntityRecord {
    const rank = (e: SponsorEntityRecord) =>
      e.status === 'sanctioned' ? 0 : e.status === 'active' ? 1 : 2;
    return [...entities].sort((a, b) => rank(a) - rank(b))[0];
  }
}
