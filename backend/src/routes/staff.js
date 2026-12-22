import { Router } from "express";
import { z } from "zod";
import { requireAuth, requireRoles } from "../auth.js";
import { prisma } from "../db.js";
import { transitionOrder } from "../services/order-workflow.js";
import { HttpError } from "../errors.js";

export const staffRouter = Router();
staffRouter.use(
  requireAuth,
  requireRoles("CANTEEN_STAFF", "ADMIN", "SUPER_ADMIN"),
);

staffRouter.get("/canteens", async (request, response) => {
  const where =
    request.userRole === "CANTEEN_STAFF"
      ? { staff: { some: { userId: request.userId } }, isActive: true }
      : { isActive: true };
  const canteens = await prisma.canteen.findMany({
    where,
    select: { id: true, name: true, slug: true, location: true },
    orderBy: { name: "asc" },
  });
  return response.json({ success: true, canteens });
});

staffRouter.get("/orders", async (request, response) => {
  const query = z
    .object({
      canteenId: z.string().uuid().optional(),
      status: z
        .enum([
          "placed",
          "pending",
          "confirmed",
          "accepted",
          "preparing",
          "ready",
          "completed",
          "cancelled",
          "rejected",
        ])
        .optional(),
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(30),
    })
    .parse(request.query);
  let canteenFilter = {};
  if (request.userRole === "CANTEEN_STAFF") {
    const assignments = await prisma.canteenStaff.findMany({
      where: { userId: request.userId },
      select: { canteenId: true },
    });
    const canteenIds = assignments.map(({ canteenId }) => canteenId);
    if (query.canteenId && !canteenIds.includes(query.canteenId)) {
      throw new HttpError(
        403,
        "CANTEEN_ACCESS_DENIED",
        "You are not assigned to this canteen.",
      );
    }
    canteenFilter = { canteenId: query.canteenId ?? { in: canteenIds } };
  } else if (query.canteenId) {
    canteenFilter = { canteenId: query.canteenId };
  }

  const where = {
    ...canteenFilter,
    ...(query.status ? { status: query.status } : {}),
  };
  const [total, orders] = await prisma.$transaction([
    prisma.campusOrder.count({ where }),
    prisma.campusOrder.findMany({
      where,
      include: {
        user: { select: { name: true, email: true, phone: true } },
        canteen: { select: { name: true } },
        items: true,
      },
      orderBy: { createdAt: "asc" },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
  ]);
  return response.json({
    success: true,
    orders: orders.map((order) => ({
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      canteen: order.canteen.name,
      student: order.user,
      items: order.items.map((item) => ({
        name: item.itemName,
        quantity: item.quantity,
        unitPrice: item.unitPricePaise / 100,
      })),
      total: order.totalPaise / 100,
      pickupAt: order.pickupAt,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      createdAt: order.createdAt,
    })),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      pages: Math.ceil(total / query.limit),
    },
  });
});

staffRouter.patch("/orders/:orderId/status", async (request, response) => {
  const { orderId } = z
    .object({ orderId: z.string().uuid() })
    .parse(request.params);
  const input = z
    .object({
      status: z.enum([
        "accepted",
        "confirmed",
        "preparing",
        "ready",
        "completed",
        "rejected",
      ]),
      reason: z.string().trim().max(240).optional(),
    })
    .parse(request.body);
  const order = await transitionOrder(
    orderId,
    { id: request.userId, role: request.userRole },
    input.status,
    input.reason,
  );
  return response.json({
    success: true,
    message: "Order status updated.",
    order,
  });
});
