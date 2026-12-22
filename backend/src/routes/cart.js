import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth.js';
import { prisma } from '../db.js';
import { HttpError } from '../errors.js';

export const cartRouter = Router();
cartRouter.use(requireAuth);

async function loadCart(userId) {
  const cart = await prisma.cart.findUnique({
    where: { userId },
    include: {
      canteen: { select: { name: true, slug: true } },
      items: {
        include: {
          menuItem: {
            select: {
              id: true, name: true, description: true, pricePaise: true,
              isAvailable: true, stockQuantity: true, canteenId: true,
            },
          },
        },
        orderBy: { createdAt: 'asc' },
      },
    },
  });
  const items = (cart?.items ?? []).map(({ quantity, menuItem }) => ({
    id: menuItem.id,
    name: menuItem.name,
    description: menuItem.description,
    price: menuItem.pricePaise / 100,
    quantity,
    lineTotal: menuItem.pricePaise * quantity / 100,
  }));
  return {
    canteen: cart?.canteen ?? null,
    items,
    count: items.reduce((sum, item) => sum + item.quantity, 0),
    subtotal: items.reduce((sum, item) => sum + item.lineTotal, 0),
  };
}

cartRouter.get('/', async (request, response) => {
  return response.json({ success: true, cart: await loadCart(request.userId) });
});

cartRouter.put('/items/:menuItemId', async (request, response) => {
  const { menuItemId } = z.object({ menuItemId: z.string().uuid() }).parse(request.params);
  const { quantity } = z.object({ quantity: z.number().int().min(0).max(20) }).parse(request.body);
  await prisma.$transaction(async (transaction) => {
    const item = await transaction.menuItem.findFirst({
      where: { id: menuItemId, isAvailable: true, archivedAt: null },
      select: {
        id: true, canteenId: true, stockQuantity: true,
        canteen: { select: { campusId: true } },
      },
    });
    if (!item) throw new HttpError(404, 'ITEM_UNAVAILABLE', 'This menu item is not available.');
    const user = await transaction.user.findUnique({
      where: { id: request.userId },
      select: { campusId: true },
    });
    if (user?.campusId !== item.canteen.campusId) {
      throw new HttpError(403, 'CAMPUS_ACCESS_DENIED', 'This item is not part of your campus.');
    }
    if (item.stockQuantity !== null && quantity > item.stockQuantity) {
      throw new HttpError(409, 'OUT_OF_STOCK', 'Requested quantity is not available.');
    }
    let cart = await transaction.cart.findUnique({ where: { userId: request.userId } });
    if (!cart) {
      cart = await transaction.cart.create({
        data: { userId: request.userId, canteenId: item.canteenId },
      });
    } else if (cart.canteenId !== item.canteenId) {
      await transaction.cartItem.deleteMany({ where: { cartId: cart.id } });
      cart = await transaction.cart.update({
        where: { id: cart.id },
        data: { canteenId: item.canteenId, updatedAt: new Date() },
      });
    }
    if (quantity === 0) {
      await transaction.cartItem.deleteMany({
        where: { cartId: cart.id, menuItemId },
      });
    } else {
      await transaction.cartItem.upsert({
        where: { cartId_menuItemId: { cartId: cart.id, menuItemId } },
        create: { cartId: cart.id, menuItemId, quantity },
        update: { quantity },
      });
    }
    await transaction.cart.update({
      where: { id: cart.id },
      data: { updatedAt: new Date() },
    });
  });
  return response.json({ success: true, cart: await loadCart(request.userId) });
});

cartRouter.delete('/items/:menuItemId', async (request, response) => {
  const { menuItemId } = z.object({ menuItemId: z.string().uuid() }).parse(request.params);
  const cart = await prisma.cart.findUnique({ where: { userId: request.userId } });
  if (cart) {
    await prisma.cartItem.deleteMany({ where: { cartId: cart.id, menuItemId } });
    if (!(await prisma.cartItem.count({ where: { cartId: cart.id } }))) {
      await prisma.cart.update({ where: { id: cart.id }, data: { canteenId: null } });
    }
  }
  return response.json({ success: true, cart: await loadCart(request.userId) });
});

cartRouter.delete('/', async (request, response) => {
  const cart = await prisma.cart.findUnique({ where: { userId: request.userId } });
  if (cart) {
    await prisma.$transaction([
      prisma.cartItem.deleteMany({ where: { cartId: cart.id } }),
      prisma.cart.update({ where: { id: cart.id }, data: { canteenId: null } }),
    ]);
  }
  return response.json({
    success: true,
    cart: { canteen: null, items: [], count: 0, subtotal: 0 },
  });
});
