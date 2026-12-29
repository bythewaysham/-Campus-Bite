import { describe, expect, it, vi } from "vitest";

process.env.DATABASE_URL ??=
  "postgresql://test:test@127.0.0.1:1/campusbite_test";
process.env.JWT_SECRET ??=
  "test-only-secret-that-is-at-least-thirty-two-characters";
process.env.NODE_ENV = "test";

vi.mock("../src/db.js", () => ({ prisma: {} }));

const { resetOwnerPassword } =
  await import("../scripts/reset-owner-password.js");

describe("owner password reset utility", () => {
  it("only updates an active SUPER_ADMIN and revokes existing sessions", async () => {
    const transaction = {
      user: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      refreshToken: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      passwordResetToken: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const db = {
      user: {
        findFirst: vi.fn().mockResolvedValue({
          id: "owner-1",
          isActive: true,
        }),
      },
      $transaction: vi.fn((callback) => callback(transaction)),
    };

    await resetOwnerPassword({
      db,
      email: " OWNER@example.test ",
      password: "new-secure-password",
    });

    expect(db.user.findFirst).toHaveBeenCalledWith({
      where: {
        email: "owner@example.test",
        role: "SUPER_ADMIN",
        deletedAt: null,
      },
      select: { id: true, isActive: true },
    });
    expect(transaction.user.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: "owner-1",
          role: "SUPER_ADMIN",
          isActive: true,
          deletedAt: null,
        },
        data: expect.objectContaining({
          passwordHash: expect.any(String),
          tokenVersion: { increment: 1 },
        }),
      }),
    );
    expect(transaction.refreshToken.updateMany).toHaveBeenCalled();
    expect(transaction.passwordResetToken.updateMany).toHaveBeenCalled();
  });

  it("refuses to modify an account that is not an active owner", async () => {
    const db = {
      user: { findFirst: vi.fn().mockResolvedValue(null) },
      $transaction: vi.fn(),
    };

    await expect(
      resetOwnerPassword({
        db,
        email: "owner@example.test",
        password: "new-secure-password",
      }),
    ).rejects.toThrow("No owner account matches that email.");
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("does not reactivate an inactive owner during password reset", async () => {
    const db = {
      user: {
        findFirst: vi.fn().mockResolvedValue({
          id: "owner-1",
          isActive: false,
        }),
      },
      $transaction: vi.fn(),
    };

    await expect(
      resetOwnerPassword({
        db,
        email: "owner@example.test",
        password: "new-secure-password",
      }),
    ).rejects.toThrow("The owner account is inactive.");
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
