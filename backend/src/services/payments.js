import { createHmac, timingSafeEqual } from 'node:crypto';
import Razorpay from 'razorpay';
import { config } from '../config.js';
import { HttpError } from '../errors.js';

let client;

export function getRazorpayClient() {
  if (!config.RAZORPAY_KEY_ID || !config.RAZORPAY_KEY_SECRET) {
    throw new HttpError(503, 'PAYMENTS_UNAVAILABLE', 'Online payments are not configured on this server.');
  }
  client ??= new Razorpay({
    key_id: config.RAZORPAY_KEY_ID,
    key_secret: config.RAZORPAY_KEY_SECRET,
  });
  return client;
}

export function verifyHmacSignature(payload, signature, secret) {
  if (typeof signature !== 'string' || !/^[a-f\d]{64}$/i.test(signature)) return false;
  const expected = createHmac('sha256', secret).update(payload).digest();
  const supplied = Buffer.from(signature, 'hex');
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export function verifyCheckoutSignature(orderId, paymentId, signature) {
  if (!config.RAZORPAY_KEY_SECRET) return false;
  return verifyHmacSignature(
    `${orderId}|${paymentId}`,
    signature,
    config.RAZORPAY_KEY_SECRET,
  );
}

export function verifyWebhookSignature(rawBody, signature) {
  if (!config.RAZORPAY_WEBHOOK_SECRET) return false;
  return verifyHmacSignature(rawBody, signature, config.RAZORPAY_WEBHOOK_SECRET);
}
