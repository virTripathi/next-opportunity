import { PrismaClient } from '@prisma/client';

async function main() {
  const prisma = new PrismaClient();
  try {
    const limitArg = process.argv[2] ? parseInt(process.argv[2], 10) : undefined;
    let count = 0;
    if (limitArg && !isNaN(limitArg) && limitArg > 0) {
      const items = await prisma.jobScore.findMany({
        take: limitArg,
        select: { id: true },
      });
      const ids = items.map((i) => i.id);
      const res = await prisma.jobScore.deleteMany({
        where: { id: { in: ids } },
      });
      count = res.count;
    } else {
      const res = await prisma.jobScore.deleteMany();
      count = res.count;
    }
    console.log(`Successfully deleted ${count} job score(s).`);
  } catch (err) {
    console.error('Failed to delete job scores:', err);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

main();
