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

export class ResetOwnerError extends Error {}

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

    const updated = await transaction.user.updateMany({
      where: {
        id: user.id,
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
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await transaction.passwordResetToken.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: new Date() },
    });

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

export async function resetOwnerPasswordFromEnvironment({ db, env }) {
  const email = env.OWNER_PASSWORD_RESET_EMAIL;
  const password = env.OWNER_PASSWORD_RESET_PASSWORD;
  const requestId = env.OWNER_PASSWORD_RESET_ID;
  const values = [email, password, requestId];
  if (values.every((value) => !value)) return "not_configured";
  if (values.some((value) => !value)) {
    throw new ResetOwnerError(
      "Set all three OWNER_PASSWORD_RESET_* variables to run the one-time reset.",
    );
  }
  return resetOwnerPassword({ db, email, password, requestId });
}
