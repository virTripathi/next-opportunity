import { z } from 'zod';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  WorkMode,
  Seniority,
  SearchPreferences,
  RankingWeights,
  DEFAULT_RANKING_WEIGHTS,
  LocationOption,
  LocationOptionSchema,
} from '@runglane/shared-types';
import { LocationOptionDto } from '../../locations/dto/locations.dto';

export const WorkModeSchema: z.ZodType<WorkMode> = z.enum(['remote', 'hybrid', 'onsite', 'any']);
export const SenioritySchema: z.ZodType<Seniority> = z.enum([
  'entry',
  'mid',
  'senior',
  'lead',
  'any',
]);

export const RankingWeightsSchema: z.ZodType<RankingWeights> = z
  .object({
    experience: z.number().min(0).max(1),
    skills: z.number().min(0).max(1),
    title: z.number().min(0).max(1),
    workMode: z.number().min(0).max(1),
    compensation: z.number().min(0).max(1),
  })
  .refine(
    (w) => {
      const sum = w.experience + w.skills + w.title + w.workMode + w.compensation;
      return Math.abs(sum - 1.0) < 0.05;
    },
    { message: 'Ranking weights must sum to 1.0 (100%)' },
  );

export class RankingWeightsDto implements RankingWeights {
  @ApiProperty({ example: 0.4, description: 'Weight for candidate experience match (0.0 - 1.0)' })
  experience!: number;

  @ApiProperty({ example: 0.3, description: 'Weight for skills & tech match (0.0 - 1.0)' })
  skills!: number;

  @ApiProperty({ example: 0.15, description: 'Weight for title & role match (0.0 - 1.0)' })
  title!: number;

  @ApiProperty({ example: 0.1, description: 'Weight for work mode & location match (0.0 - 1.0)' })
  workMode!: number;

  @ApiProperty({ example: 0.05, description: 'Weight for compensation alignment (0.0 - 1.0)' })
  compensation!: number;
}

export const SearchPreferencesSchema = z.object({
  name: z.string().min(1).max(100).default('default'),
  targetTitles: z.array(z.string().min(1).max(200)).max(50).default([]),
  skills: z.array(z.string().min(1).max(100)).max(200).default([]),
  locations: z.array(z.string().min(1).max(200)).max(50).default([]),
  preferredLocations: z.array(LocationOptionSchema).max(50).default([]),
  authorizedCountries: z.array(z.string().min(2).max(2).toUpperCase()).max(30).default([]),
  workModes: z.array(WorkModeSchema).default([]),
  seniority: z.array(SenioritySchema).default([]),
  excludedCompanies: z.array(z.string().min(1).max(200)).max(100).default([]),
  excludedKeywords: z.array(z.string().min(1).max(200)).max(100).default([]),
  rankingWeights: RankingWeightsSchema.default(DEFAULT_RANKING_WEIGHTS),
});

export type SearchPreferencesDto = Omit<
  SearchPreferences<Date | string>,
  'id' | 'userId' | 'createdAt' | 'updatedAt'
>;

export const UpdatePreferencesSchema = SearchPreferencesSchema.partial().omit({ name: true });
export type UpdatePreferencesDto = Partial<Omit<SearchPreferencesDto, 'name'>>;

export class UpdatePreferencesPayloadDto implements UpdatePreferencesDto {
  @ApiPropertyOptional({ example: ['Staff Backend Engineer'], type: [String] })
  targetTitles?: string[];

  @ApiPropertyOptional({ example: ['TypeScript', 'NestJS', 'PostgreSQL'], type: [String] })
  skills?: string[];

  @ApiPropertyOptional({ example: ['Berlin', 'Remote'], type: [String] })
  locations?: string[];

  @ApiPropertyOptional({ type: [LocationOptionDto] })
  preferredLocations?: LocationOption[];

  @ApiPropertyOptional({ example: ['IN'], type: [String] })
  authorizedCountries?: string[];

  @ApiPropertyOptional({
    example: ['remote', 'hybrid'],
    enum: ['remote', 'hybrid', 'onsite', 'any'],
    isArray: true,
  })
  workModes?: WorkMode[];

  @ApiPropertyOptional({
    example: ['senior', 'lead'],
    enum: ['entry', 'mid', 'senior', 'lead', 'any'],
    isArray: true,
  })
  seniority?: Seniority[];

  @ApiPropertyOptional({ example: ['Unwanted Corp'], type: [String] })
  excludedCompanies?: string[];

  @ApiPropertyOptional({ example: ['crypto', 'gambling'], type: [String] })
  excludedKeywords?: string[];

  @ApiPropertyOptional({ type: RankingWeightsDto })
  rankingWeights?: RankingWeightsDto;
}
