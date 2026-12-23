import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../db.js";
import { createTokenPair, hashToken, requireAuth } from "../auth.js";
import { HttpError } from "../errors.js";
import { sendPasswordResetEmail } from "../services/mail.js";
import { logger } from "../logger.js";
import { config } from "../config.js";

export const authRouter = Router();

const passwordSchema = z.string().min(8).max(72);
const emailSchema = z
  .string()
  .trim()
  .email()
  .max(254)
  .transform((email) => email.toLowerCase());
const registrationSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: emailSchema,
  password: passwordSchema,
  campusSlug: z.string().trim().min(1).max(100).default("main-campus"),
  studentId: z.string().trim().min(1).max(80).optional(),
  collegeName: z.string().trim().min(1).max(160).optional(),
  department: z.string().trim().max(120).optional(),
  course: z.string().trim().max(120).optional(),
  year: z.number().int().min(1).max(12).optional(),
  phone: z.string().trim().max(24).optional(),
});
const credentialsSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
});
const resetRequestSchema = z.object({ email: emailSchema });
const resetSchema = z.object({
  token: z.string().min(32).max(200),
  password: passwordSchema,
});
const changePasswordSchema = z.object({
  currentPassword: passwordSchema,
  newPassword: passwordSchema,
});
const ownerSetupSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: emailSchema,
  password: passwordSchema,
  campusSlug: z.string().trim().min(1).max(100).default("main-campus"),
});

const publicUser = (user) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  campusId: user.campusId,
  role: user.role,
  studentId: user.studentId,
  collegeName: user.collegeName,
  department: user.department,
  course: user.course,
  year: user.year,
  phone: user.phone,
  profileImageUrl: user.profileImageUrl,
});

const tokenDigest = (token) => createHash("sha256").update(token).digest("hex");
const genericResetMessage =
  "If an account exists for this email, password reset instructions will be sent.";

authRouter.post("/register", async (request, response) => {
  const input = registrationSchema.parse(request.body);
  const passwordHash = await bcrypt.hash(input.password, 12);
  try {
    const result = await prisma.$transaction(async (transaction) => {
      const campus = await transaction.campus.findUnique({
        where: { slug: input.campusSlug },
        select: { id: true },
      });
      if (!campus) {
        throw new HttpError(
          400,
          "CAMPUS_NOT_FOUND",
          "Choose an available campus.",
        );
      }
      const user = await transaction.user.create({
        data: {
          name: input.name,
          email: input.email,
          campusId: campus.id,
          passwordHash,
          studentId: input.studentId,
          collegeName: input.collegeName,
          department: input.department,
          course: input.course,
          year: input.year,
          phone: input.phone,
          role: "STUDENT",
        },
      });
      const tokens = await createTokenPair(user, transaction);
      return { user, tokens };
    });
    return response.status(201).json({
      success: true,
      message: "Student account created.",
      user: publicUser(result.user),
      token: result.tokens.accessToken,
      refreshToken: result.tokens.refreshToken,
      expiresAt: result.tokens.expiresAt,
    });
  } catch (error) {
    if (error?.code === "P2002" || error?.code === "23505") {
      throw new HttpError(
        409,
        "EMAIL_OR_STUDENT_ID_IN_USE",
        "An account with these details already exists.",
      );
    }
    throw error;
  }
});

authRouter.post("/bootstrap-owner", async (request, response) => {
  if (!config.OWNER_BOOTSTRAP_KEY) {
    throw new HttpError(
      503,
      "OWNER_BOOTSTRAP_DISABLED",
      "First-owner setup is disabled. Configure the private server setup key.",
    );
  }
  const providedKey = Buffer.from(request.get("x-owner-bootstrap-key") ?? "");
  const configuredKey = Buffer.from(config.OWNER_BOOTSTRAP_KEY);
  if (
    providedKey.length !== configuredKey.length ||
    !timingSafeEqual(providedKey, configuredKey)
  ) {
    throw new HttpError(
      403,
      "INVALID_OWNER_BOOTSTRAP_KEY",
      "The private owner setup key is invalid.",
    );
  }
  const input = ownerSetupSchema.parse(request.body);
  const passwordHash = await bcrypt.hash(input.password, 12);
  try {
    const result = await prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT TRUE AS locked FROM (SELECT pg_advisory_xact_lock(726105411)) AS owner_bootstrap_lock`;
      const ownerCount = await transaction.user.count({
        where: { role: "SUPER_ADMIN", deletedAt: null },
      });
      if (ownerCount > 0) {
        throw new HttpError(
          409,
          "OWNER_ALREADY_EXISTS",
          "An owner account already exists. Use the Owner/Admin sign-in page.",
        );
      }
      const existingUser = await transaction.user.findFirst({
        where: { email: input.email },
        select: { id: true },
      });
      if (existingUser) {
        throw new HttpError(
          409,
          "EMAIL_IN_USE",
          "An account with this email already exists.",
        );
      }
      const campus = await transaction.campus.findUnique({
        where: { slug: input.campusSlug },
        select: { id: true },
      });
      if (!campus) {
        throw new HttpError(
          400,
          "CAMPUS_NOT_FOUND",
          "The CampusBite campus is not initialized.",
        );
      }
      const user = await transaction.user.create({
        data: {
          name: input.name,
          email: input.email,
          campusId: campus.id,
          passwordHash,
          role: "SUPER_ADMIN",
        },
      });
      const tokens = await createTokenPair(user, transaction);
      return { user, tokens };
    });
    return response.status(201).json({
      success: true,
      message: "Owner account created.",
      user: publicUser(result.user),
      token: result.tokens.accessToken,
      refreshToken: result.tokens.refreshToken,
      expiresAt: result.tokens.expiresAt,
    });
  } catch (error) {
    if (error?.code === "P2002" || error?.code === "23505") {
      throw new HttpError(
        409,
        "EMAIL_IN_USE",
        "An account with this email already exists.",
      );
    }
    throw error;
  }
});

authRouter.post("/login", async (request, response) => {
  const input = credentialsSchema.parse(request.body);
  const user = await prisma.user.findFirst({
    where: { email: input.email, deletedAt: null },
  });
  const passwordMatches =
    user && (await bcrypt.compare(input.password, user.passwordHash));
  if (!passwordMatches || !user.isActive) {
    throw new HttpError(
      401,
      "INVALID_CREDENTIALS",
      "Email or password is incorrect.",
    );
  }

  const tokens = await createTokenPair(user);
  return response.json({
    success: true,
    message: "Signed in.",
    user: publicUser(user),
    token: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresAt: tokens.expiresAt,
  });
});

authRouter.post("/refresh", async (request, response) => {
  const { refreshToken } = z
    .object({ refreshToken: z.string().min(32).max(200) })
    .parse(request.body);
  const digest = hashToken(refreshToken);
  const result = await prisma.$transaction(async (transaction) => {
    const savedToken = await transaction.refreshToken.findUnique({
      where: { tokenHash: digest },
      include: { user: true },
    });
    if (
      !savedToken ||
      savedToken.revokedAt ||
      savedToken.expiresAt <= new Date() ||
      !savedToken.user.isActive ||
      savedToken.user.deletedAt
    ) {
      throw new HttpError(
        401,
        "INVALID_REFRESH_TOKEN",
        "Your session has expired. Sign in again.",
      );
    }
    const revoked = await transaction.refreshToken.updateMany({
      where: {
        id: savedToken.id,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: { revokedAt: new Date() },
    });
    if (revoked.count !== 1) {
      throw new HttpError(
        401,
        "REFRESH_TOKEN_REUSED",
        "This session has already been refreshed.",
      );
    }
    const tokens = await createTokenPair(savedToken.user, transaction);
    return { user: savedToken.user, tokens };
  });
  return response.json({
    success: true,
    message: "Session refreshed.",
    user: publicUser(result.user),
    token: result.tokens.accessToken,
    refreshToken: result.tokens.refreshToken,
    expiresAt: result.tokens.expiresAt,
  });
});

authRouter.post("/logout", requireAuth, async (request, response) => {
  const parsed = z
    .object({ refreshToken: z.string().min(32).max(200).optional() })
    .safeParse(request.body ?? {});
  await prisma.$transaction([
    prisma.refreshToken.updateMany({
      where: { userId: request.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
    prisma.user.update({
      where: { id: request.userId },
      data: { tokenVersion: { increment: 1 } },
    }),
  ]);
  if (parsed.success && parsed.data.refreshToken) {
    await prisma.refreshToken.updateMany({
      where: {
        userId: request.userId,
        tokenHash: hashToken(parsed.data.refreshToken),
      },
      data: { revokedAt: new Date() },
    });
  }
  return response.json({ success: true, message: "Signed out." });
});

authRouter.post("/forgot-password", async (request, response) => {
  const { email } = resetRequestSchema.parse(request.body);
  const user = await prisma.user.findFirst({
    where: { email, isActive: true, deletedAt: null },
    select: { id: true, email: true },
  });
  if (user) {
    const rawToken = randomBytes(32).toString("base64url");
    await prisma.$transaction(async (transaction) => {
      await transaction.passwordResetToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      await transaction.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: tokenDigest(rawToken),
          expiresAt: new Date(Date.now() + 30 * 60 * 1000),
        },
      });
    });
    try {
      const sent = await sendPasswordResetEmail(user.email, rawToken);
      if (!sent) {
        await prisma.passwordResetToken.updateMany({
          where: {
            userId: user.id,
            tokenHash: tokenDigest(rawToken),
            usedAt: null,
          },
          data: { usedAt: new Date() },
        });
        logger.warn(
          { userId: user.id },
          "Password reset requested but SMTP is not configured",
        );
      }
    } catch (error) {
      await prisma.passwordResetToken.updateMany({
        where: {
          userId: user.id,
          tokenHash: tokenDigest(rawToken),
          usedAt: null,
        },
        data: { usedAt: new Date() },
      });
      logger.error(
        { err: error, userId: user.id },
        "Password reset email delivery failed",
      );
    }
  }
  return response.json({ success: true, message: genericResetMessage });
});

authRouter.post("/reset-password", async (request, response) => {
  const { token, password } = resetSchema.parse(request.body);
  const passwordHash = await bcrypt.hash(password, 12);
  const tokenHash = tokenDigest(token);
  await prisma.$transaction(async (transaction) => {
    const saved = await transaction.passwordResetToken.findUnique({
      where: { tokenHash },
    });
    if (!saved || saved.usedAt || saved.expiresAt <= new Date()) {
      throw new HttpError(
        400,
        "INVALID_RESET_TOKEN",
        "This password reset link is invalid or expired.",
      );
    }
    const updated = await transaction.passwordResetToken.updateMany({
      where: { id: saved.id, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    if (updated.count !== 1) {
      throw new HttpError(
        400,
        "INVALID_RESET_TOKEN",
        "This password reset link is invalid or expired.",
      );
    }
    await transaction.user.update({
      where: { id: saved.userId },
      data: { passwordHash, tokenVersion: { increment: 1 } },
    });
    await transaction.refreshToken.updateMany({
      where: { userId: saved.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  });
  return response.json({
    success: true,
    message: "Password updated. Please sign in again.",
  });
});

authRouter.post("/change-password", requireAuth, async (request, response) => {
  const { currentPassword, newPassword } = changePasswordSchema.parse(
    request.body,
  );
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: request.userId },
  });
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
    throw new HttpError(
      400,
      "CURRENT_PASSWORD_INCORRECT",
      "Current password is incorrect.",
    );
  }
  const passwordHash = await bcrypt.hash(newPassword, 12);
  await prisma.$transaction([
    prisma.user.update({
      where: { id: user.id },
      data: { passwordHash, tokenVersion: { increment: 1 } },
    }),
    prisma.refreshToken.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
  ]);
  return response.json({
    success: true,
    message: "Password changed. Please sign in again.",
  });
});

authRouter.get("/me", requireAuth, async (request, response) => {
  const user = await prisma.user.findUnique({
    where: { id: request.userId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      studentId: true,
      collegeName: true,
      department: true,
      course: true,
      year: true,
      campusId: true,
      phone: true,
      profileImageUrl: true,
    },
  });
  if (!user)
    throw new HttpError(
      401,
      "USER_NOT_FOUND",
      "This account is no longer available.",
    );
  return response.json({ success: true, user: publicUser(user) });
});
