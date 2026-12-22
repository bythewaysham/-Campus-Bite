import { Router } from "express";
import { randomBytes } from "node:crypto";
import multer from "multer";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAuth } from "../auth.js";
import { HttpError } from "../errors.js";
import { uploadImage } from "../services/images.js";

export const usersRouter = Router();
const profileSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    studentId: z.string().trim().min(1).max(80).nullable().optional(),
    collegeName: z.string().trim().min(1).max(160).nullable().optional(),
    department: z.string().trim().max(120).nullable().optional(),
    course: z.string().trim().max(120).nullable().optional(),
    year: z.number().int().min(1).max(12).nullable().optional(),
    phone: z.string().trim().max(24).nullable().optional(),
  })
  .refine(
    (value) => Object.keys(value).length > 0,
    "At least one field is required.",
  );

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter(_request, file, callback) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)) {
      return callback(
        new HttpError(
          400,
          "INVALID_IMAGE_TYPE",
          "Upload a JPEG, PNG, or WebP image.",
        ),
      );
    }
    return callback(null, true);
  },
});

usersRouter.use(requireAuth);

usersRouter.get("/me", async (request, response) => {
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
      createdAt: true,
    },
  });
  if (!user) throw new HttpError(404, "USER_NOT_FOUND", "Account not found.");
  return response.json({ success: true, user });
});

usersRouter.patch("/me", async (request, response) => {
  const input = profileSchema.parse(request.body);
  if (input.studentId) {
    const duplicate = await prisma.user.findFirst({
      where: {
        studentId: input.studentId,
        id: { not: request.userId },
        deletedAt: null,
      },
      select: { id: true },
    });
    if (duplicate)
      throw new HttpError(
        409,
        "STUDENT_ID_IN_USE",
        "That student ID is already in use.",
      );
  }
  const user = await prisma.user.update({
    where: { id: request.userId },
    data: input,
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
  return response.json({ success: true, user });
});

usersRouter.post(
  "/me/profile-picture",
  imageUpload.single("image"),
  async (request, response) => {
    if (!request.file)
      throw new HttpError(400, "IMAGE_REQUIRED", "Choose an image to upload.");
    const image = await uploadImage(request.file, "campusbite/profiles");
    const user = await prisma.user.update({
      where: { id: request.userId },
      data: { profileImageUrl: image.url },
      select: { id: true, profileImageUrl: true },
    });
    return response.json({ success: true, user });
  },
);

usersRouter.delete("/me", async (request, response) => {
  const disabledEmail = `deleted+${request.userId}@deleted.invalid`;
  await prisma.$transaction([
    prisma.user.update({
      where: { id: request.userId },
      data: {
        name: "Deleted account",
        email: disabledEmail,
        passwordHash: randomBytes(48).toString("hex"),
        isActive: false,
        deletedAt: new Date(),
        tokenVersion: { increment: 1 },
        phone: null,
        profileImageUrl: null,
      },
    }),
    prisma.refreshToken.updateMany({
      where: { userId: request.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
  ]);
  return response.status(204).end();
});
