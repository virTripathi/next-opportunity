import {
  Controller,
  HttpCode,
  HttpException,
  HttpStatus,
  Post,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import {
  BYOK_HEADER_NAME,
  DEFAULT_BYOK_MODELS,
  type ByokProvider,
  type ByokVerifyResponse,
} from '@nextop/shared-types';
import { RequireStrictJwt } from '../auth/decorators/auth.decorators';
import { RequestContext } from '../common/context/request-context';
import { ByokKeyRequiredException } from '../common/errors';
import {
  ApiStandardErrorResponse,
  ApiStandardResponse,
} from '../common/swagger/api-response.decorator';
import { LlmHarness } from './harness/llm-harness.interface';
import { LlmQuotaExceededError } from './harness/llm-quota-exceeded.error';

export class ByokVerifyResponseDto implements ByokVerifyResponse {
  @ApiProperty({ example: true })
  valid!: boolean;

  @ApiProperty({ enum: ['gemini', 'openai', 'anthropic', 'ollama'], example: 'gemini' })
  provider!: ByokProvider;

  @ApiProperty({ example: 'gemini-2.5-flash' })
  model!: string;
}

const VerifyPingSchema = z.object({
  ok: z.boolean(),
});

@ApiTags('AI')
@ApiBearerAuth('bearerAuth')
@RequireStrictJwt()
@Controller('ai')
export class ByokController {
  constructor(private readonly llmHarness: LlmHarness) {}

  @Post('verify-key')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiHeader({
    name: BYOK_HEADER_NAME,
    required: true,
    description: 'Base64-encoded BYOK credentials JSON to validate',
  })
  @ApiOperation({
    summary: 'Verify browser BYOK API key and model',
    description:
      'Executes a minimal structured ping against the selected AI provider using per-request browser credentials without storing the key.',
  })
  @ApiStandardResponse({
    status: HttpStatus.OK,
    description: 'BYOK credentials verified successfully',
    type: ByokVerifyResponseDto,
  })
  @ApiStandardErrorResponse(
    HttpStatus.PRECONDITION_REQUIRED,
    'BYOK credentials header missing',
    'BYOK_KEY_REQUIRED',
  )
  @ApiStandardErrorResponse(
    HttpStatus.UNPROCESSABLE_ENTITY,
    'Provider rejected the API key',
    'BYOK_KEY_INVALID',
  )
  async verifyKey(): Promise<ByokVerifyResponse> {
    const byok = RequestContext.getByokCredentials();
    if (!byok) {
      throw new ByokKeyRequiredException('Provide an AI key header to verify credentials.');
    }

    const resolvedModel = byok.model || DEFAULT_BYOK_MODELS[byok.provider];

    try {
      await this.llmHarness.generateStructured({
        systemPrompt: 'Respond strictly with valid JSON: {"ok": true}.',
        userPrompt: 'Verify API key.',
        schema: VerifyPingSchema,
        temperature: 0,
        maxTokens: 16,
        responseSchema: {
          type: 'OBJECT',
          properties: {
            ok: { type: 'BOOLEAN' },
          },
          required: ['ok'],
        },
      });
    } catch (err: unknown) {
      if (err instanceof HttpException) {
        throw err;
      }
      if (err instanceof LlmQuotaExceededError) {
        throw new HttpException(err.message, HttpStatus.TOO_MANY_REQUESTS);
      }
      const message = err instanceof Error ? err.message : String(err);
      throw new ServiceUnavailableException(message);
    }

    return {
      valid: true,
      provider: byok.provider,
      model: resolvedModel,
    };
  }
}
