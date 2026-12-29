import bcrypt from "bcryptjs";
import { z } from "zod";

const emailSchema = z
  .string()
  .trim()
  .email()
  .max(254)
  .transform((value) => value.toLowerCase());
const passwordSchema = z.string().min(8).max(72);
const requestIdSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9._-]{8,64}$/);
const ownerSetupSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: emailSchema,
  password: passwordSchema,
  requestId: requestIdSchema,
});

export class ResetOwnerError extends Error {}

async function updateOwnerPassword(transaction, userId, passwordHash) {
  const updated = await transaction.user.updateMany({
    where: {
      id: userId,
      role: "SUPER_ADMIN",
      isActive: true,
      deletedAt: null,
    },
    data: {
      passwordHash,
      tokenVersion: { increment: 1 },
    },
  });
  if (updated.count !== 1) {
    throw new ResetOwnerError(
      "The owner account changed during reset. Run the reset again.",
    );
  }
  await transaction.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  await transaction.passwordResetToken.updateMany({
    where: { userId, usedAt: null },
    data: { usedAt: new Date() },
  });
}

export async function resetOwnerPassword({ db, email, password, requestId }) {
  const parsedEmail = emailSchema.safeParse(email);
  const parsedPassword = passwordSchema.safeParse(password);
  const parsedRequestId =
    requestId === undefined ? undefined : requestIdSchema.safeParse(requestId);
  if (
    !parsedEmail.success ||
    !parsedPassword.success ||
    parsedRequestId?.success === false
  ) {
    throw new ResetOwnerError("Owner reset settings are invalid.");
  }

  const settingKey = parsedRequestId
    ? `owner-password-reset:${parsedRequestId.data}`
    : undefined;
  const passwordHash = await bcrypt.hash(parsedPassword.data, 12);

  return db.$transaction(async (transaction) => {
    if (settingKey) {
      await transaction.$queryRaw`SELECT pg_advisory_xact_lock(726105412)`;
      const completed = await transaction.systemSetting.findUnique({
        where: { key: settingKey },
        select: { key: true },
      });
      if (completed) return "already_applied";
    }

    const user = await transaction.user.findFirst({
      where: {
        email: parsedEmail.data,
        role: "SUPER_ADMIN",
        deletedAt: null,
      },
      select: { id: true, isActive: true },
    });
    if (!user) {
      throw new ResetOwnerError("No owner account matches that email.");
    }
    if (!user.isActive) {
      throw new ResetOwnerError("The owner account is inactive.");
    }

    await updateOwnerPassword(transaction, user.id, passwordHash);

    if (settingKey) {
      await transaction.systemSetting.create({
        data: {
          key: settingKey,
          value: { completedAt: new Date().toISOString() },
        },
      });
    }
    return "reset";
  });
}

export async function setupOwnerAccountFromEnvironment({ db, env }) {
  const name = env.OWNER_ACCOUNT_SETUP_NAME;
  const email = env.OWNER_ACCOUNT_SETUP_EMAIL;
  const password = env.OWNER_ACCOUNT_SETUP_PASSWORD;
  const requestId = env.OWNER_ACCOUNT_SETUP_ID;
  const values = [name, email, password, requestId];
  if (values.every((value) => !value)) return "not_configured";
  if (values.some((value) => !value)) {
    throw new ResetOwnerError(
      "Set all four OWNER_ACCOUNT_SETUP_* variables to run one-time owner setup.",
    );
  }

  const parsed = ownerSetupSchema.safeParse({
    name,
    email,
    password,
    requestId,
  });
  if (!parsed.success) {
    throw new ResetOwnerError(
      "Owner setup values are invalid. Check the email, password length, and request ID.",
    );
  }

  const { data } = parsed;
  const passwordHash = await bcrypt.hash(data.password, 12);
  const settingKey = `owner-account-setup:${data.requestId}`;
  return db.$transaction(async (transaction) => {
    await transaction.$queryRaw`SELECT TRUE AS locked FROM (SELECT pg_advisory_xact_lock(726105411)) AS owner_setup_lock`;
    const completed = await transaction.systemSetting.findUnique({
      where: { key: settingKey },
      select: { key: true },
    });
    if (completed) return "already_applied";

    const existingUser = await transaction.user.findFirst({
      where: { email: data.email },
      select: {
        id: true,
        role: true,
        isActive: true,
        deletedAt: true,
      },
    });
    const ownerCount = await transaction.user.count({
      where: { role: "SUPER_ADMIN", deletedAt: null },
    });
    if (ownerCount > 1) {
      throw new ResetOwnerError(
        "Multiple owner accounts exist. Refusing to run owner setup.",
      );
    }

    let result;
    if (
      existingUser?.role === "SUPER_ADMIN" &&
      existingUser.deletedAt === null
    ) {
      if (!existingUser.isActive) {
        throw new ResetOwnerError("The owner account is inactive.");
      }
      await updateOwnerPassword(transaction, existingUser.id, passwordHash);
      result = "reset";
    } else {
      if (ownerCount > 0) {
        throw new ResetOwnerError(
          "A different owner already exists. Refusing to create another owner.",
        );
      }
      if (existingUser) {
        throw new ResetOwnerError(
          "This email already belongs to another account.",
        );
      }

      const campus = await transaction.campus.upsert({
        where: { slug: "main-campus" },
        create: { slug: "main-campus", name: "Main Campus" },
        update: {},
        select: { id: true },
      });
      await transaction.user.create({
        data: {
          name: data.name,
          email: data.email,
          campusId: campus.id,
          passwordHash,
          role: "SUPER_ADMIN",
        },
      });
      result = "created";
    }

    await transaction.systemSetting.create({
      data: {
        key: settingKey,
        value: { result, completedAt: new Date().toISOString() },
      },
    });
    return result;
  });
}
