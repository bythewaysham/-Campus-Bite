import { describe, expect, it, vi } from "vitest";
import request from "supertest";
import { setupOwnerAccountFromEnvironment } from "../src/owner_password_reset.js";

process.env.DATABASE_URL ??=
  "postgresql://test:test@127.0.0.1:1/campusbite_test";
process.env.JWT_SECRET ??=
  "test-only-secret-that-is-at-least-thirty-two-characters";
process.env.NODE_ENV = "test";

vi.mock("../src/db.js", () => ({ prisma: {} }));

const { app } = await import("../src/app.js");

function createTransaction({ user = null, ownerCount = 0 } = {}) {
  return {
    $queryRaw: vi.fn(),
    systemSetting: {
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn(),
    },
    user: {
      findFirst: vi.fn().mockResolvedValue(user),
      count: vi.fn().mockResolvedValue(ownerCount),
      create: vi.fn().mockResolvedValue({ id: "owner-1" }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    campus: {
      upsert: vi.fn().mockResolvedValue({ id: "campus-1" }),
    },
    refreshToken: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    passwordResetToken: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  };
}

const setupEnv = {
  OWNER_ACCOUNT_SETUP_NAME: "Owner",
  OWNER_ACCOUNT_SETUP_EMAIL: "owner@example.test",
  OWNER_ACCOUNT_SETUP_PASSWORD: "new-owner-password",
  OWNER_ACCOUNT_SETUP_ID: "owner-setup-20261229",
};

describe("private owner account setup", () => {
  it("does not expose a public first-owner endpoint", async () => {
    const response = await request(app)
      .post("/api/v1/auth/bootstrap-owner")
      .send({});

    expect(response.status).toBe(404);
  });

  it("creates the first SUPER_ADMIN owner from private server settings", async () => {
    const transaction = createTransaction();
    const db = {
      $transaction: vi.fn((callback) => callback(transaction)),
    };

    const result = await setupOwnerAccountFromEnvironment({
      db,
      env: setupEnv,
    });

    expect(result).toBe("created");
    expect(transaction.campus.upsert).toHaveBeenCalledWith({
      where: { slug: "main-campus" },
      create: { slug: "main-campus", name: "Main Campus" },
      update: {},
      select: { id: true },
    });
    expect(transaction.user.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        name: "Owner",
        email: "owner@example.test",
        campusId: "campus-1",
        passwordHash: expect.any(String),
        role: "SUPER_ADMIN",
      }),
    });
    expect(transaction.systemSetting.create).toHaveBeenCalledWith({
      data: {
        key: "owner-account-setup:owner-setup-20261229",
        value: expect.objectContaining({
          result: "created",
          completedAt: expect.any(String),
        }),
      },
    });
  });

  it("resets the matching active owner and revokes existing sessions", async () => {
    const transaction = createTransaction({
      user: {
        id: "owner-1",
        role: "SUPER_ADMIN",
        isActive: true,
        deletedAt: null,
      },
      ownerCount: 1,
    });
    const db = {
      $transaction: vi.fn((callback) => callback(transaction)),
    };

    const result = await setupOwnerAccountFromEnvironment({
      db,
      env: setupEnv,
    });

    expect(result).toBe("reset");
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
    expect(transaction.user.create).not.toHaveBeenCalled();
  });

  it("refuses to create a second owner", async () => {
    const transaction = createTransaction({ ownerCount: 1 });
    const db = {
      $transaction: vi.fn((callback) => callback(transaction)),
    };

    await expect(
      setupOwnerAccountFromEnvironment({ db, env: setupEnv }),
    ).rejects.toThrow("A different owner already exists");
    expect(transaction.user.create).not.toHaveBeenCalled();
  });

  it("refuses to operate when multiple owners already exist", async () => {
    const transaction = createTransaction({
      user: {
        id: "owner-1",
        role: "SUPER_ADMIN",
        isActive: true,
        deletedAt: null,
      },
      ownerCount: 2,
    });
    const db = {
      $transaction: vi.fn((callback) => callback(transaction)),
    };

    await expect(
      setupOwnerAccountFromEnvironment({ db, env: setupEnv }),
    ).rejects.toThrow("Multiple owner accounts exist");
    expect(transaction.user.updateMany).not.toHaveBeenCalled();
    expect(transaction.user.create).not.toHaveBeenCalled();
  });

  it("skips a setup request already recorded by request ID", async () => {
    const transaction = createTransaction();
    transaction.systemSetting.findUnique.mockResolvedValue({
      key: "owner-account-setup:owner-setup-20261229",
    });
    const db = {
      $transaction: vi.fn((callback) => callback(transaction)),
    };

    await expect(
      setupOwnerAccountFromEnvironment({ db, env: setupEnv }),
    ).resolves.toBe("already_applied");
    expect(transaction.user.findFirst).not.toHaveBeenCalled();
  });

  it("rejects incomplete setup configuration", async () => {
    await expect(
      setupOwnerAccountFromEnvironment({
        db: { $transaction: vi.fn() },
        env: {
          OWNER_ACCOUNT_SETUP_EMAIL: "owner@example.test",
        },
      }),
    ).rejects.toThrow("Set all four OWNER_ACCOUNT_SETUP_* variables");
  });

  it("does nothing when owner setup variables are absent", async () => {
    const db = { $transaction: vi.fn() };

    await expect(
      setupOwnerAccountFromEnvironment({ db, env: {} }),
    ).resolves.toBe("not_configured");
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
