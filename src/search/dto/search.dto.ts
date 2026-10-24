import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class RunSearchDto {
  @ApiPropertyOptional({
    example: 'pref_550e8400-e29b-41d4-a716-446655440000',
    description: 'Specific search preferences ID. Uses default profile preferences if omitted.',
  })
  preferencesId?: string;
}

export class SourceRunSummaryDto {
  @ApiProperty({ example: 'fixture', description: 'Connector source identifier' })
  sourceId!: string;

  @ApiProperty({ example: 'completed', enum: ['pending', 'running', 'completed', 'failed'] })
  status!: string;

  @ApiProperty({ example: 25, description: 'Number of jobs discovered from this source' })
  discovered!: number;

  @ApiProperty({ example: 18, description: 'Number of newly discovered jobs' })
  newJobs!: number;

  @ApiProperty({ example: 7, description: 'Number of duplicate jobs recognized' })
  duplicates!: number;

  @ApiPropertyOptional({
    example: null,
    nullable: true,
    description: 'Error message if source failed',
  })
  errorMessage?: string | null;
}

export class SearchRunSummaryDto {
  @ApiProperty({
    example: 'run_550e8400-e29b-41d4-a716-446655440000',
    description: 'Unique search run identifier',
  })
  searchRunId!: string;

  @ApiProperty({
    example: 'completed',
    enum: ['pending', 'running', 'completed', 'partial', 'failed'],
  })
  status!: string;

  @ApiProperty({ example: 50, description: 'Total jobs discovered across all connectors' })
  totalDiscovered!: number;

  @ApiProperty({ example: 35, description: 'Total new jobs persisted into database' })
  totalNew!: number;

  @ApiProperty({ example: 15, description: 'Total duplicate jobs filtered out' })
  totalDuplicate!: number;

  @ApiProperty({ example: 0, description: 'Number of connectors that encountered an error' })
  totalFailed!: number;

  @ApiProperty({ type: [SourceRunSummaryDto], description: 'Detailed breakdown per job source' })
  sourceResults!: SourceRunSummaryDto[];
}

export class SearchRunRecordDto {
  @ApiProperty({ example: 'run_550e8400-e29b-41d4-a716-446655440000' })
  id!: string;

  @ApiProperty({ example: 'pref_550e8400-e29b-41d4-a716-446655440000' })
  preferencesId!: string;

  @ApiProperty({
    example: 'completed',
    enum: ['pending', 'running', 'completed', 'partial', 'failed'],
  })
  status!: string;

  @ApiProperty({ example: '2026-10-24T18:00:00.000Z' })
  startedAt!: Date;

  @ApiPropertyOptional({ example: '2026-10-24T18:00:10.000Z', nullable: true })
  completedAt?: Date;

  @ApiProperty({ example: 50 })
  totalDiscovered!: number;

  @ApiProperty({ example: 35 })
  totalNew!: number;

  @ApiProperty({ example: 15 })
  totalDuplicate!: number;

  @ApiProperty({ example: 0 })
  totalFailed!: number;
}

export class JobRecordDto {
  @ApiProperty({ example: 'job_550e8400-e29b-41d4-a716-446655440000', description: 'Job UUID' })
  id!: string;

  @ApiProperty({ example: 'fixture', description: 'Connector identifier that scraped this job' })
  sourceId!: string;

  @ApiPropertyOptional({
    example: 'gh-998822',
    nullable: true,
    description: 'Source-specific job ID',
  })
  sourceJobId?: string | null;

  @ApiProperty({ example: 'a8b7c6d5e4f3210...', description: 'Unique hash key for deduplication' })
  deduplicationKey!: string;

  @ApiProperty({
    example: 'https://boards.greenhouse.io/techcorp/jobs/998822',
    description: 'Canonical job posting URL',
  })
  canonicalUrl!: string;

  @ApiProperty({ example: 'TechCorp International', description: 'Hiring company name' })
  company!: string;

  @ApiProperty({ example: 'Senior Distributed Systems Engineer', description: 'Job title' })
  title!: string;

  @ApiPropertyOptional({
    example: 'We are seeking an experienced distributed systems engineer...',
    nullable: true,
  })
  description?: string | null;

  @ApiPropertyOptional({ example: 'Berlin, Germany', nullable: true })
  location?: string | null;

  @ApiPropertyOptional({
    example: 'remote',
    enum: ['remote', 'hybrid', 'onsite', 'any'],
    nullable: true,
  })
  workMode?: string | null;

  @ApiPropertyOptional({
    example: 'full_time',
    enum: ['full_time', 'part_time', 'contract', 'internship'],
    nullable: true,
  })
  employmentType?: string | null;

  @ApiPropertyOptional({
    example: 'senior',
    enum: ['entry', 'mid', 'senior', 'lead', 'any'],
    nullable: true,
  })
  seniority?: string | null;

  @ApiPropertyOptional({ example: '2026-10-24T12:00:00.000Z', nullable: true })
  postedAt?: Date | null;

  @ApiProperty({ example: '2026-10-24T18:00:00.000Z' })
  firstSeenAt!: Date;

  @ApiProperty({ example: '2026-10-24T18:00:00.000Z' })
  lastSeenAt!: Date;

  @ApiProperty({ example: '2026-10-24T18:00:00.000Z' })
  createdAt!: Date;

  @ApiProperty({ example: '2026-10-24T18:00:00.000Z' })
  updatedAt!: Date;
}

export class RankingQueueStatusDto {
  @ApiProperty({ example: 12, description: 'Number of pending jobs queued for AI ranking' })
  queueLength!: number;

  @ApiProperty({ example: 2, description: 'Number of ranking tasks currently processing' })
  inFlight!: number;

  @ApiProperty({
    example: 0,
    description: 'Number of permanently failed jobs in dead letter queue',
  })
  deadLetterCount!: number;
}

export class RankingProcessResultDto {
  @ApiProperty({ example: 'ok' })
  status!: string;

  @ApiProperty({ example: 10, description: 'Number of candidate jobs ranked in this batch' })
  processed!: number;
}
