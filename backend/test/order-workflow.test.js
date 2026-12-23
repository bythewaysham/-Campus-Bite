import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.DATABASE_URL ??=
  "postgresql://test:test@127.0.0.1:1/campusbite_test";
process.env.JWT_SECRET ??=
  "test-only-secret-that-is-at-least-thirty-two-characters";
process.env.NODE_ENV = "test";

const mocks = vi.hoisted(() => ({
  prisma: {
    campusOrder: { findUnique: vi.fn() },
  },
  requireCanteenAccess: vi.fn(),
  publishOrderUpdate: vi.fn(),
  serializeOrder: vi.fn((order) => order),
  queuePushNotification: vi.fn(),
}));

vi.mock("../src/db.js", () => ({ prisma: mocks.prisma }));
vi.mock("../src/auth.js", () => ({
  requireCanteenAccess: mocks.requireCanteenAccess,
}));
vi.mock("../src/realtime.js", () => ({
  publishOrderUpdate: mocks.publishOrderUpdate,
}));
vi.mock("../src/services/orders.js", () => ({
  serializeOrder: mocks.serializeOrder,
}));
vi.mock("../src/services/push.js", () => ({
  queuePushNotification: mocks.queuePushNotification,
}));

const { canTransitionOrder, transitionOrder } =
  await import("../src/services/order-workflow.js");

describe("staff order workflow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("allows only the backend's valid seller status progression", () => {
    expect(canTransitionOrder("placed", "accepted")).toBe(true);
    expect(canTransitionOrder("pending", "rejected")).toBe(true);
    expect(canTransitionOrder("accepted", "preparing")).toBe(true);
    expect(canTransitionOrder("confirmed", "preparing")).toBe(true);
    expect(canTransitionOrder("preparing", "ready")).toBe(true);
    expect(canTransitionOrder("ready", "completed")).toBe(true);
    expect(canTransitionOrder("placed", "preparing")).toBe(false);
    expect(canTransitionOrder("completed", "accepted")).toBe(false);
  });

  it("requires a non-empty reason before rejecting an order", async () => {
    await expect(
      transitionOrder(
        "44444444-4444-4444-8444-444444444444",
        { id: "staff", role: "CANTEEN_STAFF" },
        "rejected",
        "",
      ),
    ).rejects.toMatchObject({
      status: 400,
      code: "REJECTION_REASON_REQUIRED",
    });
    expect(mocks.prisma.campusOrder.findUnique).not.toHaveBeenCalled();
  });
});
