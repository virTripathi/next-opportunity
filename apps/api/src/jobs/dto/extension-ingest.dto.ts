import { z } from 'zod';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ExtensionIngestPayload, HttpUrlSchema } from '@next-opportunity/shared-types';

export const ExtensionIngestSchema = z.object({
  sourceJobId: z.string().max(200).optional().nullable(),
  canonicalUrl: HttpUrlSchema,
  applyUrl: HttpUrlSchema.optional().nullable(),
  title: z.string().min(1, 'Title cannot be empty').max(300),
  company: z.string().min(1, 'Company cannot be empty').max(200),
  description: z.string().max(100000).optional().nullable(),
  location: z.string().max(200).optional().nullable(),
  workMode: z.string().max(50).optional().nullable(),
  employmentType: z.string().max(50).optional().nullable(),
  seniority: z.string().max(50).optional().nullable(),
  rawSalary: z.string().max(100).optional().nullable(),
  postedAt: z
    .string()
    .refine((val) => !Number.isNaN(Date.parse(val)), 'postedAt must be a valid date string')
    .optional()
    .nullable(),
  forceRerank: z.boolean().optional(),
});

export type ExtensionIngestInput = z.infer<typeof ExtensionIngestSchema>;

export class ExtensionIngestDto implements ExtensionIngestPayload {
  @ApiPropertyOptional({
    example: false,
    description: 'Force re-ranking even if the job has already been evaluated',
  })
  forceRerank?: boolean;

  @ApiPropertyOptional({
    example: '4258059731',
    description: 'Platform-specific job ID when available',
  })
  sourceJobId?: string | null;

  @ApiProperty({
    example: 'https://company.com/jobs/123',
    description: 'Canonical job posting URL',
  })
  canonicalUrl!: string;

  @ApiPropertyOptional({
    example: 'https://boards.greenhouse.io/company/jobs/123',
    description: 'Direct apply URL',
  })
  applyUrl?: string | null;

  @ApiProperty({ example: 'Staff Backend Engineer', description: 'Job title' })
  title!: string;

  @ApiProperty({ example: 'Acme Technologies', description: 'Hiring company name' })
  company!: string;

  @ApiPropertyOptional({
    example: 'We are looking for a Staff Backend Engineer...',
    description: 'Full job description text',
  })
  description?: string | null;

  @ApiPropertyOptional({ example: 'San Francisco, CA / Remote', description: 'Job location' })
  location?: string | null;

  @ApiPropertyOptional({ example: 'remote', description: 'Work mode: remote | hybrid | onsite' })
  workMode?: string | null;

  @ApiPropertyOptional({
    example: 'full_time',
    description: 'Employment type: full_time | contract | part_time | internship',
  })
  employmentType?: string | null;

  @ApiPropertyOptional({
    example: 'senior',
    description: 'Seniority level: entry | mid | senior | lead',
  })
  seniority?: string | null;

  @ApiPropertyOptional({
    example: '$180,000 - $220,000',
    description: 'Disclosed compensation or salary range',
  })
  rawSalary?: string | null;

  @ApiPropertyOptional({ example: '2026-10-25T12:00:00Z', description: 'Posting date' })
  postedAt?: string | null;
}
