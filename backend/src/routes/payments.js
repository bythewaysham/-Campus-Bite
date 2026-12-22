import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../auth.js";
import { prisma } from "../db.js";
import { config } from "../config.js";
import { HttpError } from "../errors.js";
import { publishOrderUpdate } from "../realtime.js";
import {
  getRazorpayClient,
  verifyCheckoutSignature,
  verifyWebhookSignature,
} from "../services/payments.js";
import { queuePushNotification } from "../services/push.js";

export const paymentsRouter = Router();

paymentsRouter.post("/razorpay/webhook", async (request, response) => {
  if (!Buffer.isBuffer(request.body)) {
    throw new HttpError(
      400,
      "RAW_BODY_REQUIRED",
      "Webhook must be sent with an application/json raw body.",
    );
  }
  if (
    !verifyWebhookSignature(request.body, request.get("x-razorpay-signature"))
  ) {
    throw new HttpError(
      401,
      "INVALID_WEBHOOK_SIGNATURE",
      "Webhook signature is invalid.",
    );
  }
  const eventId = request.get("x-razorpay-event-id");
  if (!eventId || eventId.length > 160) {
    throw new HttpError(
      400,
      "WEBHOOK_EVENT_ID_REQUIRED",
      "Razorpay event ID is required.",
    );
  }
  let event;
  try {
    event = JSON.parse(request.body.toString("utf8"));
  } catch {
    throw new HttpError(
      400,
      "INVALID_WEBHOOK_BODY",
      "Webhook body is not valid JSON.",
    );
  }
  const eventType = event.event;
  const paymentEntity = event.payload?.payment?.entity;
  const refundEntity = event.payload?.refund?.entity;

  let push;
  try {
    await prisma.$transaction(async (transaction) => {
      await transaction.paymentWebhookEvent.create({
        data: { provider: "razorpay", eventId, eventType },
      });
      if (
        ![
          "payment.captured",
          "payment.failed",
          "order.paid",
          "refund.processed",
        ].includes(eventType)
      )
        return;
      const providerPaymentId = paymentEntity?.id ?? refundEntity?.payment_id;
      const payment = providerPaymentId
        ? await transaction.payment.findFirst({
            where: { providerPaymentId },
            include: { order: true },
          })
        : await transaction.payment.findFirst({
            where: {
              providerOrderId:
                paymentEntity?.order_id ?? event.payload?.order?.entity?.id,
            },
            include: { order: true },
          });
      if (!payment) return;

      const nextPaymentStatus =
        eventType === "payment.captured" || eventType === "order.paid"
          ? "success"
          : eventType === "payment.failed"
            ? "failed"
            : "refunded";
      const changed = await transaction.payment.updateMany({
        where: {
          id: payment.id,
          ...(nextPaymentStatus === "refunded"
            ? { status: { in: ["success", "refund_pending"] } }
            : { status: "pending" }),
        },
        data: {
          status: nextPaymentStatus,
          ...(paymentEntity?.id ? { providerPaymentId: paymentEntity.id } : {}),
          ...(eventType === "payment.failed"
            ? {
                failureReason:
                  paymentEntity?.error_description?.slice(0, 240) ??
                  "Payment failed.",
              }
            : {}),
        },
      });
      if (changed.count !== 1) return;
      await transaction.campusOrder.update({
        where: { id: payment.orderId },
        data: {
          paymentStatus:
            nextPaymentStatus === "success"
              ? "paid"
              : nextPaymentStatus === "refunded"
                ? "refunded"
                : "failed",
          updatedAt: new Date(),
        },
      });
      await transaction.notification.create({
        data: {
          userId: payment.order.userId,
          orderId: payment.orderId,
          type: `PAYMENT_${nextPaymentStatus.toUpperCase()}`,
          title: `Payment ${nextPaymentStatus}`,
          body: `Payment for order ${payment.order.orderNumber} is ${nextPaymentStatus}.`,
        },
      });
      push = {
        userId: payment.order.userId,
        notification: {
          orderId: payment.orderId,
          type: `PAYMENT_${nextPaymentStatus.toUpperCase()}`,
          title: `Payment ${nextPaymentStatus}`,
          body: `Payment for order ${payment.order.orderNumber} is ${nextPaymentStatus}.`,
        },
        order: {
          orderId: payment.orderId,
          orderNumber: payment.order.orderNumber,
          userId: payment.order.userId,
          canteenId: payment.order.canteenId,
          status: payment.order.status,
          updatedAt: new Date(),
        },
      };
    });
  } catch (error) {
    if (error?.code !== "P2002") throw error;
    const alreadyHandled = await prisma.paymentWebhookEvent.findUnique({
      where: { provider_eventId: { provider: "razorpay", eventId } },
      select: { id: true },
    });
    if (!alreadyHandled) throw error;
  }
  if (push) {
    queuePushNotification(push.userId, push.notification);
    publishOrderUpdate(push.order);
  }
  return response.json({ success: true, received: true });
});

paymentsRouter.use(requireAuth);

paymentsRouter.post("/orders/:orderId/razorpay", async (request, response) => {
  const { orderId } = z
    .object({ orderId: z.string().uuid() })
    .parse(request.params);
  const order = await prisma.campusOrder.findFirst({
    where: { id: orderId, userId: request.userId },
    include: { payment: true },
  });
  if (!order) throw new HttpError(404, "ORDER_NOT_FOUND", "Order not found.");
  if (!["upi", "card"].includes(order.paymentMethod)) {
    throw new HttpError(
      400,
      "ONLINE_PAYMENT_NOT_SELECTED",
      "This order does not use online payment.",
    );
  }
  if (order.paymentStatus === "paid") {
    throw new HttpError(
      409,
      "ALREADY_PAID",
      "This order has already been paid.",
    );
  }
  if (order.payment?.status === "pending") {
    return response.json({
      success: true,
      payment: {
        keyId: config.RAZORPAY_KEY_ID,
        gatewayOrderId: order.payment.providerOrderId,
        amount: order.payment.amountPaise,
        currency: order.payment.currency,
      },
    });
  }

  const gatewayOrder = await getRazorpayClient().orders.create({
    amount: order.totalPaise,
    currency: "INR",
    receipt: order.orderNumber,
    notes: { orderId: order.id, userId: order.userId },
  });
  const payment = await prisma.payment.upsert({
    where: { orderId: order.id },
    create: {
      orderId: order.id,
      provider: "razorpay",
      providerOrderId: gatewayOrder.id,
      amountPaise: order.totalPaise,
    },
    update: {
      providerOrderId: gatewayOrder.id,
      providerPaymentId: null,
      amountPaise: order.totalPaise,
      status: "pending",
      failureReason: null,
    },
  });
  return response.status(201).json({
    success: true,
    payment: {
      keyId: config.RAZORPAY_KEY_ID,
      gatewayOrderId: payment.providerOrderId,
      amount: payment.amountPaise,
      currency: payment.currency,
    },
  });
});

paymentsRouter.post("/razorpay/verify", async (request, response) => {
  const input = z
    .object({
      orderId: z.string().uuid(),
      razorpay_order_id: z.string().min(1).max(120),
      razorpay_payment_id: z.string().min(1).max(120),
      razorpay_signature: z.string().length(64),
    })
    .parse(request.body);
  if (
    !verifyCheckoutSignature(
      input.razorpay_order_id,
      input.razorpay_payment_id,
      input.razorpay_signature,
    )
  ) {
    throw new HttpError(
      400,
      "INVALID_PAYMENT_SIGNATURE",
      "Payment signature verification failed.",
    );
  }
  const payment = await prisma.payment.findFirst({
    where: {
      providerOrderId: input.razorpay_order_id,
      order: { id: input.orderId, userId: request.userId },
    },
    include: { order: true },
  });
  if (!payment)
    throw new HttpError(
      404,
      "PAYMENT_NOT_FOUND",
      "Payment was not found for this order.",
    );
  const verifiedPayment = await getRazorpayClient().payments.fetch(
    input.razorpay_payment_id,
  );
  if (
    verifiedPayment.order_id !== payment.providerOrderId ||
    verifiedPayment.amount !== payment.amountPaise ||
    verifiedPayment.currency !== payment.currency ||
    verifiedPayment.status !== "captured"
  ) {
    throw new HttpError(
      400,
      "PAYMENT_NOT_CAPTURED",
      "Razorpay has not confirmed this payment as captured.",
    );
  }

  let shouldNotify = false;
  const updated = await prisma.$transaction(async (transaction) => {
    const saved = await transaction.payment.updateMany({
      where: { id: payment.id, status: "pending" },
      data: { status: "success", providerPaymentId: input.razorpay_payment_id },
    });
    if (saved.count === 0 && payment.status !== "success") {
      throw new HttpError(
        409,
        "PAYMENT_STATE_CHANGED",
        "Payment state has changed. Refresh and retry.",
      );
    }
    if (saved.count === 1) {
      shouldNotify = true;
      await transaction.campusOrder.update({
        where: { id: payment.orderId },
        data: { paymentStatus: "paid", updatedAt: new Date() },
      });
      await transaction.notification.create({
        data: {
          userId: request.userId,
          orderId: payment.orderId,
          type: "PAYMENT_SUCCESS",
          title: "Payment successful",
          body: `Payment for order ${payment.order.orderNumber} is confirmed.`,
        },
      });
    }
    return transaction.campusOrder.findUnique({
      where: { id: payment.orderId },
      select: {
        id: true,
        orderNumber: true,
        userId: true,
        canteenId: true,
        status: true,
        updatedAt: true,
      },
    });
  });
  if (shouldNotify) {
    queuePushNotification(request.userId, {
      orderId: payment.orderId,
      type: "PAYMENT_SUCCESS",
      title: "Payment successful",
      body: `Payment for order ${payment.order.orderNumber} is confirmed.`,
    });
  }
  publishOrderUpdate({
    orderId: updated.id,
    orderNumber: updated.orderNumber,
    userId: updated.userId,
    canteenId: updated.canteenId,
    status: updated.status,
    updatedAt: updated.updatedAt,
  });
  return response.json({ success: true, message: "Payment verified." });
});
