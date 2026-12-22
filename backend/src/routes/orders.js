import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth.js';
import { prisma } from '../db.js';
import { HttpError } from '../errors.js';
import { createStudentOrder, getStudentOrder, listStudentOrders } from '../services/orders.js';
import { cancelStudentOrder } from '../services/order-workflow.js';

export const ordersRouter = Router();

const orderInputSchema = z.object({
  canteen: z.string().trim().min(1).max(120),
  items: z.array(z.object({
    name: z.string().trim().min(1).max(120),
    quantity: z.number().int().min(1).max(20),
  })).min(1).max(20),
  pickupAt: z.string().datetime({ offset: true }),
  pickupSlotId: z.string().uuid().optional(),
  paymentMethod: z.enum(['upi', 'card', 'pay_at_pickup']),
});

ordersRouter.use(requireAuth);

ordersRouter.get('/', async (request, response) => {
  const query = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(30),
    status: z.enum(['placed', 'pending', 'confirmed', 'accepted', 'preparing', 'ready', 'completed', 'cancelled', 'rejected']).optional(),
  }).parse(request.query);
  const result = await listStudentOrders(request.userId, query);
  return response.json({ success: true, ...result });
});

ordersRouter.post('/', async (request, response) => {
  const input = orderInputSchema.parse(request.body);
  const result = await createStudentOrder(
    request.userId,
    input,
    request.get('idempotency-key'),
  );
  response.set('Idempotency-Replayed', String(result.replayed));
  return response.status(result.replayed ? 200 : 201).json({
    success: true,
    message: result.replayed ? 'Order already created.' : 'Order created successfully.',
    order: result.order,
  });
});

ordersRouter.get('/:orderId', async (request, response) => {
  const { orderId } = z.object({ orderId: z.string().uuid() }).parse(request.params);
  const order = await getStudentOrder(request.userId, orderId);
  return response.json({ success: true, order });
});

ordersRouter.post('/:orderId/cancel', async (request, response) => {
  const { orderId } = z.object({ orderId: z.string().uuid() }).parse(request.params);
  const { reason } = z.object({
    reason: z.string().trim().max(240).optional(),
  }).parse(request.body ?? {});
  const order = await cancelStudentOrder(request.userId, orderId, reason);
  return response.json({ success: true, message: 'Order cancelled.', order });
});

ordersRouter.post('/:orderId/reorder', async (request, response) => {
  const { orderId } = z.object({ orderId: z.string().uuid() }).parse(request.params);
  const previous = await prisma.campusOrder.findFirst({
    where: { id: orderId, userId: request.userId },
    include: { items: true },
  });
  if (!previous) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order not found.');
  if (['cancelled', 'rejected'].includes(previous.status)) {
    throw new HttpError(400, 'ORDER_NOT_REORDERABLE', 'This order cannot be reordered.');
  }
  const itemIds = previous.items.flatMap((item) => item.menuItemId ? [item.menuItemId] : []);
  await prisma.$transaction(async (transaction) => {
    const products = await transaction.menuItem.findMany({
      where: {
        id: { in: itemIds },
        canteenId: previous.canteenId,
        isAvailable: true,
        archivedAt: null,
      },
    });
    if (products.length !== itemIds.length) {
      throw new HttpError(409, 'ITEMS_UNAVAILABLE', 'Some items from this order are no longer available.');
    }
    const user = await transaction.user.findUnique({
      where: { id: request.userId },
      select: { campusId: true },
    });
    const canteen = await transaction.canteen.findUnique({
      where: { id: previous.canteenId },
      select: { campusId: true },
    });
    if (user?.campusId !== canteen?.campusId) {
      throw new HttpError(403, 'CAMPUS_ACCESS_DENIED', 'This order is not part of your campus.');
    }
    let cart = await transaction.cart.findUnique({ where: { userId: request.userId } });
    if (!cart) {
      cart = await transaction.cart.create({
        data: { userId: request.userId, canteenId: previous.canteenId },
      });
    } else if (cart.canteenId !== previous.canteenId) {
      await transaction.cartItem.deleteMany({ where: { cartId: cart.id } });
      cart = await transaction.cart.update({
        where: { id: cart.id },
        data: { canteenId: previous.canteenId },
      });
    }
    for (const item of previous.items) {
      if (!item.menuItemId) continue;
      const current = await transaction.cartItem.findUnique({
        where: { cartId_menuItemId: { cartId: cart.id, menuItemId: item.menuItemId } },
      });
      const quantity = (current?.quantity ?? 0) + item.quantity;
      if (quantity > 20) {
        throw new HttpError(400, 'CART_QUANTITY_LIMIT', 'Reordering would exceed the 20-item quantity limit.');
      }
      await transaction.cartItem.upsert({
        where: { cartId_menuItemId: { cartId: cart.id, menuItemId: item.menuItemId } },
        create: { cartId: cart.id, menuItemId: item.menuItemId, quantity: item.quantity },
        update: { quantity },
      });
    }
  });
  const cart = await prisma.cart.findUnique({
    where: { userId: request.userId },
    include: {
      canteen: { select: { name: true, slug: true } },
      items: {
        include: {
          menuItem: { select: { id: true, name: true, pricePaise: true } },
        },
      },
    },
  });
  const cartItems = cart.items.map(({ quantity, menuItem }) => ({
    id: menuItem.id,
    name: menuItem.name,
    price: menuItem.pricePaise / 100,
    quantity,
    lineTotal: menuItem.pricePaise * quantity / 100,
  }));
  return response.json({
    success: true,
    message: 'Available items from this order were added to your cart.',
    cart: {
      canteen: cart.canteen,
      items: cartItems,
      count: cartItems.reduce((sum, item) => sum + item.quantity, 0),
      subtotal: cartItems.reduce((sum, item) => sum + item.lineTotal, 0),
    },
  });
});
