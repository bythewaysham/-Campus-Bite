import { beforeEach, describe, expect, it, vi } from "vitest";
import jwt from "jsonwebtoken";
import request from "supertest";

process.env.DATABASE_URL ??=
  "postgresql://test:test@127.0.0.1:1/campusbite_test";
process.env.JWT_SECRET ??=
  "test-only-secret-that-is-at-least-thirty-two-characters";
process.env.NODE_ENV = "test";

const mocks = vi.hoisted(() => ({
  prisma: {
    user: { findUnique: vi.fn() },
    canteen: { findMany: vi.fn(), findUnique: vi.fn() },
    canteenStaff: { findMany: vi.fn(), findUnique: vi.fn() },
    campusOrder: {
      count: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
    },
    menuItem: {
      count: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

vi.mock("../src/db.js", () => ({ prisma: mocks.prisma }));

const { app } = await import("../src/app.js");

const staffId = "11111111-1111-4111-8111-111111111111";
const assignedCanteenId = "22222222-2222-4222-8222-222222222222";
const otherCanteenId = "33333333-3333-4333-8333-333333333333";
const orderId = "44444444-4444-4444-8444-444444444444";
const itemId = "55555555-5555-4555-8555-555555555555";

function accessToken(role = "CANTEEN_STAFF") {
  return jwt.sign({ role, ver: 1 }, process.env.JWT_SECRET, {
    subject: staffId,
    issuer: "campusbite-api",
    audience: "campusbite-app",
  });
}

describe("staff canteen scoping and actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.prisma.user.findUnique.mockResolvedValue({
      id: staffId,
      role: "CANTEEN_STAFF",
      isActive: true,
      tokenVersion: 1,
    });
    mocks.prisma.canteenStaff.findMany.mockResolvedValue([
      { canteenId: assignedCanteenId },
    ]);
    mocks.prisma.canteenStaff.findUnique.mockResolvedValue({
      userId: staffId,
    });
    mocks.prisma.canteen.findUnique.mockResolvedValue({
      id: assignedCanteenId,
    });
    mocks.prisma.campusOrder.count.mockResolvedValue(0);
    mocks.prisma.campusOrder.findMany.mockResolvedValue([]);
    mocks.prisma.$transaction.mockImplementation((operations) =>
      Promise.all(operations),
    );
  });

  it("lists only canteens assigned to the signed-in staff account", async () => {
    mocks.prisma.canteen.findMany.mockResolvedValue([
      {
        id: assignedCanteenId,
        name: "Assigned Canteen",
        slug: "assigned-canteen",
        location: "North block",
      },
    ]);

    const response = await request(app)
      .get("/api/v1/staff/canteens")
      .set("Authorization", `Bearer ${accessToken()}`);

    expect(response.status).toBe(200);
    expect(response.body.canteens.map(({ id }) => id)).toEqual([
      assignedCanteenId,
    ]);
    expect(mocks.prisma.canteen.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          staff: { some: { userId: staffId } },
          isActive: true,
        },
      }),
    );
  });

  it("denies student accounts access to staff endpoints", async () => {
    mocks.prisma.user.findUnique.mockResolvedValue({
      id: staffId,
      role: "STUDENT",
      isActive: true,
      tokenVersion: 1,
    });

    const response = await request(app)
      .get("/api/v1/staff/canteens")
      .set("Authorization", `Bearer ${accessToken("STUDENT")}`);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
    expect(mocks.prisma.canteen.findMany).not.toHaveBeenCalled();
  });

  it("limits staff order queries to their assigned canteens", async () => {
    const response = await request(app)
      .get("/api/v1/staff/orders")
      .set("Authorization", `Bearer ${accessToken()}`);

    expect(response.status).toBe(200);
    expect(mocks.prisma.campusOrder.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { canteenId: { in: [assignedCanteenId] } },
      }),
    );
  });

  it("rejects menu access to an unassigned canteen", async () => {
    mocks.prisma.canteenStaff.findUnique.mockResolvedValue(null);

    const response = await request(app)
      .get(`/api/v1/staff/menu?canteenId=${otherCanteenId}`)
      .set("Authorization", `Bearer ${accessToken()}`);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("CANTEEN_ACCESS_DENIED");
    expect(mocks.prisma.menuItem.findMany).not.toHaveBeenCalled();
  });

  it("lists menu items for the assigned canteen", async () => {
    mocks.prisma.menuItem.count.mockResolvedValue(1);
    mocks.prisma.menuItem.findMany.mockResolvedValue([
      {
        id: itemId,
        name: "Masala dosa",
        description: "Crispy dosa",
        pricePaise: 12500,
        category: "Breakfast",
        prepMinutes: 12,
        stockQuantity: 8,
        isAvailable: true,
        isPopular: false,
        imageUrl: null,
      },
    ]);

    const response = await request(app)
      .get(`/api/v1/staff/menu?canteenId=${assignedCanteenId}`)
      .set("Authorization", `Bearer ${accessToken()}`);

    expect(response.status).toBe(200);
    expect(response.body.products[0]).toMatchObject({
      id: itemId,
      price: 125,
      isAvailable: true,
    });
    expect(mocks.prisma.menuItem.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { canteenId: assignedCanteenId, archivedAt: null },
      }),
    );
  });

  it("rejects availability changes for items in unassigned canteens", async () => {
    mocks.prisma.menuItem.findUnique.mockResolvedValue({
      id: itemId,
      canteenId: otherCanteenId,
      archivedAt: null,
    });
    mocks.prisma.canteenStaff.findUnique.mockResolvedValue(null);

    const response = await request(app)
      .patch(`/api/v1/staff/menu/${itemId}/availability`)
      .set("Authorization", `Bearer ${accessToken()}`)
      .send({ isAvailable: false });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("CANTEEN_ACCESS_DENIED");
    expect(mocks.prisma.menuItem.update).not.toHaveBeenCalled();
  });

  it("updates availability only after checking the item's canteen assignment", async () => {
    mocks.prisma.menuItem.findUnique.mockResolvedValue({
      id: itemId,
      canteenId: assignedCanteenId,
      archivedAt: null,
    });
    mocks.prisma.menuItem.update.mockResolvedValue({
      id: itemId,
      name: "Masala dosa",
      description: "Crispy dosa",
      pricePaise: 12500,
      category: "Breakfast",
      prepMinutes: 12,
      stockQuantity: 8,
      isAvailable: false,
      isPopular: false,
      imageUrl: null,
    });

    const response = await request(app)
      .patch(`/api/v1/staff/menu/${itemId}/availability`)
      .set("Authorization", `Bearer ${accessToken()}`)
      .send({ isAvailable: false });

    expect(response.status).toBe(200);
    expect(response.body.product.isAvailable).toBe(false);
    expect(mocks.prisma.menuItem.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: itemId },
        data: expect.objectContaining({ isAvailable: false }),
      }),
    );
  });

  it("requires a reason before a staff order can be rejected", async () => {
    const response = await request(app)
      .patch(`/api/v1/staff/orders/${orderId}/status`)
      .set("Authorization", `Bearer ${accessToken()}`)
      .send({ status: "rejected", reason: "   " });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("REJECTION_REASON_REQUIRED");
    expect(mocks.prisma.campusOrder.findUnique).not.toHaveBeenCalled();
  });
});
