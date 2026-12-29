import express from "express";
import cors from "cors";
import helmet from "helmet";
import pinoHttp from "pino-http";
import swaggerUi from "swagger-ui-express";
import { rateLimit } from "express-rate-limit";
import { config } from "./config.js";
import { prisma } from "./db.js";
import { logger } from "./logger.js";
import { HttpError, errorHandler } from "./errors.js";
import { authRouter } from "./routes/auth.js";
import { canteensRouter } from "./routes/canteens.js";
import { usersRouter } from "./routes/users.js";
import { ordersRouter } from "./routes/orders.js";
import { cartRouter } from "./routes/cart.js";
import { staffRouter } from "./routes/staff.js";
import { adminRouter } from "./routes/admin.js";
import { paymentsRouter } from "./routes/payments.js";
import { notificationsRouter } from "./routes/notifications.js";
import { openApiDocument } from "./openapi.js";
import { passwordResetPageHtml } from "./password_reset_page.js";

export const app = express();

app.disable("x-powered-by");
app.set("trust proxy", config.TRUST_PROXY_HOPS);
app.use(pinoHttp({ logger }));
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:"],
      },
    },
  }),
);
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || config.corsOrigins.includes(origin))
        return callback(null, true);
      return callback(
        new HttpError(
          403,
          "ORIGIN_NOT_ALLOWED",
          "This app origin is not allowed.",
        ),
      );
    },
  }),
);
app.use(
  "/api/v1/payments/razorpay/webhook",
  express.raw({
    type: "application/json",
    limit: "64kb",
  }),
);
app.use(express.json({ limit: "32kb" }));

app.get("/health", (_request, response) => response.json({ status: "ok" }));
app.get("/ready", async (_request, response) => {
  await prisma.$queryRaw`SELECT 1`;
  return response.json({ status: "ready" });
});
app.get("/openapi.json", (_request, response) =>
  response.json(openApiDocument),
);
app.get("/reset-password", (_request, response) =>
  response
    .type("html")
    .set({
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow",
    })
    .send(passwordResetPageHtml),
);
app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(openApiDocument));

const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many attempts. Try again shortly.",
    errors: [],
    error: {
      code: "RATE_LIMITED",
      message: "Too many attempts. Try again shortly.",
    },
  },
});

app.use("/api/v1/auth", authRateLimit, authRouter);
app.use("/api/v1/canteens", canteensRouter);
app.use("/api/v1/users", usersRouter);
app.use("/api/v1/orders", ordersRouter);
app.use("/api/v1/cart", cartRouter);
app.use("/api/v1/staff", staffRouter);
app.use("/api/v1/admin", adminRouter);
app.use("/api/v1/payments", paymentsRouter);
app.use("/api/v1/notifications", notificationsRouter);
app.use((_request, _response, next) =>
  next(new HttpError(404, "NOT_FOUND", "Endpoint not found.")),
);
app.use(errorHandler);
