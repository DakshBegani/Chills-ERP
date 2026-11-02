/**
 * Deletes expired and long-revoked session rows.
 *
 * Sessions are only ever *checked* by token hash, so stale rows cost nothing in
 * correctness — this is housekeeping to keep the table small. Run it on a
 * schedule (an ECS scheduled task or a nightly cron):
 *
 *   npm run auth:purge-sessions
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;

async function main() {
  const now = new Date();
  const revokedCutoff = new Date(now.getTime() - SESSION_TTL_MS);

  const { count } = await prisma.staffSession.deleteMany({
    where: {
      OR: [{ expiresAt: { lt: now } }, { revokedAt: { lt: revokedCutoff } }]
    }
  });

  const remaining = await prisma.staffSession.count();
  console.log(`Removed ${count} stale session${count === 1 ? "" : "s"}. ${remaining} active remain.`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
