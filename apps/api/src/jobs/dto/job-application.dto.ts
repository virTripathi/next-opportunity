import { z } from 'zod';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ApplicationStatus } from '@next-opportunity/shared-types';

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

  @ApiProperty({ description: '2-paragraph bespoke application pitch' })
  pitchMarkdown!: string;

  @ApiProperty({
    type: [String],
    description: 'Extracted key strengths grounded in candidate background',
  })
  keyStrengths!: string[];
}
