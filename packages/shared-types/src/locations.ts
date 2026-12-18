import { z } from 'zod';

export const LocationTypeEnum = z.enum(['country', 'state', 'city']);
export type LocationType = z.infer<typeof LocationTypeEnum>;

export const LocationOptionSchema = z.object({
  id: z.string().min(1).max(160),
  type: LocationTypeEnum,
  label: z.string().min(1).max(200),
  countryIso2: z.string().min(2).max(2).toUpperCase(),
  countryName: z.string().min(1).max(120),
  stateName: z.string().max(120).nullable().optional(),
  cityName: z.string().max(120).nullable().optional(),
});
export type LocationOption = z.infer<typeof LocationOptionSchema>;

export const CountryOptionSchema = z.object({
  iso2: z.string().min(2).max(2).toUpperCase(),
  name: z.string().min(1).max(120),
  hasPublicSponsorRegister: z.boolean().optional(),
});
export type CountryOption = z.infer<typeof CountryOptionSchema>;

export const SponsorStatusEnum = z.enum([
  'not_required',
  'verified_active',
  'verified_historical',
  'jd_confirmed',
  'unconfirmed',
  'no_public_register',
  'explicit_no_sponsorship',
  'sanctioned',
]);
export type SponsorStatus = z.infer<typeof SponsorStatusEnum>;

export const RegisterCoverageEnum = z.enum([
  'active_register',
  'historical_dataset',
  'no_public_register',
  'unknown',
]);
export type RegisterCoverage = z.infer<typeof RegisterCoverageEnum>;

export const SponsorshipAssessmentSchema = z.object({
  status: SponsorStatusEnum,
  badgeLabel: z.string().min(1),
  detail: z.string().min(1),
  jobCountryIso2: z.string().nullable(),
  jobCountryName: z.string().nullable().optional(),
  matchedEntityName: z.string().nullable().optional(),
  registrySource: z.string().nullable().optional(),
  registerCoverage: RegisterCoverageEnum,
  requiresSponsorshipForUser: z.boolean(),
});
export type SponsorshipAssessment = z.infer<typeof SponsorshipAssessmentSchema>;

export const LocationAssessmentStatusEnum = z.enum([
  'matched',
  'remote_compatible',
  'mismatch',
  'unspecified',
]);
export type LocationAssessmentStatus = z.infer<typeof LocationAssessmentStatusEnum>;

export const LocationAssessmentSchema = z.object({
  status: LocationAssessmentStatusEnum,
  resolvedCountryIso2: z.string().nullable().optional(),
  resolvedLabel: z.string().nullable().optional(),
  detail: z.string().min(1),
});
export type LocationAssessment = z.infer<typeof LocationAssessmentSchema>;

export const JobFeasibilityAssessmentSchema = z.object({
  sponsorship: SponsorshipAssessmentSchema,
  location: LocationAssessmentSchema,
  locationPenalty: z.number().min(0).max(1),
  sponsorshipPenalty: z.number().min(0).max(1),
});
export type JobFeasibilityAssessment = z.infer<typeof JobFeasibilityAssessmentSchema>;
