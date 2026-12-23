import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";

process.env.DATABASE_URL ??=
  "postgresql://test:test@127.0.0.1:1/campusbite_test";
process.env.JWT_SECRET ??=
  "test-only-secret-that-is-at-least-thirty-two-characters";
process.env.OWNER_BOOTSTRAP_KEY ??=
  "test-only-owner-bootstrap-key-at-least-32-characters";
process.env.NODE_ENV = "test";

const mocks = vi.hoisted(() => ({
  transaction: {
    $queryRaw: vi.fn(),
    user: { count: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
    campus: { findUnique: vi.fn() },
    refreshToken: { create: vi.fn() },
  },
  $transaction: vi.fn(),
}));

vi.mock("../src/db.js", () => ({
  prisma: {
    $transaction: mocks.$transaction,
  },
}));

const { app } = await import("../src/app.js");

describe("first owner setup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.$transaction.mockImplementation((callback) =>
      callback(mocks.transaction),
    );
    mocks.transaction.user.count.mockResolvedValue(0);
    mocks.transaction.user.findFirst.mockResolvedValue(null);
    mocks.transaction.campus.findUnique.mockResolvedValue({
      id: "11111111-1111-4111-8111-111111111111",
    });
    mocks.transaction.user.create.mockResolvedValue({
      id: "22222222-2222-4222-8222-222222222222",
      name: "Owner",
      email: "owner@example.test",
      campusId: "11111111-1111-4111-8111-111111111111",
      role: "SUPER_ADMIN",
      isActive: true,
      tokenVersion: 0,
    });
  });

  it("creates the first owner and never accepts a role from the client", async () => {
    const response = await request(app)
      .post("/api/v1/auth/bootstrap-owner")
      .set("x-owner-bootstrap-key", process.env.OWNER_BOOTSTRAP_KEY)
      .send({
        name: "Owner",
        email: "owner@example.test",
        password: "owner-password",
        campusSlug: "main-campus",
        role: "STUDENT",
      });

    expect(response.status).toBe(201);
    expect(response.body.user.role).toBe("SUPER_ADMIN");
    expect(mocks.transaction.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: "owner@example.test",
          role: "SUPER_ADMIN",
        }),
      }),
    );
  });

  it("rejects first-owner setup without the private server key", async () => {
    const response = await request(app)
      .post("/api/v1/auth/bootstrap-owner")
      .send({
        name: "Owner",
        email: "owner@example.test",
        password: "owner-password",
        campusSlug: "main-campus",
      });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("INVALID_OWNER_BOOTSTRAP_KEY");
    expect(mocks.transaction.user.create).not.toHaveBeenCalled();
  });

  it("blocks setup after an owner account already exists", async () => {
    mocks.transaction.user.count.mockResolvedValue(1);

    const response = await request(app)
      .post("/api/v1/auth/bootstrap-owner")
      .set("x-owner-bootstrap-key", process.env.OWNER_BOOTSTRAP_KEY)
      .send({
        name: "Other Owner",
        email: "other@example.test",
        password: "owner-password",
        campusSlug: "main-campus",
      });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("OWNER_ALREADY_EXISTS");
    expect(mocks.transaction.user.create).not.toHaveBeenCalled();
  });
});
