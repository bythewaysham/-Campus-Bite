import { beforeEach, describe, expect, it, vi } from "vitest";
import jwt from "jsonwebtoken";
import request from "supertest";

process.env.DATABASE_URL ??=
  "postgresql://test:test@127.0.0.1:1/campusbite_test";
process.env.JWT_SECRET ??=
  "test-only-secret-that-is-at-least-thirty-two-characters";
process.env.NODE_ENV = "test";

const mocks = vi.hoisted(() => ({
  role: "SUPER_ADMIN",
  canteen: {
    findUnique: vi.fn(),
  },
  user: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
  },
  campus: {
    findUnique: vi.fn(),
  },
  canteenStaff: {
    create: vi.fn(),
  },
  adminLog: {
    create: vi.fn(),
  },
  transaction: {
    user: { create: vi.fn() },
    userCount: { count: vi.fn() },
    canteenStaff: { create: vi.fn() },
    adminLog: { create: vi.fn() },
    $queryRaw: vi.fn(),
  },
  $transaction: vi.fn(),
}));

vi.mock("../src/db.js", () => ({ prisma: mocks }));

const { app } = await import("../src/app.js");

const ownerId = "11111111-1111-4111-8111-111111111111";
const canteenId = "22222222-2222-4222-8222-222222222222";
const newUserId = "33333333-3333-4333-8333-333333333333";

function accessToken() {
  return jwt.sign({ role: mocks.role, ver: 1 }, process.env.JWT_SECRET, {
    subject: ownerId,
    issuer: "campusbite-api",
    audience: "campusbite-app",
  });
}

describe("admin seller account provisioning", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.role = "SUPER_ADMIN";
    mocks.user.findUnique.mockResolvedValue({
      id: ownerId,
      role: "SUPER_ADMIN",
      isActive: true,
      tokenVersion: 1,
    });
    mocks.canteen.findUnique.mockResolvedValue({
      id: canteenId,
      name: "North Canteen",
      campusId: "44444444-4444-4444-8444-444444444444",
      isActive: true,
    });
    mocks.user.findFirst.mockResolvedValue(null);
    mocks.transaction.user.create.mockResolvedValue({
      id: newUserId,
      name: "Seller",
      email: "seller@example.test",
      role: "CANTEEN_STAFF",
      isActive: true,
    });
    mocks.$transaction.mockImplementation((callback) =>
      callback(mocks.transaction),
    );
  });

  it("creates a staff-only account and assigns it to the selected canteen", async () => {
    const response = await request(app)
      .post("/api/v1/admin/staff")
      .set("Authorization", `Bearer ${accessToken()}`)
      .send({
        name: "Seller",
        email: " Seller@Example.Test ",
        password: "seller-password",
        canteenId,
        role: "SUPER_ADMIN",
      });

    expect(response.status).toBe(201);
    expect(response.body.user).toMatchObject({
      id: newUserId,
      email: "seller@example.test",
      role: "CANTEEN_STAFF",
    });
    expect(response.body).not.toHaveProperty("password");
    expect(mocks.transaction.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: "seller@example.test",
          role: "CANTEEN_STAFF",
          campusId: "44444444-4444-4444-8444-444444444444",
        }),
      }),
    );
    expect(mocks.transaction.canteenStaff.create).toHaveBeenCalledWith({
      data: { userId: newUserId, canteenId },
    });
  });

  it("denies non-owner admins from creating seller accounts", async () => {
    mocks.role = "ADMIN";
    mocks.user.findUnique.mockResolvedValue({
      id: ownerId,
      role: "ADMIN",
      isActive: true,
      tokenVersion: 1,
    });

    const response = await request(app)
      .post("/api/v1/admin/staff")
      .set("Authorization", `Bearer ${accessToken()}`)
      .send({
        name: "Seller",
        email: "seller@example.test",
        password: "seller-password",
        canteenId,
      });

    expect(response.status).toBe(403);
    expect(mocks.transaction.user.create).not.toHaveBeenCalled();
  });

  it("does not create an account when the email is already in use", async () => {
    mocks.user.findFirst.mockResolvedValue({ id: newUserId });

    const response = await request(app)
      .post("/api/v1/admin/staff")
      .set("Authorization", `Bearer ${accessToken()}`)
      .send({
        name: "Seller",
        email: "seller@example.test",
        password: "seller-password",
        canteenId,
      });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("EMAIL_IN_USE");
    expect(mocks.$transaction).not.toHaveBeenCalled();
  });
});
