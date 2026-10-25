import { applyDecorators, HttpStatus, Type } from '@nestjs/common';
import { ApiExtraModels, ApiResponse, getSchemaPath } from '@nestjs/swagger';
import { ApiErrorEnvelopeDto, ApiSuccessEnvelopeDto } from './api-response.dto';

export interface ApiStandardResponseOptions<TModel extends Type<unknown>> {
  status?: HttpStatus | number;
  description?: string;
  type?: TModel;
  isArray?: boolean;
}

/**
 * Decorates an endpoint to document its unified ApiSuccessResponse envelope in Swagger.
 */
export function ApiStandardResponse<TModel extends Type<unknown>>(
  options: ApiStandardResponseOptions<TModel> = {},
) {
  const {
    status = HttpStatus.OK,
    description = 'Successful operation',
    type,
    isArray = false,
  } = options;

  if (!type) {
    return applyDecorators(
      ApiExtraModels(ApiSuccessEnvelopeDto),
      ApiResponse({
        status,
        description,
        schema: {
          allOf: [
            { $ref: getSchemaPath(ApiSuccessEnvelopeDto) },
            {
              properties: {
                statusCode: { type: 'number', example: status },
                data: { type: 'object', nullable: true },
              },
            },
          ],
        },
      }),
    );
  }

  const dataSchema = isArray
    ? {
        type: 'array',
        items: { $ref: getSchemaPath(type) },
      }
    : {
        $ref: getSchemaPath(type),
      };

  return applyDecorators(
    ApiExtraModels(ApiSuccessEnvelopeDto, type),
    ApiResponse({
      status,
      description,
      schema: {
        allOf: [
          { $ref: getSchemaPath(ApiSuccessEnvelopeDto) },
          {
            properties: {
              statusCode: { type: 'number', example: status },
              data: dataSchema,
            },
          },
        ],
      },
    }),
  );
}

/**
 * Decorates an endpoint with standard ApiErrorResponse envelope documentation.
 */
export function ApiStandardErrorResponse(
  status: HttpStatus | number,
  description: string,
  error = 'ERROR',
) {
  return applyDecorators(
    ApiExtraModels(ApiErrorEnvelopeDto),
    ApiResponse({
      status,
      description,
      schema: {
        allOf: [
          { $ref: getSchemaPath(ApiErrorEnvelopeDto) },
          {
            properties: {
              statusCode: { type: 'number', example: status },
              error: { type: 'string', example: error },
            },
          },
        ],
      },
    }),
  );
}
