import 'reflect-metadata';
import { HttpClientService } from '../src/common/http/http-client.service';
import { PrismaService } from '../src/storage/prisma.service';
import { LocationsSeederService } from '../src/locations/locations-seeder.service';

async function main() {
  const force = process.argv.includes('--force');
  const prisma = new PrismaService();
  await prisma.$connect();

  try {
    const seeder = new LocationsSeederService(prisma, new HttpClientService());
    const result = await seeder.seedFromGeonames({ force });
    console.log(
      result.skipped
        ? `Location directory already seeded (${result.countries} countries). Pass --force to re-seed.`
        : `Seeded ${result.countries} countries, ${result.states} states, ${result.cities} cities.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('Failed to seed locations:', err);
  process.exit(1);
});
