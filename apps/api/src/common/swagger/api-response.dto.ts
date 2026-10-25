import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type {
  ApiErrorResponse,
  ApiMeta,
  ApiSuccessResponse,
  ApiValidationIssue,
} from '@next-opportunity/shared-types';

export class ApiValidationIssueDto implements ApiValidationIssue {
  @ApiProperty({ example: 'email', description: 'Field path causing validation error' })
  path!: string;

  @ApiProperty({ example: 'Invalid email address', description: 'Validation error description' })
  message!: string;

  @ApiPropertyOptional({ example: 'invalid_string', description: 'Internal validation error code' })
  code?: string;
}

export class ApiMetaDto implements ApiMeta {
  @ApiPropertyOptional({ example: 42, description: 'Total number of items available' })
  total?: number;

  @ApiPropertyOptional({ example: 50, description: 'Number of items returned in the batch' })
  limit?: number;

  @ApiPropertyOptional({ example: 0, description: 'Offset/page position' })
  offset?: number;

  @ApiPropertyOptional({ example: false, description: 'Indicates if more records exist' })
  hasMore?: boolean;
}

export class ApiSuccessEnvelopeDto implements Omit<ApiSuccessResponse, 'data'> {
  @ApiProperty({ example: true, description: 'Indicates successful execution' })
  success!: true;

  @ApiProperty({ example: 200, description: 'HTTP status code matching response header' })
  statusCode!: number;

  @ApiProperty({
    example: 'd9b7a641-69fd-426b-a25e-04987ca9910f',
    nullable: true,
    description: 'Correlated distributed trace ID',
  })
  traceId!: string | null;

  @ApiProperty({
    example: '2026-10-24T18:00:00.000Z',
    description: 'ISO-8601 UTC timestamp when response was generated',
  })
  timestamp!: string;

  @ApiPropertyOptional({
    example: 'Operation completed successfully',
    description: 'Optional operational message',
  })
  message?: string;

  @ApiPropertyOptional({
    type: () => ApiMetaDto,
    description: 'Optional pagination and search metadata',
  })
  meta?: ApiMetaDto;
}

export class ApiErrorEnvelopeDto implements ApiErrorResponse {
  @ApiProperty({ example: false, description: 'Indicates failed execution' })
  success!: false;

  @ApiProperty({ example: 400, description: 'HTTP status code matching error' })
  statusCode!: number;

  @ApiProperty({
    example: 'd9b7a641-69fd-426b-a25e-04987ca9910f',
    nullable: true,
    description: 'Correlated distributed trace ID for troubleshooting',
  })
  traceId!: string | null;

  @ApiProperty({
    example: '2026-10-24T18:00:00.000Z',
    description: 'ISO-8601 UTC timestamp when response was generated',
  })
  timestamp!: string;

  @ApiProperty({
    type: () => Object,
    nullable: true,
    default: null,
    example: null,
    description: 'Null data payload for errors',
  })
  data!: null;

  @ApiProperty({ example: 'BAD_REQUEST', description: 'Standard error category code' })
  error!: string;

  @ApiProperty({
    example: 'Validation failed for one or more fields',
    description: 'User-friendly error explanation',
  })
  message!: string;

  @ApiPropertyOptional({
    type: () => [ApiValidationIssueDto],
    description: 'List of fine-grained validation issues if applicable',
  })
  issues?: ApiValidationIssueDto[];
}
