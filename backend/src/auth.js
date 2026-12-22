import { createHash, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { prisma } from './db.js';
import { HttpError } from './errors.js';

const ACCESS_TOKEN_TTL = '15m';
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export const hashToken = (token) =>
  createHash('sha256').update(token).digest('hex');

export async function createTokenPair(user, transaction = prisma) {
  const accessToken = jwt.sign(
    { email: user.email, role: user.role, ver: user.tokenVersion },
    config.JWT_SECRET,
    {
      subject: user.id,
      expiresIn: ACCESS_TOKEN_TTL,
      issuer: 'campusbite-api',
      audience: 'campusbite-app',
    },
  );
  const refreshToken = randomBytes(48).toString('base64url');
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);
  await transaction.refreshToken.create({
    data: { userId: user.id, tokenHash: hashToken(refreshToken), expiresAt },
  });
  return { accessToken, refreshToken, expiresAt };
}

export async function requireAuth(request, _response, next) {
  const [scheme, token, extra] = (request.get('authorization') ?? '').split(' ');
  if (scheme !== 'Bearer' || !token || extra) {
    return next(new HttpError(401, 'UNAUTHORIZED', 'Sign in to continue.'));
  }

  try {
    const payload = jwt.verify(token, config.JWT_SECRET, {
      issuer: 'campusbite-api',
      audience: 'campusbite-app',
      algorithms: ['HS256'],
    });
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, role: true, isActive: true, tokenVersion: true },
    });
    if (!user || !user.isActive || user.tokenVersion !== payload.ver) {
      throw new HttpError(401, 'INVALID_TOKEN', 'Your session has expired. Sign in again.');
    }
    request.userId = user.id;
    request.userRole = user.role;
    return next();
  } catch (error) {
    if (error instanceof HttpError) return next(error);
    return next(new HttpError(401, 'INVALID_TOKEN', 'Your session has expired. Sign in again.'));
  }
}

export function requireRoles(...roles) {
  return (request, _response, next) => {
    if (!request.userRole || !roles.includes(request.userRole)) {
      return next(new HttpError(403, 'FORBIDDEN', 'You do not have permission for this action.'));
    }
    return next();
  };
}

export async function requireCanteenAccess(request, canteenId) {
  if (['SUPER_ADMIN', 'ADMIN'].includes(request.userRole)) return;
  if (request.userRole !== 'CANTEEN_STAFF') {
    throw new HttpError(403, 'FORBIDDEN', 'Canteen staff access is required.');
  }
  const assignment = await prisma.canteenStaff.findUnique({
    where: { userId_canteenId: { userId: request.userId, canteenId } },
    select: { userId: true },
  });
  if (!assignment) {
    throw new HttpError(403, 'CANTEEN_ACCESS_DENIED', 'You are not assigned to this canteen.');
  }
}
