import { GoogleAuth } from 'google-auth-library';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { logger } from '../logger.js';

let authClient;

export async function deliverPushNotification(userId, notification) {
  if (!config.FCM_PROJECT_ID || !config.FCM_CLIENT_EMAIL || !config.FCM_PRIVATE_KEY) return;
  const devices = await prisma.deviceToken.findMany({
    where: { userId, platform: { in: ['android', 'ios', 'web'] } },
    select: { id: true, token: true },
  });
  if (!devices.length) return;
  authClient ??= new GoogleAuth({
    credentials: {
      client_email: config.FCM_CLIENT_EMAIL,
      private_key: config.FCM_PRIVATE_KEY.replaceAll('\\n', '\n'),
    },
    scopes: ['https://www.googleapis.com/auth/firebase.messaging'],
  });
  const client = await authClient.getClient();
  const accessToken = await client.getAccessToken();
  if (!accessToken.token) throw new Error('Google credentials did not return an FCM access token.');

  await Promise.all(devices.map(async (device) => {
    const result = await fetch(
      `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(config.FCM_PROJECT_ID)}/messages:send`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            token: device.token,
            notification: { title: notification.title, body: notification.body },
            data: {
              type: notification.type,
              orderId: notification.orderId ?? '',
            },
          },
        }),
      },
    );
    if (result.status === 404 || result.status === 400) {
      await prisma.deviceToken.deleteMany({ where: { id: device.id } });
    }
    if (!result.ok) {
      const details = await result.text();
      logger.warn({
        userId,
        deviceId: device.id,
        status: result.status,
        response: details.slice(0, 500),
      }, 'FCM delivery failed');
    }
  }));
}

export function queuePushNotification(userId, notification) {
  void deliverPushNotification(userId, notification).catch((error) => {
    logger.error({ err: error, userId, type: notification.type }, 'Could not deliver push notification');
  });
}
