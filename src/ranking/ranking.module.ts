import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../config/configuration';
import { RankingService } from './ranking.service';
import { RankingProvider } from './contracts/ranking-provider';
import { BaselineRanker } from './baseline.ranker';
import { ModelRanker } from './model.ranker';
import { LlmHarness } from './harness/llm-harness.interface';
import { CustomLlmHarness } from './harness/custom-llm.harness';

/**
 * RankingModule.
 *
 * Configures the active RankingProvider based on RANKING_PROVIDER:
 * - 'baseline': Uses deterministic BaselineRanker (no external calls)
 * - 'gemini': Uses ModelRanker with Google Gemini
 * - 'ollama': Uses ModelRanker with local Ollama
 *
 * LlmHarness is abstracted so that CustomLlmHarness can be swapped with
 * alternative harnesses (such as Vercel AI SDK) without altering ModelRanker.
 */
@Module({
  providers: [
    BaselineRanker,
    CustomLlmHarness,
    {
      provide: LlmHarness,
      useClass: CustomLlmHarness,
    },
    ModelRanker,
    RankingService,
    {
      provide: RankingProvider,
      useFactory: (
        configService: ConfigService<AppConfig, true>,
        baselineRanker: BaselineRanker,
        modelRanker: ModelRanker,
      ) => {
        const provider = configService.get('RANKING_PROVIDER', { infer: true });
        if (provider === 'gemini' || provider === 'ollama') {
          return modelRanker;
        }
        return baselineRanker;
      },
      inject: [ConfigService, BaselineRanker, ModelRanker],
    },
  ],
  exports: [RankingService, RankingProvider, BaselineRanker, ModelRanker, LlmHarness],
})
export class RankingModule {}
