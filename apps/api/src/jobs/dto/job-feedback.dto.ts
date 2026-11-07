import { z } from 'zod';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  JobFeedbackPayload,
  MissedJobPayload,
  MissedJobDomSnapshot,
} from '@next-opportunity/shared-types';

export const MissedJobSchema = z.object({
  url: z.string().url('A valid URL is required'),
  title: z.string().max(300).optional(),
  message: z.string().max(2000).optional(),
  domSnapshot: z.union([z.string(), z.record(z.unknown())]).optional() as z.ZodType<
    string | MissedJobDomSnapshot | undefined
  >,
  metadata: z.record(z.unknown()).optional(),
});

export type MissedJobInput = z.infer<typeof MissedJobSchema>;

export class MissedJobDto implements MissedJobPayload {
  @ApiProperty({ example: 'https://careers.company.com/job/123' })
  url!: string;

  @ApiPropertyOptional({ example: 'Staff Backend Engineer' })
  title?: string;

  @ApiPropertyOptional({ example: 'Apply button is in an iframe' })
  message?: string;

  @ApiPropertyOptional({ example: '<html><body>...</body></html>' })
  domSnapshot?: string | MissedJobDomSnapshot;

  @ApiPropertyOptional({ type: Object })
  metadata?: Record<string, unknown>;
}

export const JobFeedbackSchema = z.object({
  jobId: z.string().min(1, 'jobId is required'),
  feedback: z.string().min(1, 'feedback is required').max(5000),
  pageMarkdown: z.string().min(1, 'pageMarkdown is required').max(100000),
  domSnapshot: z.union([z.string(), z.record(z.unknown())]).optional() as z.ZodType<
    string | MissedJobDomSnapshot | undefined
  >,
});

export type JobFeedbackInput = z.infer<typeof JobFeedbackSchema>;

export class JobFeedbackDto implements JobFeedbackPayload {
  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
  jobId!: string;

  @ApiProperty({ example: 'I have 5 years in Rust, but score was 40% skipping this role.' })
  feedback!: string;

  @ApiProperty({ example: '# Senior Software Engineer\n\nJob description...' })
  pageMarkdown!: string;

  @ApiPropertyOptional({ example: '<html><body>...</body></html>' })
  domSnapshot?: string | MissedJobDomSnapshot;
}
