import { z } from 'zod';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ExtractedExperienceSchema,
  SeniorityEnum,
  SkillLevelEnum,
  WorkModeEnum,
} from '../extraction/extraction.contracts';

// ---------------------------------------------------------------------------
// Skill & Experience DTOs
// ---------------------------------------------------------------------------

export class ExtractedSkillDto {
  @ApiProperty({ example: 'TypeScript', description: 'Canonical skill or framework name' })
  name!: string;

  @ApiPropertyOptional({
    example: 'language',
    enum: ['language', 'framework', 'database', 'cloud_devops', 'architecture', 'tools', 'other'],
  })
  category?:
    'language' | 'framework' | 'database' | 'cloud_devops' | 'architecture' | 'tools' | 'other';

  @ApiPropertyOptional({ example: 6, description: 'Calculated or declared years of experience' })
  years?: number;

  @ApiPropertyOptional({
    example: 'expert',
    enum: ['beginner', 'intermediate', 'advanced', 'expert'],
  })
  level?: 'beginner' | 'intermediate' | 'advanced' | 'expert';

  @ApiPropertyOptional({
    example: 'Architected high-throughput microservices using TypeScript and NestJS',
    description: 'Evidence excerpt from document',
  })
  contextSnippet?: string;
}

export class ExtractedExperienceDto {
  @ApiProperty({ example: 'Staff Backend Engineer', description: 'Job role or project title' })
  title!: string;

  @ApiPropertyOptional({ example: 'Acme Cloud Inc.', description: 'Company or organization' })
  company?: string;

  @ApiPropertyOptional({ example: 'Berlin, Germany', description: 'Geographic location' })
  location?: string;

  @ApiPropertyOptional({ example: 'remote', enum: ['remote', 'hybrid', 'onsite'] })
  workMode?: 'remote' | 'hybrid' | 'onsite';

  @ApiPropertyOptional({ example: 'full_time', enum: ['full_time', 'b2b', 'part_time'] })
  employmentType?: 'full_time' | 'b2b' | 'part_time';

  @ApiPropertyOptional({ example: '2022-01', description: 'Start date (ISO or YYYY-MM)' })
  startDate?: string;

  @ApiPropertyOptional({
    example: null,
    nullable: true,
    description: 'End date or null if current',
  })
  endDate?: string | null;

  @ApiProperty({ example: true, description: "Whether this is the candidate's current position" })
  isCurrent!: boolean;

  @ApiPropertyOptional({
    example: 'Led team of 8 engineers building event-driven order processing system.',
  })
  summary?: string;

  @ApiProperty({ example: ['TypeScript', 'Node.js', 'PostgreSQL', 'Kafka'], type: [String] })
  skills!: string[];

  @ApiPropertyOptional({
    example: 'Overcame major DB locking bottleneck under peak Black Friday load.',
  })
  anecdotes?: string;
}

export class ExtractionDiffDto {
  @ApiProperty({
    type: [ExtractedSkillDto],
    description: 'Skills extracted that are not yet in candidate profile',
  })
  skillsToAdd!: ExtractedSkillDto[];

  @ApiProperty({
    type: [String],
    example: ['Node.js', 'Docker'],
    description: 'Skills already present in profile',
  })
  skillsExisting!: string[];

  @ApiProperty({
    type: [String],
    example: ['Distributed Systems Engineer'],
    description: 'Suggested target titles not yet in preferences',
  })
  titlesToAdd!: string[];

  @ApiProperty({
    type: [String],
    example: ['Senior Backend Engineer'],
    description: 'Titles already present in preferences',
  })
  titlesExisting!: string[];

  @ApiProperty({ type: [String], example: ['lead'], description: 'Suggested seniority levels' })
  suggestedSeniority!: ('entry' | 'mid' | 'senior' | 'lead')[];

  @ApiProperty({ type: [String], example: ['remote'], description: 'Suggested work modes' })
  suggestedWorkModes!: ('remote' | 'hybrid' | 'onsite')[];
}

export class DocumentExtractionResultDto {
  @ApiPropertyOptional({ example: 'doc_550e8400-e29b-41d4-a716-446655440000' })
  documentId?: string;

  @ApiPropertyOptional({ example: 'Senior_Backend_CV_2026.pdf' })
  documentTitle?: string;

  @ApiProperty({ example: '2026-10-25T04:45:00.000Z' })
  extractedAt!: string;

  @ApiProperty({
    example: 'gemini-2.0-flash',
    description: 'Model or heuristic used for extraction',
  })
  modelUsed!: string;

  @ApiPropertyOptional({
    example: 'Staff Backend Engineer | Distributed Systems & Event Streaming',
  })
  headline?: string;

  @ApiPropertyOptional({
    example: 'Experienced distributed systems engineer with 8+ years building high-load APIs.',
  })
  bioSummary?: string;

  @ApiProperty({ type: [ExtractedSkillDto] })
  skills!: ExtractedSkillDto[];

  @ApiProperty({ type: [String], example: ['Staff Backend Engineer', 'Principal Architect'] })
  targetTitles!: string[];

  @ApiProperty({ type: [String], example: ['senior', 'lead'] })
  inferredSeniority!: ('entry' | 'mid' | 'senior' | 'lead')[];

  @ApiProperty({ type: [String], example: ['remote'] })
  inferredWorkModes!: ('remote' | 'hybrid' | 'onsite')[];

  @ApiProperty({ type: [ExtractedExperienceDto] })
  experiences!: ExtractedExperienceDto[];

  @ApiProperty({ type: ExtractionDiffDto })
  diff!: ExtractionDiffDto;
}

// ---------------------------------------------------------------------------
// Apply Extraction DTOs
// ---------------------------------------------------------------------------

export class ApprovedSkillInputDto {
  @ApiProperty({ example: 'TypeScript' })
  name!: string;

  @ApiPropertyOptional({ example: 6 })
  years?: number;

  @ApiPropertyOptional({
    example: 'expert',
    enum: ['beginner', 'intermediate', 'advanced', 'expert'],
  })
  level?: 'beginner' | 'intermediate' | 'advanced' | 'expert';
}

export const ApplyExtractionSchema = z.object({
  selectedSkills: z
    .array(
      z.object({
        name: z.string().min(1),
        years: z.number().nonnegative().optional(),
        level: SkillLevelEnum.optional(),
      }),
    )
    .default([]),
  selectedTitles: z.array(z.string()).optional(),
  selectedSeniority: z.array(SeniorityEnum).optional(),
  selectedWorkModes: z.array(WorkModeEnum).optional(),
  headline: z.string().optional(),
  bioSummary: z.string().optional(),
  updateHeadlineAndBio: z.boolean().default(false),
  experiences: z.array(ExtractedExperienceSchema).optional(),
  importExperiences: z.boolean().default(false),
  syncSearchPreferences: z.boolean().default(true),
});

export class ApplyExtractionDto {
  @ApiProperty({
    type: [ApprovedSkillInputDto],
    description: 'Candidate-approved skills to merge into candidate profile',
  })
  selectedSkills!: ApprovedSkillInputDto[];

  @ApiPropertyOptional({
    type: [String],
    example: ['Staff Backend Engineer'],
    description: 'Target roles to add to candidate profile and search preferences',
  })
  selectedTitles?: string[];

  @ApiPropertyOptional({
    type: [String],
    example: ['senior', 'lead'],
    enum: ['entry', 'mid', 'senior', 'lead'],
    description: 'Seniority levels to assign to candidate profile and preferences',
  })
  selectedSeniority?: ('entry' | 'mid' | 'senior' | 'lead')[];

  @ApiPropertyOptional({
    type: [String],
    example: ['remote', 'hybrid'],
    enum: ['remote', 'hybrid', 'onsite'],
    description: 'Work modes to assign to candidate profile and preferences',
  })
  selectedWorkModes?: ('remote' | 'hybrid' | 'onsite')[];

  @ApiPropertyOptional({
    example: 'Staff Backend Engineer | Cloud Systems',
    description: 'Optional headline to update on profile',
  })
  headline?: string;

  @ApiPropertyOptional({
    example:
      'Seasoned backend engineer specialized in high-performance cloud distributed architectures.',
    description: 'Optional bio narrative to update on profile',
  })
  bioSummary?: string;

  @ApiPropertyOptional({
    example: true,
    default: false,
    description: 'Whether to update profile headline and bio from extraction',
  })
  updateHeadlineAndBio?: boolean;

  @ApiPropertyOptional({
    type: [ExtractedExperienceDto],
    description: 'Candidate-approved experiences to import into candidate profile',
  })
  experiences?: ExtractedExperienceDto[];

  @ApiPropertyOptional({
    example: true,
    default: false,
    description: 'Whether to import career experiences as UserExperience records',
  })
  importExperiences?: boolean;

  @ApiPropertyOptional({
    example: true,
    default: true,
    description: 'Whether to synchronize approved skills and titles into SearchPreferences table',
  })
  syncSearchPreferences?: boolean;
}

export const ParsePreviewSchema = z.object({
  text: z.string().optional(),
  title: z.string().optional(),
});

export class ParsePreviewDto {
  @ApiPropertyOptional({
    example: '# Jane Doe\n\nExperienced Backend Engineer...',
    description: 'Raw plain text or markdown to parse preview',
  })
  text?: string;

  @ApiPropertyOptional({
    example: 'resume.txt',
    description: 'Optional title or filename',
  })
  title?: string;
}

export class ApplyExtractionResponseDto {
  @ApiProperty({ example: 'success' })
  status!: string;

  @ApiProperty({ example: 'Extraction successfully applied to profile and preferences' })
  message!: string;

  @ApiProperty({
    description: 'Number of new skills added to profile',
    example: 4,
  })
  skillsAddedCount!: number;

  @ApiProperty({
    description: 'Number of existing skills updated in profile',
    example: 2,
  })
  skillsUpdatedCount!: number;

  @ApiProperty({
    description: 'Whether search preferences were synchronized',
    example: true,
  })
  preferencesSynchronized!: boolean;

  @ApiProperty({ description: 'Updated candidate profile' })
  profile!: unknown;
}
