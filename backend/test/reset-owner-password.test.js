import { describe, expect, it, vi } from "vitest";
import { resetOwnerPassword } from "../src/owner_password_reset.js";

function createTransaction(user) {
  return {
    $queryRaw: vi.fn(),
    systemSetting: {
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn(),
    },
    user: {
      findFirst: vi.fn().mockResolvedValue(user),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    refreshToken: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    passwordResetToken: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  };
}

describe("owner password reset utility", () => {
  it("only updates an active SUPER_ADMIN and revokes existing sessions", async () => {
    const transaction = createTransaction({
      id: "owner-1",
      isActive: true,
    });
    const db = {
      $transaction: vi.fn((callback) => callback(transaction)),
    };

    await resetOwnerPassword({
      db,
      email: " OWNER@example.test ",
      password: "new-secure-password",
      requestId: "reset-request-1234",
    });

    expect(transaction.user.findFirst).toHaveBeenCalledWith({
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
    expect(transaction.systemSetting.create).toHaveBeenCalledWith({
      data: {
        key: "owner-password-reset:reset-request-1234",
        value: expect.objectContaining({ completedAt: expect.any(String) }),
      },
    });
  });

  it("refuses to modify an account that is not an active owner", async () => {
    const transaction = createTransaction(null);
    const db = {
      $transaction: vi.fn((callback) => callback(transaction)),
    };

    await expect(
      resetOwnerPassword({
        db,
        email: "owner@example.test",
        password: "new-secure-password",
      }),
    ).rejects.toThrow("No owner account matches that email.");
    expect(transaction.user.updateMany).not.toHaveBeenCalled();
  });

  it("does not reactivate an inactive owner during password reset", async () => {
    const transaction = createTransaction({
      id: "owner-1",
      isActive: false,
    });
    const db = {
      $transaction: vi.fn((callback) => callback(transaction)),
    };

    await expect(
      resetOwnerPassword({
        db,
        email: "owner@example.test",
        password: "new-secure-password",
      }),
    ).rejects.toThrow("The owner account is inactive.");
    expect(transaction.user.updateMany).not.toHaveBeenCalled();
  });
});
