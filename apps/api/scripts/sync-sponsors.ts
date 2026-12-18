import 'reflect-metadata';
import fs from 'node:fs';
import { HttpClientService } from '../src/common/http/http-client.service';
import { PrismaService } from '../src/storage/prisma.service';
import { PrismaSponsorsRepository } from '../src/sponsors/prisma-sponsors.repository';
import { SponsorAdapterRegistry } from '../src/sponsors/sponsor-adapter.registry';
import { SponsorSyncService } from '../src/sponsors/sponsor-sync.service';
import { UkHomeOfficeSponsorAdapter } from '../src/sponsors/adapters/uk-home-office.adapter';
import { NlIndSponsorAdapter } from '../src/sponsors/adapters/nl-ind.adapter';
import { CaLmiaSponsorAdapter } from '../src/sponsors/adapters/ca-lmia.adapter';
import { UsUscisSponsorAdapter } from '../src/sponsors/adapters/us-uscis.adapter';
import { IeDeteSponsorAdapter } from '../src/sponsors/adapters/ie-dete.adapter';
import { DkSiriSponsorAdapter } from '../src/sponsors/adapters/dk-siri.adapter';
import { AuAbfSanctionsAdapter } from '../src/sponsors/adapters/au-abf-sanctions.adapter';

async function main() {
  const args = process.argv.slice(2);
  const auCsvArg = args.find((a) => a.startsWith('--au-csv='));
  const sourceFilterArg = args.find((a) => a.startsWith('--sources='));
  const sourceIds = sourceFilterArg
    ? sourceFilterArg
        .slice('--sources='.length)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;

  const prisma = new PrismaService();
  await prisma.$connect();

  try {
    const http = new HttpClientService();
    const repo = new PrismaSponsorsRepository(prisma);
    const registry = new SponsorAdapterRegistry();
    registry.register(new UkHomeOfficeSponsorAdapter(http));
    registry.register(new NlIndSponsorAdapter(http));
    registry.register(new CaLmiaSponsorAdapter(http));
    registry.register(new UsUscisSponsorAdapter(http));
    registry.register(new IeDeteSponsorAdapter(http));
    registry.register(new DkSiriSponsorAdapter(http));
    registry.register(new AuAbfSanctionsAdapter(http));

    const syncService = new SponsorSyncService(registry, repo);

    if (auCsvArg) {
      const csvPath = auCsvArg.slice('--au-csv='.length);
      const csvText = fs.readFileSync(csvPath, 'utf8');
      const count = await syncService.importAustralianCsv(csvText, 'historical');
      console.log(`Imported ${count} Australian sponsor records from ${csvPath}`);
      return;
    }

    const results = await syncService.syncAll(sourceIds);
    for (const r of results) {
      console.log(
        `[${r.countryIso2}] ${r.sourceId}: ${r.status} (${r.recordsProcessed} records)` +
          (r.errorMessage ? ` — ${r.errorMessage}` : ''),
      );
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('Sponsor sync failed:', err);
  process.exit(1);
});
