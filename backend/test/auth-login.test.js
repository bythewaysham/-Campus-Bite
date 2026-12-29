import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";

process.env.DATABASE_URL ??=
  "postgresql://test:test@127.0.0.1:1/campusbite_test";
process.env.JWT_SECRET ??=
  "test-only-secret-that-is-at-least-thirty-two-characters";
process.env.NODE_ENV = "test";

const mocks = vi.hoisted(() => ({
  userFindFirst: vi.fn(),
  refreshTokenCreate: vi.fn(),
}));

vi.mock("../src/db.js", () => ({
  prisma: {
    user: { findFirst: mocks.userFindFirst },
    refreshToken: { create: mocks.refreshTokenCreate },
  },
}));

const { app } = await import("../src/app.js");

describe("authentication login", () => {
  let user;

  beforeEach(async () => {
    vi.clearAllMocks();
    user = {
      id: "owner-1",
      name: "Owner",
      email: "owner@example.test",
      role: "SUPER_ADMIN",
      isActive: true,
      tokenVersion: 0,
      passwordHash: await bcrypt.hash("new-owner-password", 4),
    };
    mocks.userFindFirst.mockResolvedValue(user);
    mocks.refreshTokenCreate.mockResolvedValue({});
  });

  it("normalizes the email and signs in an active owner", async () => {
    const response = await request(app).post("/api/v1/auth/login").send({
      email: " Owner@Example.Test ",
      password: "new-owner-password",
    });

    expect(response.status).toBe(200);
    expect(response.body.user.role).toBe("SUPER_ADMIN");
    expect(response.body.token).toEqual(expect.any(String));
    expect(response.body.refreshToken).toEqual(expect.any(String));
    expect(mocks.userFindFirst).toHaveBeenCalledWith({
      where: { email: "owner@example.test", deletedAt: null },
    });
    expect(mocks.refreshTokenCreate).toHaveBeenCalledTimes(1);
  });

  it("returns the same credential error for unknown or incorrect credentials", async () => {
    mocks.userFindFirst.mockResolvedValueOnce(null);
    const missingAccount = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "missing@example.test", password: "wrong-password" });

    expect(missingAccount.status).toBe(401);
    expect(missingAccount.body.error.code).toBe("INVALID_CREDENTIALS");
    expect(mocks.refreshTokenCreate).not.toHaveBeenCalled();

    const wrongPassword = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "owner@example.test", password: "wrong-password" });

    expect(wrongPassword.status).toBe(401);
    expect(wrongPassword.body.error.code).toBe("INVALID_CREDENTIALS");
    expect(mocks.refreshTokenCreate).not.toHaveBeenCalled();
  });

  it("does not issue tokens to an inactive owner", async () => {
    user.isActive = false;

    const response = await request(app).post("/api/v1/auth/login").send({
      email: "owner@example.test",
      password: "new-owner-password",
    });

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("INVALID_CREDENTIALS");
    expect(mocks.refreshTokenCreate).not.toHaveBeenCalled();
  });
});
