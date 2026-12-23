import "dotenv/config";
import { z } from "zod";

const configSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  OWNER_BOOTSTRAP_KEY: z.string().min(32).optional(),
  CORS_ORIGINS: z
    .string()
    .default("http://localhost:3000,http://localhost:5173"),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  CLOUDINARY_CLOUD_NAME: z.string().optional(),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  MAIL_FROM: z.string().email().optional(),
  APP_RESET_URL: z.string().url().optional(),
  API_PUBLIC_URL: z.string().url().optional(),
  RENDER_EXTERNAL_URL: z.string().url().optional(),
  FCM_PROJECT_ID: z.string().optional(),
  FCM_CLIENT_EMAIL: z.string().email().optional(),
  FCM_PRIVATE_KEY: z.string().optional(),
});

const result = configSchema.safeParse(process.env);
if (!result.success) {
  console.error("Invalid server configuration:", result.error.issues);
  process.exit(1);
}

export const config = {
  ...result.data,
  API_PUBLIC_URL: result.data.API_PUBLIC_URL ?? result.data.RENDER_EXTERNAL_URL,
  corsOrigins: result.data.CORS_ORIGINS.split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
};

if (Boolean(config.RAZORPAY_KEY_ID) !== Boolean(config.RAZORPAY_KEY_SECRET)) {
  console.error(
    "RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be configured together.",
  );
  process.exit(1);
}

if (
  [config.FCM_PROJECT_ID, config.FCM_CLIENT_EMAIL, config.FCM_PRIVATE_KEY].some(
    Boolean,
  ) &&
  ![
    config.FCM_PROJECT_ID,
    config.FCM_CLIENT_EMAIL,
    config.FCM_PRIVATE_KEY,
  ].every(Boolean)
) {
  console.error(
    "FCM_PROJECT_ID, FCM_CLIENT_EMAIL, and FCM_PRIVATE_KEY must be configured together.",
  );
  process.exit(1);
}

if (
  config.NODE_ENV === "production" &&
  !config.API_PUBLIC_URL?.startsWith("https://")
) {
  console.error(
    "API_PUBLIC_URL or RENDER_EXTERNAL_URL must use HTTPS in production.",
  );
  process.exit(1);
}
