import { prisma } from "../db.js";
import { TunnelAuthorizer } from "../services/tunnel-authorizer.js";
import { RedisTunnelRegistry } from "../services/tunnel-registry.js";

async function main() {
  const registry = new RedisTunnelRegistry();
  try {
    const authorizer = new TunnelAuthorizer(registry);
    const closed = await authorizer.reapStale();
    await registry.trimInspectLogs(10);
    console.log(`Closed ${closed} stale tunnel record(s).`);
  } finally {
    await registry.close();
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
