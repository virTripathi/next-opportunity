import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../config/configuration';
import { JobsModule } from '../jobs/jobs.module';
import { PreferencesModule } from '../preferences/preferences.module';
import { RankingService } from './ranking.service';
import { RankingProvider } from './contracts/ranking-provider';
import { BaselineRanker } from './baseline.ranker';
import { ModelRanker } from './model.ranker';
import { LlmHarness } from './harness/llm-harness.interface';
import { CustomLlmHarness } from './harness/custom-llm.harness';
import { RankingQueue } from './queue/ranking-queue.interface';
import { InternalRankingQueue } from './queue/internal-ranking.queue';
import { RankingWorkerService } from './queue/ranking-worker.service';

/**
 * RankingModule.
 *
 * Configures the active RankingProvider and RankingQueue:
 * - RankingProvider: BaselineRanker | ModelRanker (Gemini / Ollama)
 * - LlmHarness: CustomLlmHarness (can be swapped with Vercel AI SDK)
 * - RankingQueue: InternalRankingQueue (can be swapped with Redis / BullMQ)
 * - RankingWorkerService: Background consumer processing unranked jobs every minute with retries
 */
@Module({
  imports: [JobsModule, PreferencesModule],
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
    InternalRankingQueue,
    {
      provide: RankingQueue,
      useClass: InternalRankingQueue,
    },
    RankingWorkerService,
  ],
  exports: [
    RankingService,
    RankingProvider,
    BaselineRanker,
    ModelRanker,
    LlmHarness,
    RankingQueue,
    RankingWorkerService,
  ],
})
export class RankingModule {}
