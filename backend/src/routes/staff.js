import { Router } from "express";
import { z } from "zod";
import { requireAuth, requireRoles, requireCanteenAccess } from "../auth.js";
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

staffRouter.get("/menu", async (request, response) => {
  const query = z
    .object({
      canteenId: z.string().uuid(),
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(100),
    })
    .parse(request.query);
  await requireCanteenAccess(request, query.canteenId);
  const canteen = await prisma.canteen.findUnique({
    where: { id: query.canteenId },
    select: { id: true },
  });
  if (!canteen) {
    throw new HttpError(404, "CANTEEN_NOT_FOUND", "Canteen not found.");
  }
  const where = { canteenId: query.canteenId, archivedAt: null };
  const [total, products] = await prisma.$transaction([
    prisma.menuItem.count({ where }),
    prisma.menuItem.findMany({
      where,
      orderBy: { name: "asc" },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      select: {
        id: true,
        name: true,
        description: true,
        pricePaise: true,
        category: true,
        prepMinutes: true,
        stockQuantity: true,
        isAvailable: true,
        isPopular: true,
        imageUrl: true,
      },
    }),
  ]);
  return response.json({
    success: true,
    products: products.map((product) => ({
      ...product,
      price: product.pricePaise / 100,
    })),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      pages: Math.ceil(total / query.limit),
    },
  });
});

staffRouter.patch("/menu/:itemId/availability", async (request, response) => {
  const { itemId } = z
    .object({ itemId: z.string().uuid() })
    .parse(request.params);
  const { isAvailable } = z
    .object({ isAvailable: z.boolean() })
    .parse(request.body);
  const item = await prisma.menuItem.findUnique({
    where: { id: itemId },
    select: { id: true, canteenId: true, archivedAt: true },
  });
  if (!item || item.archivedAt) {
    throw new HttpError(404, "PRODUCT_NOT_FOUND", "Menu item not found.");
  }
  await requireCanteenAccess(request, item.canteenId);
  const product = await prisma.menuItem.update({
    where: { id: item.id },
    data: { isAvailable, updatedAt: new Date() },
    select: {
      id: true,
      name: true,
      description: true,
      pricePaise: true,
      category: true,
      prepMinutes: true,
      stockQuantity: true,
      isAvailable: true,
      isPopular: true,
      imageUrl: true,
    },
  });
  return response.json({
    success: true,
    product: { ...product, price: product.pricePaise / 100 },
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
