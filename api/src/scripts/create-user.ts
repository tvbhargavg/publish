import bcrypt from "bcryptjs";
import { prisma } from "../db.js";
import { config } from "../env.js";
import { isValidEmail, normalizeEmail } from "../utils/validate.js";

function parseArgs(argv: string[]) {
  let email = "";
  let password = "";
  let name = "User";
  let admin = false;
  let maxTunnels = config.tunnel.premiumDefaultMaxTunnels;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--admin") {
      admin = true;
    } else if (a === "--name" && argv[i + 1]) {
      name = argv[++i];
    } else if (a === "--max-tunnels" && argv[i + 1]) {
      maxTunnels = Number.parseInt(argv[++i], 10) || maxTunnels;
    } else if (!email) {
      email = a;
    } else if (!password) {
      password = a;
    }
  }
  return { email: normalizeEmail(email), password, name, admin, maxTunnels };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!isValidEmail(args.email) || args.password.length < 10) {
    console.error(
      "Usage: pnpm user:create <email> <password(min 10)> [--name Name] [--admin] [--max-tunnels N]",
    );
    process.exit(1);
  }
  const exists = await prisma.user.findUnique({ where: { email: args.email } });
  if (exists) {
    console.error(`User already exists: ${args.email}`);
    process.exit(1);
  }
  const passwordHash = await bcrypt.hash(args.password, 12);
  const user = await prisma.user.create({
    data: {
      name: args.name,
      email: args.email,
      password: passwordHash,
      isAdmin: args.admin,
      tunnelAccess: true,
      maxTunnels: args.maxTunnels,
      emailVerifiedAt: new Date(),
    },
  });
  console.log(`Created user id=${user.id} email=${user.email} admin=${user.isAdmin}`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (err) => {
    console.error(err);
    await prisma.$disconnect();
    process.exit(1);
  });
