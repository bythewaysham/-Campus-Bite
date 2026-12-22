import { randomBytes, createHash } from "node:crypto";
import { prisma } from "../db.js";
import { HttpError } from "../errors.js";
import { publishOrderUpdate } from "../realtime.js";
import { queuePushNotification } from "./push.js";

const publicOrder = (order) => ({
  id: order.id,
  orderNumber: order.orderNumber,
  canteen: order.canteen.name,
  canteenId: order.canteenId,
  summary: order.items
    .map((item) => `${item.quantity} × ${item.itemName}`)
    .join(", "),
  items: order.items.map((item) => ({
    name: item.itemName,
    quantity: item.quantity,
    unitPrice: item.unitPricePaise / 100,
    lineTotal: item.lineTotalPaise / 100,
  })),
  total: order.totalPaise / 100,
  pickupAt: order.pickupAt,
  pickup: order.pickupAt.toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  }),
  payment:
    order.paymentMethod === "pay_at_pickup"
      ? "Pay at pickup"
      : order.paymentMethod.toUpperCase(),
  paymentStatus: order.paymentStatus,
  status: order.status,
  estimatedPrepMinutes: Math.max(
    0,
    ...order.items.map((item) => item.menuItem?.prepMinutes ?? 10),
  ),
  createdAt: order.createdAt,
});

const orderInclude = {
  canteen: { select: { name: true } },
  items: {
    include: { menuItem: { select: { prepMinutes: true } } },
    orderBy: { id: "asc" },
  },
};

const payloadHash = (input) =>
  createHash("sha256")
    .update(
      JSON.stringify({
        canteen: input.canteen.toLowerCase(),
        items: [...input.items].sort((a, b) => a.name.localeCompare(b.name)),
        pickupAt: new Date(input.pickupAt).toISOString(),
        paymentMethod: input.paymentMethod,
        pickupSlotId: input.pickupSlotId ?? null,
      }),
    )
    .digest("hex");

export async function listStudentOrders(userId, { page, limit, status }) {
  const where = { userId, ...(status ? { status } : {}) };
  const [total, orders] = await prisma.$transaction([
    prisma.campusOrder.count({ where }),
    prisma.campusOrder.findMany({
      where,
      include: orderInclude,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);
  return {
    orders: orders.map(publicOrder),
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  };
}

export async function getStudentOrder(userId, orderId) {
  const order = await prisma.campusOrder.findFirst({
    where: { id: orderId, userId },
    include: {
      ...orderInclude,
      statusHistory: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!order) throw new HttpError(404, "ORDER_NOT_FOUND", "Order not found.");
  return {
    ...publicOrder(order),
    statusHistory: order.statusHistory.map((history) => ({
      from: history.fromStatus,
      to: history.toStatus,
      note: history.note,
      at: history.createdAt,
    })),
  };
}

export async function createStudentOrder(userId, input, idempotencyKey) {
  if (
    !idempotencyKey ||
    idempotencyKey.length < 8 ||
    idempotencyKey.length > 128
  ) {
    throw new HttpError(
      400,
      "IDEMPOTENCY_KEY_REQUIRED",
      "Send a unique Idempotency-Key header.",
    );
  }
  const inputHash = payloadHash(input);
  const pickupAt = new Date(input.pickupAt);
  const now = Date.now();
  if (
    pickupAt.getTime() < now + 60_000 ||
    pickupAt.getTime() > now + 14 * 24 * 60 * 60 * 1000
  ) {
    throw new HttpError(
      400,
      "INVALID_PICKUP_TIME",
      "Choose a pickup time within the next 14 days.",
    );
  }

  const existing = await prisma.campusOrder.findUnique({
    where: { userId_idempotencyKey: { userId, idempotencyKey } },
    include: orderInclude,
  });
  if (existing) {
    if (existing.idempotencyHash !== inputHash) {
      throw new HttpError(
        409,
        "IDEMPOTENCY_KEY_REUSED",
        "Use a new key for a different order.",
      );
    }
    return { order: publicOrder(existing), replayed: true };
  }

  try {
    const order = await prisma.$transaction(
      async (transaction) => {
        const canteen = await transaction.canteen.findFirst({
          where: {
            name: { equals: input.canteen, mode: "insensitive" },
            isActive: true,
            campus: { isActive: true },
          },
          select: { id: true, paymentMethods: true },
        });
        if (!canteen)
          throw new HttpError(
            404,
            "CANTEEN_NOT_FOUND",
            "This canteen is not available.",
          );
        const user = await transaction.user.findUnique({
          where: { id: userId },
          select: { campusId: true, isActive: true, deletedAt: true },
        });
        const canteenCampus = await transaction.canteen.findUnique({
          where: { id: canteen.id },
          select: { campusId: true },
        });
        if (
          !user?.isActive ||
          user.deletedAt ||
          user.campusId !== canteenCampus.campusId
        ) {
          throw new HttpError(
            403,
            "CAMPUS_ACCESS_DENIED",
            "This canteen is not part of your campus.",
          );
        }
        const displayPayment = {
          upi: "UPI",
          card: "Card",
          pay_at_pickup: "Pay at pickup",
        }[input.paymentMethod];
        if (!canteen.paymentMethods.includes(displayPayment)) {
          throw new HttpError(
            400,
            "PAYMENT_METHOD_UNAVAILABLE",
            "This payment option is not available at this canteen.",
          );
        }

        const names = input.items.map((item) => item.name);
        if (new Set(names).size !== names.length) {
          throw new HttpError(
            400,
            "DUPLICATE_ORDER_ITEM",
            "Each menu item should appear once with its quantity.",
          );
        }
        const menuItems = await transaction.menuItem.findMany({
          where: {
            canteenId: canteen.id,
            name: { in: names },
            isAvailable: true,
            archivedAt: null,
          },
        });
        const menuByName = new Map(menuItems.map((item) => [item.name, item]));
        if (menuByName.size !== names.length) {
          throw new HttpError(
            400,
            "ITEM_UNAVAILABLE",
            "One or more selected items are unavailable.",
          );
        }

        const slot = input.pickupSlotId
          ? await transaction.pickupSlot.findFirst({
              where: {
                id: input.pickupSlotId,
                canteenId: canteen.id,
                isOpen: true,
                startsAt: { lte: pickupAt, gt: new Date() },
                endsAt: { gt: pickupAt },
              },
            })
          : await transaction.pickupSlot.findFirst({
              where: {
                canteenId: canteen.id,
                isOpen: true,
                startsAt: { lte: pickupAt, gt: new Date() },
                endsAt: { gte: pickupAt },
              },
              orderBy: { startsAt: "asc" },
            });
        if (input.pickupSlotId && !slot) {
          throw new HttpError(
            400,
            "PICKUP_SLOT_UNAVAILABLE",
            "That pickup slot is not available.",
          );
        }
        if (!slot) {
          const configuredSlots = await transaction.pickupSlot.count({
            where: { canteenId: canteen.id },
          });
          if (configuredSlots > 0) {
            throw new HttpError(
              400,
              "PICKUP_SLOT_UNAVAILABLE",
              "Choose an available pickup slot for this canteen.",
            );
          }
        }
        if (slot) {
          const reserved = await transaction.pickupSlot.updateMany({
            where: { id: slot.id, isOpen: true, booked: { lt: slot.capacity } },
            data: { booked: { increment: 1 } },
          });
          if (reserved.count !== 1) {
            throw new HttpError(
              409,
              "PICKUP_SLOT_FULL",
              "That pickup slot has just filled up.",
            );
          }
        }

        const lines = [];
        for (const requested of input.items) {
          const menuItem = menuByName.get(requested.name);
          if (menuItem.stockQuantity !== null) {
            const stock = await transaction.menuItem.updateMany({
              where: {
                id: menuItem.id,
                isAvailable: true,
                stockQuantity: { gte: requested.quantity },
              },
              data: { stockQuantity: { decrement: requested.quantity } },
            });
            if (stock.count !== 1) {
              throw new HttpError(
                409,
                "OUT_OF_STOCK",
                `${menuItem.name} is no longer available in that quantity.`,
              );
            }
          }
          lines.push({
            menuItemId: menuItem.id,
            itemName: menuItem.name,
            unitPricePaise: menuItem.pricePaise,
            quantity: requested.quantity,
            lineTotalPaise: menuItem.pricePaise * requested.quantity,
          });
        }
        const totalPaise = lines.reduce(
          (total, item) => total + item.lineTotalPaise,
          0,
        );
        const orderNumber = `CB-${new Date().toISOString().slice(2, 10).replaceAll("-", "")}-${randomBytes(4).toString("hex").toUpperCase()}`;
        const created = await transaction.campusOrder.create({
          data: {
            idempotencyKey,
            idempotencyHash: inputHash,
            orderNumber,
            userId,
            canteenId: canteen.id,
            pickupSlotId: slot?.id,
            pickupAt,
            totalPaise,
            paymentMethod: input.paymentMethod,
            status: "placed",
            items: { create: lines },
            statusHistory: {
              create: { toStatus: "placed", note: "Order placed by student." },
            },
            notifications: {
              create: {
                userId,
                type: "ORDER_RECEIVED",
                title: "Order received",
                body: `Your order ${orderNumber} was received.`,
              },
            },
          },
          include: { ...orderInclude, notifications: { select: { id: true } } },
        });
        return created;
      },
      { isolationLevel: "Serializable", timeout: 10_000 },
    );
    publishOrderUpdate({
      orderId: order.id,
      orderNumber: order.orderNumber,
      userId: order.userId,
      canteenId: order.canteenId,
      status: order.status,
      updatedAt: order.updatedAt,
    });
    queuePushNotification(userId, {
      orderId: order.id,
      type: "ORDER_RECEIVED",
      title: "Order received",
      body: `Your order ${order.orderNumber} was received.`,
    });
    return { order: publicOrder(order), replayed: false };
  } catch (error) {
    if (error?.code === "P2002") {
      const replay = await prisma.campusOrder.findUnique({
        where: { userId_idempotencyKey: { userId, idempotencyKey } },
        include: orderInclude,
      });
      if (replay?.idempotencyHash === inputHash)
        return { order: publicOrder(replay), replayed: true };
      if (replay)
        throw new HttpError(
          409,
          "IDEMPOTENCY_KEY_REUSED",
          "Use a new key for a different order.",
        );
    }
    throw error;
  }
}

export function serializeOrder(order) {
  return publicOrder(order);
}
