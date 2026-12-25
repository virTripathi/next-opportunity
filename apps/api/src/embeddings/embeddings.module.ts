import { Module } from '@nestjs/common';
import { HttpModule } from '../common/http/http.module';
import { StorageModule } from '../storage/storage.module';
import { EmbeddingService } from './embedding.service';
import { HybridSearchRepository } from './hybrid-search.repository';

@Module({
  imports: [HttpModule, StorageModule],
  providers: [EmbeddingService, HybridSearchRepository],
  exports: [EmbeddingService, HybridSearchRepository],
})
export class EmbeddingsModule {}

