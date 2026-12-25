import { Controller, HttpCode, HttpStatus, Logger, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import {
  BYOK_HEADER_NAME,
  DEFAULT_BYOK_MODELS,
  type ByokProvider,
  type ByokVerifyResponse,
} from '@runglane/shared-types';
import { RequireStrictJwt } from '../auth/decorators/auth.decorators';
import { RequestContext } from '../common/context/request-context';
import { ByokKeyRequiredException } from '../common/errors';
import { invokeLlmWithHttpErrors } from '../common/llm/llm-error.util';
import {
  ApiStandardErrorResponse,
  ApiStandardResponse,
} from '../common/swagger/api-response.decorator';
import { HttpClientService } from '../common/http/http-client.service';
import { verifyGeminiModel } from './harness/llm-provider-strategies';
import { LlmHarness } from './harness/llm-harness.interface';

export class ByokVerifyResponseDto implements ByokVerifyResponse {
  @ApiProperty({ example: true })
  valid!: boolean;

  @ApiProperty({ enum: ['gemini', 'openai', 'anthropic', 'ollama'], example: 'gemini' })
  provider!: ByokProvider;

  @ApiProperty({ example: 'gemini-3.5-flash-lite' })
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
  private readonly logger = new Logger(ByokController.name);

  constructor(
    private readonly llmHarness: LlmHarness,
    private readonly http: HttpClientService,
  ) {}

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
      'Checks Gemini model metadata or runs a structured ping for other providers using per-request browser credentials without storing the key.',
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

    await invokeLlmWithHttpErrors(this.logger, byok.provider, 'BYOK key verification', async () => {
      if (byok.provider === 'gemini')
        return verifyGeminiModel(this.http, byok.apiKey, resolvedModel);
      await this.llmHarness.generateStructured({
        purpose: 'verify',
        schemaName: 'verify_key',
        systemPrompt: 'Output strictly one raw JSON object {"ok": true} with no prose or markdown.',
        userPrompt: 'Verify API key.',
        schema: VerifyPingSchema,
        temperature: 0,
        maxTokens: 512,
        responseSchema: {
          type: 'OBJECT',
          properties: {
            ok: { type: 'BOOLEAN' },
          },
          required: ['ok'],
        },
      });
    });

    return {
      valid: true,
      provider: byok.provider,
      model: resolvedModel,
    };
  }
}
