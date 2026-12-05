import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "../db.js";
import { config } from "../env.js";

export async function seedAdmin(): Promise<{
  status: "created" | "exists" | "skipped_non_admin" | "skipped_default_email";
  email: string;
  generatedPassword?: string;
}> {
  const email = config.tunnel.adminEmail;
  if (config.isProduction && email === "admin@example.com") {
    console.error("Set ADMIN_EMAIL to a real address before seeding in production.");
    return { status: "skipped_default_email", email };
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    if (!existing.isAdmin) {
      console.error(
        `${email} exists and is not an admin; refusing to promote it. Use another ADMIN_EMAIL.`,
      );
      return { status: "skipped_non_admin", email };
    }
    console.log(`Admin already present: ${email}`);
    return { status: "exists", email };
  }

  const rawPassword =
    config.tunnel.adminPassword || crypto.randomBytes(15).toString("base64url").slice(0, 20);
  const passwordHash = await bcrypt.hash(rawPassword, 12);

  await prisma.user.create({
    data: {
      name: "Admin",
      email,
      password: passwordHash,
      maxTunnels: config.tunnel.premiumDefaultMaxTunnels,
      isAdmin: true,
      tunnelAccess: true,
      emailVerifiedAt: new Date(),
    },
  });

  if (!config.tunnel.adminPassword) {
    console.warn(`Generated admin password for ${email}: ${rawPassword}`);
    console.log(`Admin created: ${email}`);
    return { status: "created", email, generatedPassword: rawPassword };
  }

  console.log(`Admin created: ${email}`);
  return { status: "created", email };
}

const isDirectRun =
  process.argv[1] && (process.argv[1].endsWith("seed.ts") || process.argv[1].endsWith("seed.js"));

if (isDirectRun) {
  seedAdmin()
    .then(() => prisma.$disconnect())
    .catch(async (err) => {
      console.error(err);
      await prisma.$disconnect();
      process.exit(1);
    });
}
