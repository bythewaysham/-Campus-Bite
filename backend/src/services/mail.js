import nodemailer from 'nodemailer';
import { config } from '../config.js';

let transporter;

export async function sendPasswordResetEmail(email, rawToken) {
  if (!config.SMTP_HOST || !config.SMTP_USER || !config.SMTP_PASSWORD || !config.MAIL_FROM || !config.APP_RESET_URL) {
    return false;
  }

  transporter ??= nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_PORT === 465,
    auth: { user: config.SMTP_USER, pass: config.SMTP_PASSWORD },
  });
  const resetUrl = new URL(config.APP_RESET_URL);
  resetUrl.hash = `token=${encodeURIComponent(rawToken)}`;
  await transporter.sendMail({
    from: config.MAIL_FROM,
    to: email,
    subject: 'Reset your CampusBite password',
    text: `Use this one-time link to reset your password. It expires in 30 minutes:\n${resetUrl}\n\nIf you did not request this, ignore this email.`,
  });
  return true;
}
