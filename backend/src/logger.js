import pino from "pino";
import { config } from "./config.js";

export const logger = pino({
  level: config.NODE_ENV === "production" ? "info" : "debug",
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "req.headers.x-owner-bootstrap-key",
      "password",
      "passwordHash",
      "refreshToken",
      "token",
      "RAZORPAY_KEY_SECRET",
    ],
    censor: "[REDACTED]",
  },
});
