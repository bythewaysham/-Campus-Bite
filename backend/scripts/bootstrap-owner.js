import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../src/db.js";

class BootstrapError extends Error {}

const inputSchema = z.object({
  BOOTSTRAP_OWNER_NAME: z.string().trim().min(1).max(80),
  BOOTSTRAP_OWNER_EMAIL: z.string().trim().email().max(254),
  BOOTSTRAP_OWNER_PASSWORD: z.string().min(8).max(72),
  BOOTSTRAP_OWNER_CAMPUS_SLUG: z.string().trim().min(1).max(100),
});

try {
  const input = inputSchema.parse(process.env);
  const result = await prisma.$transaction(async (transaction) => {
    await transaction.$queryRaw`SELECT TRUE AS locked FROM (SELECT pg_advisory_xact_lock(726105411)) AS owner_bootstrap_lock`;
    const ownerCount = await transaction.user.count({
      where: { role: "SUPER_ADMIN" },
    });
    if (ownerCount > 0) {
      throw new BootstrapError(
        "An owner account already exists; bootstrap is disabled.",
      );
    }

    const email = input.BOOTSTRAP_OWNER_EMAIL.toLowerCase();
    const existing = await transaction.user.findFirst({
      where: { email },
      select: { id: true },
    });
    if (existing) {
      throw new BootstrapError(
        "This email already belongs to an account; choose another email.",
      );
    }
    const campus = await transaction.campus.findUnique({
      where: { slug: input.BOOTSTRAP_OWNER_CAMPUS_SLUG },
      select: { id: true },
    });
    if (!campus) {
      throw new BootstrapError("The configured owner campus does not exist.");
    }

    const passwordHash = await bcrypt.hash(input.BOOTSTRAP_OWNER_PASSWORD, 12);
    return transaction.user.create({
      data: {
        name: input.BOOTSTRAP_OWNER_NAME,
        email,
        campusId: campus.id,
        passwordHash,
        role: "SUPER_ADMIN",
      },
      select: { id: true, email: true },
    });
  });
  console.info(`Owner account created for ${result.email}.`);
} catch (error) {
  console.error(
    error instanceof z.ZodError
      ? "Set valid BOOTSTRAP_OWNER_NAME, BOOTSTRAP_OWNER_EMAIL, BOOTSTRAP_OWNER_PASSWORD, and BOOTSTRAP_OWNER_CAMPUS_SLUG values in the private backend environment."
      : error instanceof BootstrapError
        ? error.message
        : "Owner bootstrap failed due to a backend/database error. Check server configuration.",
  );
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
