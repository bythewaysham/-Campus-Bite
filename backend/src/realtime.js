import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { prisma } from './db.js';
import { HttpError } from './errors.js';

let io;

export function attachRealtime(httpServer) {
  io = new Server(httpServer, {
    cors: {
      origin: config.corsOrigins,
      methods: ['GET', 'POST'],
    },
    transports: ['websocket', 'polling'],
  });

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (typeof token !== 'string') throw new Error('Missing access token.');
      const payload = jwt.verify(token, config.JWT_SECRET, {
        issuer: 'campusbite-api',
        audience: 'campusbite-app',
        algorithms: ['HS256'],
      });
      const user = await prisma.user.findUnique({
        where: { id: payload.sub },
        select: {
          id: true,
          role: true,
          isActive: true,
          tokenVersion: true,
          staffCanteens: { select: { canteenId: true } },
        },
      });
      if (!user?.isActive || user.tokenVersion !== payload.ver) throw new Error('Session expired.');
      socket.data.user = user;
      return next();
    } catch {
      return next(new Error('Unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    socket.join(`user:${user.id}`);
    for (const assignment of user.staffCanteens) {
      socket.join(`canteen:${assignment.canteenId}`);
    }
    if (['ADMIN', 'SUPER_ADMIN'].includes(user.role)) socket.join('admin:orders');

    socket.on('order:join', async (orderId, callback) => {
      try {
        if (typeof orderId !== 'string') throw new HttpError(400, 'INVALID_ORDER_ID', 'Order ID is invalid.');
        const order = await prisma.campusOrder.findUnique({
          where: { id: orderId },
          select: { id: true, userId: true, canteenId: true },
        });
        if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order not found.');
        const isOwner = order.userId === user.id;
        const isAssignedStaff = user.staffCanteens.some((assignment) => assignment.canteenId === order.canteenId);
        const isAdmin = ['ADMIN', 'SUPER_ADMIN'].includes(user.role);
        if (!isOwner && !isAssignedStaff && !isAdmin) {
          throw new HttpError(403, 'FORBIDDEN', 'You cannot subscribe to this order.');
        }
        await socket.join(`order:${order.id}`);
        if (typeof callback === 'function') callback({ success: true });
      } catch (error) {
        if (typeof callback === 'function') {
          callback({ success: false, message: error.message });
        }
      }
    });
  });
  return io;
}

export function publishOrderUpdate(event) {
  if (!io) return;
  const rooms = [
    `order:${event.orderId}`,
    `user:${event.userId}`,
    `canteen:${event.canteenId}`,
    'admin:orders',
  ];
  io.to(rooms).emit('order:update', {
    orderId: event.orderId,
    orderNumber: event.orderNumber,
    status: event.status,
    updatedAt: event.updatedAt,
  });
}
