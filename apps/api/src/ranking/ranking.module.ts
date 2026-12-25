import { OpenAiFallbackService } from './harness/openai-fallback.service';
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

import { StorageModule } from '../storage/storage.module';
import { LocationsModule } from '../locations/locations.module';
import { SponsorsModule } from '../sponsors/sponsors.module';
import { EmbeddingsModule } from '../embeddings/embeddings.module';
import { HardFilterService } from './funnel/hard-filter.service';
import { LocalCoarseMatcher } from './funnel/local-coarse-matcher.service';
import { DeterministicScorerService } from './funnel/deterministic-scorer.service';
import { FeasibilityScorerService } from './funnel/feasibility-scorer.service';
import { ByokController } from './byok.controller';

/**
 * RankingModule.
 *
 * Configures the active RankingProvider and RankingQueue:
 * - Funnel: HardFilterService (Stage 1), LocalCoarseMatcher (Stage 2)
 * - RankingProvider: BaselineRanker | ModelRanker (Stage 3 Deep AI)
 * - LlmHarness: CustomLlmHarness (Gemini / Ollama / OpenAI / Anthropic)
 * - RankingQueue: InternalRankingQueue
 * - RankingWorkerService: Background consumer processing unranked jobs with retries
 */
@Module({
  imports: [
    JobsModule,
    PreferencesModule,
    StorageModule,
    LocationsModule,
    SponsorsModule,
    EmbeddingsModule,
  ],
  controllers: [ByokController],
  providers: [
    HardFilterService,
    LocalCoarseMatcher,
    DeterministicScorerService,
    FeasibilityScorerService,
    BaselineRanker,
    OpenAiFallbackService,
    CustomLlmHarness,
    {
      provide: LlmHarness,
      useExisting: CustomLlmHarness,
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
    HardFilterService,
    LocalCoarseMatcher,
    DeterministicScorerService,
    FeasibilityScorerService,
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
