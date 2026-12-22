import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth.js';
import { prisma } from '../db.js';

export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

notificationsRouter.get('/', async (request, response) => {
  const query = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(30),
    unreadOnly: z.enum(['true', 'false']).default('false'),
  }).parse(request.query);
  const where = {
    userId: request.userId,
    ...(query.unreadOnly === 'true' ? { readAt: null } : {}),
  };
  const [total, notifications] = await prisma.$transaction([
    prisma.notification.count({ where }),
    prisma.notification.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
  ]);
  return response.json({
    success: true,
    notifications,
    pagination: { page: query.page, limit: query.limit, total, pages: Math.ceil(total / query.limit) },
  });
});

notificationsRouter.patch('/:notificationId/read', async (request, response) => {
  const { notificationId } = z.object({ notificationId: z.string().uuid() }).parse(request.params);
  const updated = await prisma.notification.updateMany({
    where: { id: notificationId, userId: request.userId, readAt: null },
    data: { readAt: new Date() },
  });
  return response.json({ success: true, markedRead: updated.count > 0 });
});

notificationsRouter.post('/devices', async (request, response) => {
  const input = z.object({
    token: z.string().trim().min(20).max(4096),
    platform: z.enum(['android', 'ios', 'web']),
  }).parse(request.body);
  const device = await prisma.deviceToken.upsert({
    where: { token: input.token },
    create: { userId: request.userId, ...input },
    update: { userId: request.userId, platform: input.platform },
    select: { id: true, platform: true, createdAt: true },
  });
  return response.status(201).json({ success: true, device });
});

notificationsRouter.delete('/devices', async (request, response) => {
  const { token } = z.object({ token: z.string().min(20).max(4096) }).parse(request.body);
  await prisma.deviceToken.deleteMany({ where: { userId: request.userId, token } });
  return response.status(204).end();
});
