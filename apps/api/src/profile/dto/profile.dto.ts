import { z } from 'zod';
import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { HttpUrlSchema, LocationOptionSchema } from '@runglane/shared-types';
import type {
  CandidateExperience,
  CandidateProfile,
  CandidateSkill,
  EmploymentType,
  LocationOption,
  OnboardingReadiness,
  Seniority,
  WorkMode,
} from '@runglane/shared-types';
import { LocationOptionDto } from '../../locations/dto/locations.dto';

export const WorkTypeEnum: z.ZodType<EmploymentType> = z.enum([
  'full_time',
  'part_time',
  'b2b',
  'contract',
  'internship',
]);
export const WorkModeEnum: z.ZodType<WorkMode> = z.enum(['remote', 'hybrid', 'onsite', 'any']);
export const SeniorityEnum: z.ZodType<Seniority> = z.enum([
  'entry',
  'mid',
  'senior',
  'lead',
  'any',
]);

export const SkillItemSchema = z.object({
  name: z.string().min(1),
  years: z.number().nonnegative().optional(),
});

export class SkillItemDto implements CandidateSkill {
  @ApiProperty({ example: 'TypeScript', description: 'Skill or technology name' })
  name!: string;

  @ApiPropertyOptional({ example: 5, description: 'Years of professional experience with skill' })
  years?: number;
}

export const UpsertProfileSchema = z.object({
  name: z.string().min(1, 'Name is required').optional(),
  email: z.string().email().optional(),
  headline: z.string().optional(),
  bio: z.string().optional(),

  // Relocation & Visa constraints
  openToRelocation: z.boolean().optional(),
  relocationLocations: z.array(z.string()).optional(),
  needsVisaSponsorship: z.boolean().optional(),
  citizenship: z.string().optional(),
  authorizedCountries: z.array(z.string().min(2).max(2).toUpperCase()).max(30).optional(),
  preferredLocations: z.array(LocationOptionSchema).max(50).optional(),

  // Target job preferences
  targetWorkTypes: z.array(WorkTypeEnum).optional(),
  targetWorkModes: z.array(WorkModeEnum).optional(),
  targetSeniority: z.array(SeniorityEnum).optional(),
  targetLocations: z.array(z.string()).optional(),
  targetTitles: z.array(z.string()).optional(),

  // Skills & exclusions
  skills: z.array(SkillItemSchema).optional(),
  excludedCompanies: z.array(z.string()).optional(),
  excludedKeywords: z.array(z.string()).optional(),

  // Compensation preferences
  currentCompensation: z.string().optional(),
  targetCompensation: z.string().optional(),
});

export class UpsertProfileDto implements Partial<CandidateProfile<Date | string>> {
  @ApiPropertyOptional({ example: 'Jane Doe', description: 'Full candidate name' })
  name?: string;

  @ApiPropertyOptional({ example: 'jane.doe@example.com', description: 'Contact email' })
  email?: string;

  @ApiPropertyOptional({
    example: 'Senior Backend Engineer | Distributed Systems',
    description: 'Professional headline',
  })
  headline?: string;

  @ApiPropertyOptional({
    example:
      'Passionate engineer specialized in scalable event-driven architectures and TypeScript/Go.',
    description: 'Personal narrative or voice preference',
  })
  bio?: string;

  @ApiPropertyOptional({
    example: false,
    default: false,
    description: 'Whether candidate is open to relocating',
  })
  openToRelocation?: boolean;

  @ApiPropertyOptional({
    example: ['Berlin', 'London'],
    type: [String],
    default: [],
    description: 'Target relocation cities/countries',
  })
  relocationLocations?: string[];

  @ApiPropertyOptional({
    example: false,
    default: false,
    description: 'Requires visa sponsorship in target location',
  })
  needsVisaSponsorship?: boolean;

  @ApiPropertyOptional({ example: 'German', description: 'Citizenship status' })
  citizenship?: string;

  @ApiPropertyOptional({
    example: ['IN'],
    type: [String],
    default: [],
    description: 'ISO-2 country codes where candidate has existing work authorization',
  })
  authorizedCountries?: string[];

  @ApiPropertyOptional({
    type: [LocationOptionDto],
    default: [],
    description: 'Structured preferred target locations (country, state, or city)',
  })
  preferredLocations?: LocationOption[];

  @ApiPropertyOptional({
    example: ['full_time', 'b2b'],
    enum: ['full_time', 'part_time', 'b2b', 'contract', 'internship'],
    isArray: true,
    default: ['full_time'],
    description: 'Target employment formats',
  })
  targetWorkTypes?: (EmploymentType | string)[];

  @ApiPropertyOptional({
    example: ['remote', 'hybrid'],
    enum: ['remote', 'hybrid', 'onsite', 'any'],
    isArray: true,
    default: ['remote'],
    description: 'Target work modes',
  })
  targetWorkModes?: (WorkMode | string)[];

  @ApiPropertyOptional({
    example: ['senior', 'lead'],
    enum: ['entry', 'mid', 'senior', 'lead', 'any'],
    isArray: true,
    default: ['senior'],
    description: 'Target seniority levels',
  })
  targetSeniority?: (Seniority | string)[];

  @ApiPropertyOptional({
    example: ['Remote US', 'Berlin'],
    type: [String],
    default: [],
    description: 'Target locations for job search',
  })
  targetLocations?: string[];

  @ApiPropertyOptional({
    example: ['Senior Software Engineer', 'Staff Backend Engineer'],
    type: [String],
    default: [],
    description: 'Target role titles',
  })
  targetTitles?: string[];

  @ApiPropertyOptional({
    type: [SkillItemDto],
    default: [],
    description: 'Core skills and proficiency ratings',
  })
  skills?: SkillItemDto[];

  @ApiPropertyOptional({
    example: ['BadCorp', 'SpamCompany'],
    type: [String],
    default: [],
    description: 'Companies to automatically reject',
  })
  excludedCompanies?: string[];

  @ApiPropertyOptional({
    example: ['crypto', 'gambling'],
    type: [String],
    default: [],
    description: 'Keywords to filter out from job descriptions',
  })
  excludedKeywords?: string[];

  @ApiPropertyOptional({
    example: '30 LPA',
    description: 'Current compensation (gross or CTC)',
  })
  currentCompensation?: string;

  @ApiPropertyOptional({
    example: '₹40–50 LPA',
    description: 'Target compensation (gross CTC or international equivalent)',
  })
  targetCompensation?: string;
}

export const CreateExperienceSchema = z.object({
  type: z.enum(['job', 'project', 'contract', 'open_source']).default('job'),
  title: z.string().min(1, 'Title/Role is required'),
  company: z.string().optional(),
  location: z.string().optional(),
  workMode: WorkModeEnum.optional(),
  employmentType: WorkTypeEnum.optional(),
  startDate: z.string().datetime().optional().or(z.date().optional()),
  endDate: z.string().datetime().optional().or(z.date().optional()).nullable(),
  isCurrent: z.boolean().default(false),
  summary: z.string().optional(),
  skills: z.array(z.string()).default([]),
  notes: z.string().optional(),
  projectUrl: HttpUrlSchema.optional().or(z.literal('')),
  displayOrder: z.number().int().default(0),
});

export class CreateExperienceDto implements Partial<CandidateExperience<Date | string>> {
  @ApiPropertyOptional({
    example: 'job',
    enum: ['job', 'project', 'contract', 'open_source'],
    default: 'job',
    description: 'Experience classification',
  })
  type?: CandidateExperience['type'];

  @ApiProperty({ example: 'Senior Backend Engineer', description: 'Job title or project name' })
  title!: string;

  @ApiPropertyOptional({ example: 'TechFlow Systems', description: 'Company or organization' })
  company?: string;

  @ApiPropertyOptional({ example: 'Berlin, Germany', description: 'Location' })
  location?: string;

  @ApiPropertyOptional({
    example: 'remote',
    enum: ['remote', 'hybrid', 'onsite', 'any'],
    description: 'Work mode',
  })
  workMode?: WorkMode | string | null;

  @ApiPropertyOptional({
    example: 'full_time',
    enum: ['full_time', 'part_time', 'b2b', 'contract', 'internship'],
    description: 'Employment arrangement',
  })
  employmentType?: EmploymentType | string | null;

  @ApiPropertyOptional({
    example: '2022-03-01T00:00:00.000Z',
    description: 'Start date in ISO format',
  })
  startDate?: string | Date;

  @ApiPropertyOptional({
    example: '2024-05-31T00:00:00.000Z',
    nullable: true,
    description: 'End date in ISO format (null if current)',
  })
  endDate?: string | Date | null;

  @ApiPropertyOptional({
    example: false,
    default: false,
    description: 'Whether this is the current active role',
  })
  isCurrent?: boolean;

  @ApiPropertyOptional({
    example:
      'Architected high-throughput ingestion pipelines handling 50k events/sec with 99.99% availability.',
    description: 'Summary of duties and accomplishments',
  })
  summary?: string;

  @ApiPropertyOptional({
    example: ['TypeScript', 'Node.js', 'PostgreSQL', 'Redis'],
    type: [String],
    default: [],
    description: 'Skills and technologies used',
  })
  skills?: string[];

  @ApiPropertyOptional({
    example: 'Spearheaded team migration to NestJS and Prisma; reduced deployment latency by 40%.',
    description: 'Anecdotes and metrics for AI cover letter generation',
  })
  notes?: string;

  @ApiPropertyOptional({
    example: 'https://github.com/janedoe/pipeline-core',
    description: 'Project or live link',
  })
  projectUrl?: string;

  @ApiPropertyOptional({ example: 0, default: 0, description: 'Display ordering priority' })
  displayOrder?: number;
}

export const UpdateExperienceSchema = CreateExperienceSchema.partial();

export class UpdateExperienceDto extends PartialType(CreateExperienceDto) {}

export class ExperienceResponseDto implements CandidateExperience<Date | string> {
  @ApiProperty({
    example: 'exp_550e8400-e29b-41d4-a716-446655440000',
    description: 'Experience record unique ID',
  })
  id!: string;

  @ApiProperty({
    example: 'usr_8c22ab88-6677-44aa-99aa-123456789abc',
    description: 'Candidate User ID',
  })
  userId!: string;

  @ApiProperty({ example: 'job', enum: ['job', 'project', 'contract', 'open_source'] })
  type!: CandidateExperience['type'];

  @ApiProperty({ example: 'Senior Backend Engineer' })
  title!: string;

  @ApiPropertyOptional({ example: 'TechFlow Systems', nullable: true })
  company?: string | null;

  @ApiPropertyOptional({ example: 'Berlin, Germany', nullable: true })
  location?: string | null;

  @ApiPropertyOptional({ example: 'remote', nullable: true })
  workMode?: WorkMode | string | null;

  @ApiPropertyOptional({ example: 'full_time', nullable: true })
  employmentType?: EmploymentType | string | null;

  @ApiPropertyOptional({ example: '2022-03-01T00:00:00.000Z', nullable: true })
  startDate?: Date | null;

  @ApiPropertyOptional({ example: null, nullable: true })
  endDate?: Date | null;

  @ApiProperty({ example: true })
  isCurrent!: boolean;

  @ApiPropertyOptional({
    example: 'Architected high-throughput ingestion pipelines.',
    nullable: true,
  })
  summary?: string | null;

  @ApiProperty({ example: ['TypeScript', 'Node.js', 'PostgreSQL'], type: [String] })
  skills!: string[];

  @ApiPropertyOptional({ example: 'Spearheaded team migration to NestJS.', nullable: true })
  notes?: string | null;

  @ApiPropertyOptional({ example: 'https://github.com/janedoe/pipeline-core', nullable: true })
  projectUrl?: string | null;

  @ApiProperty({ example: 0 })
  displayOrder!: number;

  @ApiProperty({ example: '2026-10-24T18:00:00.000Z' })
  createdAt!: Date;

  @ApiProperty({ example: '2026-10-24T18:00:00.000Z' })
  updatedAt!: Date;
}

export class ProfileResponseDto implements CandidateProfile<Date | string> {
  @ApiProperty({ example: 'usr_8c22ab88-6677-44aa-99aa-123456789abc' })
  id!: string;

  @ApiProperty({ example: 'Jane Doe' })
  name!: string;

  @ApiPropertyOptional({ example: 'jane.doe@example.com', nullable: true })
  email?: string | null;

  @ApiPropertyOptional({ example: 'Senior Backend Engineer', nullable: true })
  headline?: string | null;

  @ApiPropertyOptional({
    example: 'Passionate engineer specialized in scalable systems.',
    nullable: true,
  })
  bio?: string | null;

  @ApiProperty({ example: false })
  openToRelocation!: boolean;

  @ApiProperty({ example: ['Berlin'], type: [String] })
  relocationLocations!: string[];

  @ApiProperty({ example: false })
  needsVisaSponsorship!: boolean;

  @ApiPropertyOptional({ example: 'German', nullable: true })
  citizenship?: string | null;

  @ApiProperty({ example: ['IN'], type: [String] })
  authorizedCountries!: string[];

  @ApiProperty({ type: [LocationOptionDto] })
  preferredLocations!: LocationOption[];

  @ApiProperty({ example: ['full_time', 'b2b'], type: [String] })
  targetWorkTypes!: (EmploymentType | string)[];

  @ApiProperty({ example: ['remote'], type: [String] })
  targetWorkModes!: (WorkMode | string)[];

  @ApiProperty({ example: ['senior'], type: [String] })
  targetSeniority!: (Seniority | string)[];

  @ApiProperty({ example: ['Remote US'], type: [String] })
  targetLocations!: string[];

  @ApiProperty({ example: ['Senior Software Engineer'], type: [String] })
  targetTitles!: string[];

  @ApiProperty({ type: [SkillItemDto] })
  skills!: SkillItemDto[];

  @ApiProperty({ example: [], type: [String] })
  excludedCompanies!: string[];

  @ApiProperty({ example: ['crypto'], type: [String] })
  excludedKeywords!: string[];

  @ApiPropertyOptional({ example: '₹12.76 LPA', nullable: true })
  currentCompensation?: string | null;

  @ApiPropertyOptional({ example: '₹40–50 LPA', nullable: true })
  targetCompensation?: string | null;

  @ApiProperty({ example: '2026-10-24T18:00:00.000Z' })
  createdAt!: Date;

  @ApiProperty({ example: '2026-10-24T18:00:00.000Z' })
  updatedAt!: Date;
}

export class OnboardingReadinessDto implements OnboardingReadiness {
  @ApiProperty({ example: true })
  hasProfileCriteria!: boolean;

  @ApiProperty({ example: true })
  hasCvDocument!: boolean;

  @ApiProperty({ example: 8 })
  skillsCount!: number;

  @ApiProperty({ example: 2 })
  targetTitlesCount!: number;

  @ApiProperty({ example: true })
  freeCvExtractionAvailable!: boolean;

  @ApiProperty({ example: true })
  serverLlmConfigured!: boolean;

  @ApiProperty({ example: false })
  serverFallbackRanking!: boolean;
}
