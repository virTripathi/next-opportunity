import { z } from 'zod';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ApplicationStatus } from '@runglane/shared-types';

const APPLICATION_STATUS_VALUES = [
  'VIEWED',
  'SAVED',
  'APPLIED',
  'INTERVIEWING',
  'OFFERED',
  'REJECTED',
] as const;

export const TrackApplicationSchema = z.object({
  jobId: z.string().min(1, 'Job ID is required'),
  status: z.enum(APPLICATION_STATUS_VALUES).default('SAVED'),
  notes: z.string().max(5000).optional(),
  appliedAt: z.string().datetime().optional().nullable(),
});

export type TrackApplicationInput = z.infer<typeof TrackApplicationSchema>;

export class TrackApplicationDto {
  @ApiProperty({ description: 'Job UUID' })
  jobId!: string;

  @ApiPropertyOptional({
    enum: ['VIEWED', 'SAVED', 'APPLIED', 'INTERVIEWING', 'OFFERED', 'REJECTED'],
    default: 'SAVED',
  })
  status?: ApplicationStatus;

  @ApiPropertyOptional({ description: 'Optional personal application notes' })
  notes?: string;

  @ApiPropertyOptional({ description: 'ISO date string when applied' })
  appliedAt?: string | Date;
}

export const UpdateApplicationSchema = z.object({
  status: z.enum(APPLICATION_STATUS_VALUES).optional(),
  notes: z.string().max(5000).optional(),
  appliedAt: z.string().datetime().optional().nullable(),
});

export type UpdateApplicationInput = z.infer<typeof UpdateApplicationSchema>;

export class UpdateApplicationDto {
  @ApiPropertyOptional({
    enum: ['VIEWED', 'SAVED', 'APPLIED', 'INTERVIEWING', 'OFFERED', 'REJECTED'],
  })
  status?: ApplicationStatus;

  @ApiPropertyOptional({ description: 'Personal application notes' })
  notes?: string;

  @ApiPropertyOptional({ description: 'ISO date string when applied' })
  appliedAt?: string | Date;
}

export class TailoredPitchResponseDto {
  @ApiProperty({ description: 'Target job ID' })
  jobId!: string;

  @ApiProperty({ description: 'Single-paragraph bespoke application pitch (max 600 characters)' })
  pitchMarkdown!: string;

  @ApiProperty({
    type: [String],
    description: 'Extracted key strengths grounded in candidate background',
  })
  keyStrengths!: string[];
}

export const TranslateJobSchema = z.object({
  targetLang: z.enum(['en']).default('en'),
});

export class TranslateJobDto {
  @ApiPropertyOptional({ enum: ['en'], default: 'en' })
  targetLang?: 'en';
}

export class JobTranslationResponseDto {
  @ApiProperty()
  jobId!: string;

  @ApiProperty({ example: 'en' })
  targetLang!: string;

  @ApiPropertyOptional({ nullable: true, example: 'de' })
  detectedLanguage!: string | null;

  @ApiProperty()
  translatedDescription!: string;

  @ApiProperty()
  cached!: boolean;

  @ApiProperty()
  provider!: string;

  @ApiProperty()
  model!: string;
}

export const CreateJobNoteSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, 'Note content is required')
    .max(5000, 'Note must be at most 5000 characters'),
});

export class CreateJobNoteDto {
  @ApiProperty({ description: 'Note content (1-5000 chars)' })
  content!: string;
}

export const UpdateJobNoteSchema = CreateJobNoteSchema;

export class UpdateJobNoteDto {
  @ApiProperty({ description: 'Updated note content (1-5000 chars)' })
  content!: string;
}

export const GenerateTailoredDocumentSchema = z.object({
  regenerate: z.boolean().optional().default(false),
});

export class GenerateTailoredDocumentDto {
  @ApiPropertyOptional({ default: false })
  regenerate?: boolean;
}

export class TailoredCoverLetterResponseDto {
  @ApiPropertyOptional()
  id?: string;

  @ApiProperty()
  jobId!: string;

  @ApiProperty({ example: 'en' })
  language!: 'en';

  @ApiPropertyOptional({ nullable: true })
  subjectLine!: string | null;

  @ApiProperty()
  contentMarkdown!: string;

  @ApiProperty({ type: [String] })
  groundedHighlights!: string[];

  @ApiProperty()
  provider!: string;

  @ApiProperty()
  model!: string;

  @ApiProperty()
  cached!: boolean;
}

export class TailoredResumeExperienceItemDto {
  @ApiProperty()
  title!: string;

  @ApiPropertyOptional({ nullable: true })
  company?: string | null;

  @ApiPropertyOptional({ nullable: true })
  period?: string | null;

  @ApiPropertyOptional({ nullable: true })
  location?: string | null;

  @ApiProperty({ type: [String] })
  bullets!: string[];
}

export class TailoredResumeProjectItemDto {
  @ApiProperty()
  name!: string;

  @ApiPropertyOptional({ nullable: true })
  techStack?: string | null;

  @ApiPropertyOptional({ nullable: true })
  url?: string | null;

  @ApiProperty({ type: [String] })
  bullets!: string[];
}

export class TailoredResumeResponseDto {
  @ApiPropertyOptional()
  id?: string;

  @ApiProperty()
  jobId!: string;

  @ApiProperty({ example: 'en' })
  language!: 'en';

  @ApiProperty()
  candidateName!: string;

  @ApiPropertyOptional({ nullable: true })
  contactLine!: string | null;

  @ApiProperty()
  targetTitle!: string;

  @ApiProperty()
  professionalSummary!: string;

  @ApiProperty({ type: [String] })
  highlightedSkills!: string[];

  @ApiProperty({ type: [TailoredResumeExperienceItemDto] })
  tailoredExperiences!: TailoredResumeExperienceItemDto[];

  @ApiPropertyOptional({ type: [TailoredResumeProjectItemDto] })
  openSource?: TailoredResumeProjectItemDto[];

  @ApiPropertyOptional({ type: [TailoredResumeProjectItemDto] })
  projects?: TailoredResumeProjectItemDto[];

  @ApiProperty({ type: [String] })
  education!: string[];

  @ApiProperty({ type: [String] })
  certifications!: string[];

  @ApiPropertyOptional({ type: [String] })
  languages?: string[];

  @ApiProperty({ type: [String] })
  gapsNotClaimed!: string[];

  @ApiProperty()
  contentMarkdown!: string;

  @ApiProperty()
  provider!: string;

  @ApiProperty()
  model!: string;

  @ApiProperty()
  cached!: boolean;
}
