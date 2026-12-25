import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { StorageModule } from '../storage/storage.module';
import { DocumentsModule } from '../documents/documents.module';
import { RankingModule } from '../ranking/ranking.module';
import { EmbeddingsModule } from '../embeddings/embeddings.module';
import { AutofillController } from './autofill.controller';
import { AutofillRepository } from './autofill.repository';
import { AutofillService } from './autofill.service';
import { AutofillAiService } from './autofill-ai.service';
import { PrismaAutofillRepository } from './prisma-autofill.repository';

@Module({
  imports: [StorageModule, AuthModule, DocumentsModule, RankingModule, EmbeddingsModule],
  controllers: [AutofillController],
  providers: [
    AutofillService,
    AutofillAiService,
    {
      provide: AutofillRepository,
      useClass: PrismaAutofillRepository,
    },
  ],
  exports: [AutofillService, AutofillAiService],
})
export class AutofillModule {}
