import { Module, OnModuleInit } from '@nestjs/common';
import { HttpModule } from '../common/http/http.module';
import { StorageModule } from '../storage/storage.module';
import { UkHomeOfficeSponsorAdapter } from './adapters/uk-home-office.adapter';
import { NlIndSponsorAdapter } from './adapters/nl-ind.adapter';
import { CaLmiaSponsorAdapter } from './adapters/ca-lmia.adapter';
import { UsUscisSponsorAdapter } from './adapters/us-uscis.adapter';
import { IeDeteSponsorAdapter } from './adapters/ie-dete.adapter';
import { DkSiriSponsorAdapter } from './adapters/dk-siri.adapter';
import { AuAbfSanctionsAdapter } from './adapters/au-abf-sanctions.adapter';
import { SponsorAdapterRegistry } from './sponsor-adapter.registry';
import { SponsorsRepository } from './sponsors.repository';
import { PrismaSponsorsRepository } from './prisma-sponsors.repository';
import { SponsorSyncService } from './sponsor-sync.service';
import { SponsorSyncScheduler } from './sponsor-sync.scheduler';
import { SponsorLookupService } from './sponsor-lookup.service';

@Module({
  imports: [StorageModule, HttpModule],
  providers: [
    {
      provide: SponsorsRepository,
      useClass: PrismaSponsorsRepository,
    },
    SponsorAdapterRegistry,
    UkHomeOfficeSponsorAdapter,
    NlIndSponsorAdapter,
    CaLmiaSponsorAdapter,
    UsUscisSponsorAdapter,
    IeDeteSponsorAdapter,
    DkSiriSponsorAdapter,
    AuAbfSanctionsAdapter,
    SponsorSyncService,
    SponsorSyncScheduler,
    SponsorLookupService,
  ],
  exports: [SponsorsRepository, SponsorAdapterRegistry, SponsorSyncService, SponsorLookupService],
})
export class SponsorsModule implements OnModuleInit {
  constructor(
    private readonly registry: SponsorAdapterRegistry,
    private readonly ukAdapter: UkHomeOfficeSponsorAdapter,
    private readonly nlAdapter: NlIndSponsorAdapter,
    private readonly caAdapter: CaLmiaSponsorAdapter,
    private readonly usAdapter: UsUscisSponsorAdapter,
    private readonly ieAdapter: IeDeteSponsorAdapter,
    private readonly dkAdapter: DkSiriSponsorAdapter,
    private readonly auAdapter: AuAbfSanctionsAdapter,
  ) {}

  onModuleInit(): void {
    this.registry.register(this.ukAdapter);
    this.registry.register(this.nlAdapter);
    this.registry.register(this.caAdapter);
    this.registry.register(this.usAdapter);
    this.registry.register(this.ieAdapter);
    this.registry.register(this.dkAdapter);
    this.registry.register(this.auAdapter);
  }
}
