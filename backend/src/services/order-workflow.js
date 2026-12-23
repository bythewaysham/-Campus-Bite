import { prisma } from "../db.js";
import { requireCanteenAccess } from "../auth.js";
import { HttpError } from "../errors.js";
import { publishOrderUpdate } from "../realtime.js";
import { serializeOrder } from "./orders.js";
import { queuePushNotification } from "./push.js";

const includeOrder = {
  canteen: { select: { name: true } },
  items: { include: { menuItem: { select: { prepMinutes: true } } } },
};

const transitions = {
  placed: new Set(["accepted", "rejected"]),
  pending: new Set(["accepted", "rejected"]),
  confirmed: new Set(["preparing", "cancelled"]),
  accepted: new Set(["preparing", "cancelled", "rejected"]),
  preparing: new Set(["ready"]),
  ready: new Set(["completed"]),
  completed: new Set(),
  cancelled: new Set(),
  rejected: new Set(),
};

export function canTransitionOrder(fromStatus, toStatus) {
  return transitions[fromStatus]?.has(toStatus) ?? false;
}

export async function transitionOrder(orderId, actor, nextStatus, note) {
  if (nextStatus === "rejected" && !note) {
    throw new HttpError(
      400,
      "REJECTION_REASON_REQUIRED",
      "Provide a reason when rejecting an order.",
    );
  }
  const order = await prisma.campusOrder.findUnique({
    where: { id: orderId },
    include: includeOrder,
  });
  if (!order) throw new HttpError(404, "ORDER_NOT_FOUND", "Order not found.");
  await requireCanteenAccess(
    { userId: actor.id, userRole: actor.role },
    order.canteenId,
  );
  if (!canTransitionOrder(order.status, nextStatus)) {
    throw new HttpError(
      409,
      "INVALID_STATUS_TRANSITION",
      `Cannot move an order from ${order.status} to ${nextStatus}.`,
    );
  }

  const updated = await prisma.$transaction(async (transaction) => {
    const result = await transaction.campusOrder.updateMany({
      where: { id: order.id, status: order.status },
      data: {
        status: nextStatus,
        rejectionReason: nextStatus === "rejected" ? note : undefined,
        updatedAt: new Date(),
      },
    });
    if (result.count !== 1) {
      throw new HttpError(
        409,
        "ORDER_STATUS_CHANGED",
        "The order was updated by another staff member. Refresh and retry.",
      );
    }
    await transaction.orderStatusHistory.create({
      data: {
        orderId: order.id,
        changedById: actor.id,
        fromStatus: order.status,
        toStatus: nextStatus,
        note,
      },
    });
    await transaction.notification.create({
      data: {
        userId: order.userId,
        orderId: order.id,
        type: `ORDER_${nextStatus.toUpperCase()}`,
        title: `Order ${nextStatus}`,
        body:
          nextStatus === "rejected"
            ? `Your order was rejected: ${note}`
            : `Your order ${order.orderNumber} is now ${nextStatus}.`,
      },
    });
    return transaction.campusOrder.findUnique({
      where: { id: order.id },
      include: includeOrder,
    });
  });
  publishOrderUpdate({
    orderId: updated.id,
    orderNumber: updated.orderNumber,
    userId: updated.userId,
    canteenId: updated.canteenId,
    status: updated.status,
    updatedAt: updated.updatedAt,
  });
  queuePushNotification(order.userId, {
    orderId: order.id,
    type: `ORDER_${nextStatus.toUpperCase()}`,
    title: `Order ${nextStatus}`,
    body:
      nextStatus === "rejected"
        ? `Your order was rejected: ${note}`
        : `Your order ${order.orderNumber} is now ${nextStatus}.`,
  });
  return serializeOrder(updated);
}

export async function cancelStudentOrder(userId, orderId, reason) {
  const result = await prisma.$transaction(async (transaction) => {
    const order = await transaction.campusOrder.findFirst({
      where: { id: orderId, userId },
      include: { ...includeOrder, pickupSlot: true },
    });
    if (!order) throw new HttpError(404, "ORDER_NOT_FOUND", "Order not found.");
    if (!["placed", "pending"].includes(order.status)) {
      throw new HttpError(
        409,
        "ORDER_CANNOT_BE_CANCELLED",
        "Orders can only be cancelled before the canteen accepts them.",
      );
    }
    if (order.paymentStatus === "success") {
      throw new HttpError(
        409,
        "REFUND_REQUIRED",
        "Paid orders require staff assistance to cancel and refund.",
      );
    }
    if (order.pickupAt.getTime() < Date.now() + 5 * 60 * 1000) {
      throw new HttpError(
        409,
        "CANCELLATION_WINDOW_CLOSED",
        "Orders cannot be cancelled within five minutes of pickup.",
      );
    }
    const changed = await transaction.campusOrder.updateMany({
      where: { id: order.id, userId, status: order.status },
      data: {
        status: "cancelled",
        cancellationReason: reason,
        updatedAt: new Date(),
      },
    });
    if (changed.count !== 1)
      throw new HttpError(
        409,
        "ORDER_STATUS_CHANGED",
        "The order status has changed.",
      );
    await transaction.orderStatusHistory.create({
      data: {
        orderId: order.id,
        changedById: userId,
        fromStatus: order.status,
        toStatus: "cancelled",
        note: reason ?? "Cancelled by student.",
      },
    });
    await transaction.notification.create({
      data: {
        userId,
        orderId: order.id,
        type: "ORDER_CANCELLED",
        title: "Order cancelled",
        body: `Your order ${order.orderNumber} was cancelled.`,
      },
    });
    if (order.pickupSlotId) {
      await transaction.pickupSlot.updateMany({
        where: { id: order.pickupSlotId, booked: { gt: 0 } },
        data: { booked: { decrement: 1 } },
      });
    }
    for (const item of order.items) {
      if (item.menuItemId) {
        await transaction.menuItem.updateMany({
          where: { id: item.menuItemId, stockQuantity: { not: null } },
          data: { stockQuantity: { increment: item.quantity } },
        });
      }
    }
    return transaction.campusOrder.findUnique({
      where: { id: order.id },
      include: includeOrder,
    });
  });
  publishOrderUpdate({
    orderId: result.id,
    orderNumber: result.orderNumber,
    userId: result.userId,
    canteenId: result.canteenId,
    status: result.status,
    updatedAt: result.updatedAt,
  });
  queuePushNotification(userId, {
    orderId: result.id,
    type: "ORDER_CANCELLED",
    title: "Order cancelled",
    body: `Your order ${result.orderNumber} was cancelled.`,
  });
  return serializeOrder(result);
}
