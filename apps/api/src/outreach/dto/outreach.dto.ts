import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { HttpUrlSchema } from '@next-opportunity/shared-types';
import { z } from 'zod';

export const OutreachPlatformSchema = z.enum(['linkedin', 'x', 'gmail']);
export const OutreachTargetStatusSchema = z.enum([
  'APPLIED',
  'CONNECT_SENT',
  'CONNECTED',
  'REFERRAL_SENT',
  'REPLIED',
  'SKIPPED',
]);
export const OutreachPersonaSchema = z.enum(['engineer', 'em', 'recruiter']);
export const OutreachMatchConfidenceSchema = z.enum(['exact', 'company_fallback', 'needs_review']);
export const ConnectionDegreeSchema = z.enum(['1st', '2nd', '3rd', 'pending', 'unknown']);

export const ResolveProfileQuerySchema = z.object({
  profileUrl: HttpUrlSchema,
  platform: z.enum(['linkedin', 'x']).optional(),
  fullName: z.string().optional(),
  headline: z.string().optional(),
  company: z.string().optional(),
  connectionDegree: ConnectionDegreeSchema.optional(),
  hasConnectButton: z
    .preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
    .optional(),
  hasMessageButton: z
    .preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
    .optional(),
});

export const BindOutreachTargetSchema = z.object({
  profileUrl: HttpUrlSchema,
  platform: z.enum(['linkedin', 'x']),
  fullName: z.string().min(1, 'fullName is required').max(200),
  headline: z.string().max(400).nullable().optional(),
  company: z.string().max(200).nullable().optional(),
  externalHandle: z.string().max(200).nullable().optional(),
  jobApplicationId: z.string().uuid().nullable().optional(),
  persona: OutreachPersonaSchema.nullable().optional(),
  status: OutreachTargetStatusSchema.optional(),
  connectionDegree: ConnectionDegreeSchema.optional(),
  generateDraft: z.boolean().optional(),
});

export const UpdateOutreachTargetSchema = z.object({
  status: OutreachTargetStatusSchema.optional(),
  jobApplicationId: z.string().uuid().nullable().optional(),
  connectNoteDraft: z.string().max(300).optional(),
  xOutreachDraft: z.string().max(2000).optional(),
  referralDraft: z.string().max(4000).optional(),
  matchConfidence: OutreachMatchConfidenceSchema.optional(),
});

export class ResolveProfileDto {
  @ApiProperty({ example: 'https://www.linkedin.com/in/jane-doe' })
  profileUrl!: string;

  @ApiPropertyOptional({ enum: ['linkedin', 'x'] })
  platform?: 'linkedin' | 'x';

  @ApiPropertyOptional({ example: 'Jane Doe' })
  fullName?: string;

  @ApiPropertyOptional({ example: 'Staff Software Engineer at Acme' })
  headline?: string;

  @ApiPropertyOptional({ example: 'Acme' })
  company?: string;

  @ApiPropertyOptional({ enum: ['1st', '2nd', '3rd', 'pending', 'unknown'] })
  connectionDegree?: '1st' | '2nd' | '3rd' | 'pending' | 'unknown';

  @ApiPropertyOptional()
  hasConnectButton?: boolean;

  @ApiPropertyOptional()
  hasMessageButton?: boolean;
}

export class BindOutreachTargetDto {
  @ApiProperty({ example: 'https://www.linkedin.com/in/jane-doe' })
  profileUrl!: string;

  @ApiProperty({ enum: ['linkedin', 'x'] })
  platform!: 'linkedin' | 'x';

  @ApiProperty({ example: 'Jane Doe' })
  fullName!: string;

  @ApiPropertyOptional()
  headline?: string | null;

  @ApiPropertyOptional()
  company?: string | null;

  @ApiPropertyOptional()
  externalHandle?: string | null;

  @ApiPropertyOptional()
  jobApplicationId?: string | null;

  @ApiPropertyOptional({ enum: ['engineer', 'em', 'recruiter'] })
  persona?: 'engineer' | 'em' | 'recruiter' | null;

  @ApiPropertyOptional({
    enum: ['APPLIED', 'CONNECT_SENT', 'CONNECTED', 'REFERRAL_SENT', 'REPLIED', 'SKIPPED'],
  })
  status?: 'APPLIED' | 'CONNECT_SENT' | 'CONNECTED' | 'REFERRAL_SENT' | 'REPLIED' | 'SKIPPED';

  @ApiPropertyOptional({ enum: ['1st', '2nd', '3rd', 'pending', 'unknown'] })
  connectionDegree?: '1st' | '2nd' | '3rd' | 'pending' | 'unknown';

  @ApiPropertyOptional()
  generateDraft?: boolean;
}

export class UpdateOutreachTargetDto {
  @ApiPropertyOptional({
    enum: ['APPLIED', 'CONNECT_SENT', 'CONNECTED', 'REFERRAL_SENT', 'REPLIED', 'SKIPPED'],
  })
  status?: 'APPLIED' | 'CONNECT_SENT' | 'CONNECTED' | 'REFERRAL_SENT' | 'REPLIED' | 'SKIPPED';

  @ApiPropertyOptional()
  jobApplicationId?: string | null;

  @ApiPropertyOptional({ maxLength: 300 })
  connectNoteDraft?: string;

  @ApiPropertyOptional()
  xOutreachDraft?: string;

  @ApiPropertyOptional()
  referralDraft?: string;

  @ApiPropertyOptional({ enum: ['exact', 'company_fallback', 'needs_review'] })
  matchConfidence?: 'exact' | 'company_fallback' | 'needs_review';
}
