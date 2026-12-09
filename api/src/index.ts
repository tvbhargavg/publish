import { createApp } from "./app.js";
import { prisma } from "./db.js";
import { config } from "./env.js";
import { syncUpstreamsToRegistry } from "./routes/admin-upstreams.js";

const { app, registry } = createApp();

void syncUpstreamsToRegistry(registry).catch((err) => {
  console.error("Failed to sync upstream routes to Redis:", err);
});

const server = app.listen(config.port, "0.0.0.0", () => {
  console.log(`publish-api listening on http://0.0.0.0:${config.port}`);
});

async function shutdown() {
  server.close(async () => {
    await registry.close?.();
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
