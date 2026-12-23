import { Router } from "express";
import Razorpay from "razorpay";
import { Prisma } from "@prisma/client";
import multer from "multer";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { requireAuth, requireRoles, requireCanteenAccess } from "../auth.js";
import { prisma } from "../db.js";
import { HttpError } from "../errors.js";
import { transitionOrder } from "../services/order-workflow.js";
import { uploadImage } from "../services/images.js";
import { config } from "../config.js";

export const adminRouter = Router();
const router = adminRouter;
const adminOnly = [requireAuth, requireRoles("ADMIN", "SUPER_ADMIN")];
const superAdminOnly = [requireAuth, requireRoles("SUPER_ADMIN")];
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter(_request, file, callback) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)) {
      return callback(
        new HttpError(
          400,
          "INVALID_IMAGE_TYPE",
          "Upload a JPEG, PNG, or WebP image.",
        ),
      );
    }
    return callback(null, true);
  },
});
const slugify = (value) =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
const pageSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
const staffAccountSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z
    .string()
    .trim()
    .email()
    .max(254)
    .transform((email) => email.toLowerCase()),
  password: z.string().min(8).max(72),
  canteenId: z.string().uuid(),
});

async function audit(actorId, action, entityType, entityId, metadata = {}) {
  await prisma.adminLog.create({
    data: {
      actorId,
      action,
      entityType,
      entityId: String(entityId ?? ""),
      metadata,
    },
  });
}

async function getCanteen(canteenId, actor) {
  await requireCanteenAccess(actor, canteenId);
  const canteen = await prisma.canteen.findUnique({ where: { id: canteenId } });
  if (!canteen)
    throw new HttpError(404, "CANTEEN_NOT_FOUND", "Canteen not found.");
  return canteen;
}

const productInput = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(240).default(""),
  price: z.number().positive().max(100_000),
  category: z.string().trim().min(1).max(60),
  prepMinutes: z.number().int().min(1).max(240).default(10),
  stockQuantity: z.number().int().min(0).nullable().optional(),
  isAvailable: z.boolean().default(true),
  isPopular: z.boolean().default(false),
});

router.get("/products", adminOnly, async (request, response) => {
  const query = pageSchema
    .extend({
      canteenId: z.string().uuid(),
      category: z.string().trim().max(60).optional(),
      q: z.string().trim().max(100).optional(),
      sort: z
        .enum(["name", "price_asc", "price_desc", "popular"])
        .default("name"),
    })
    .parse(request.query);
  const canteen = await getCanteen(query.canteenId, request);
  const where = {
    canteenId: canteen.id,
    archivedAt: null,
    ...(query.category
      ? { category: { equals: query.category, mode: "insensitive" } }
      : {}),
    ...(query.q ? { name: { contains: query.q, mode: "insensitive" } } : {}),
  };
  const orderBy = {
    name: { name: "asc" },
    price_asc: { pricePaise: "asc" },
    price_desc: { pricePaise: "desc" },
    popular: [{ isPopular: "desc" }, { name: "asc" }],
  }[query.sort];
  const [total, products] = await prisma.$transaction([
    prisma.menuItem.count({ where }),
    prisma.menuItem.findMany({
      where,
      orderBy,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
  ]);
  return response.json({
    success: true,
    products: products.map((product) => ({
      ...product,
      price: product.pricePaise / 100,
    })),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      pages: Math.ceil(total / query.limit),
    },
  });
});

router.post("/products", adminOnly, async (request, response) => {
  const input = productInput.parse(request.body);
  const { canteenId } = z
    .object({ canteenId: z.string().uuid() })
    .parse(request.query);
  const canteen = await getCanteen(canteenId, request);
  const categorySlug = slugify(input.category);
  const result = await prisma.$transaction(async (transaction) => {
    const category = await transaction.category.upsert({
      where: { canteenId_slug: { canteenId, slug: categorySlug } },
      create: { canteenId, name: input.category, slug: categorySlug },
      update: { name: input.category, isActive: true },
    });
    const product = await transaction.menuItem.create({
      data: {
        canteenId,
        categoryId: category.id,
        slug: slugify(input.name),
        name: input.name,
        description: input.description,
        pricePaise: Math.round(input.price * 100),
        category: input.category,
        prepMinutes: input.prepMinutes,
        stockQuantity: input.stockQuantity,
        isAvailable: input.isAvailable,
        isPopular: input.isPopular,
      },
    });
    await transaction.adminLog.create({
      data: {
        actorId: request.userId,
        action: "PRODUCT_CREATED",
        entityType: "menu_item",
        entityId: product.id,
        metadata: { canteen: canteen.slug, name: product.name },
      },
    });
    return product;
  });
  return response.status(201).json({ success: true, product: result });
});

router.patch("/products/:productId", adminOnly, async (request, response) => {
  const { productId } = z
    .object({ productId: z.string().uuid() })
    .parse(request.params);
  const input = productInput
    .partial()
    .refine((value) => Object.keys(value).length > 0)
    .parse(request.body);
  const existing = await prisma.menuItem.findUnique({
    where: { id: productId },
  });
  if (!existing || existing.archivedAt)
    throw new HttpError(404, "PRODUCT_NOT_FOUND", "Product not found.");
  await getCanteen(existing.canteenId, request);
  const data = {
    ...(input.name !== undefined
      ? { name: input.name, slug: slugify(input.name) }
      : {}),
    ...(input.description !== undefined
      ? { description: input.description }
      : {}),
    ...(input.price !== undefined
      ? { pricePaise: Math.round(input.price * 100) }
      : {}),
    ...(input.prepMinutes !== undefined
      ? { prepMinutes: input.prepMinutes }
      : {}),
    ...(input.stockQuantity !== undefined
      ? { stockQuantity: input.stockQuantity }
      : {}),
    ...(input.isAvailable !== undefined
      ? { isAvailable: input.isAvailable }
      : {}),
    ...(input.isPopular !== undefined ? { isPopular: input.isPopular } : {}),
    updatedAt: new Date(),
  };
  if (input.category !== undefined) {
    const category = await prisma.category.upsert({
      where: {
        canteenId_slug: {
          canteenId: existing.canteenId,
          slug: slugify(input.category),
        },
      },
      create: {
        canteenId: existing.canteenId,
        name: input.category,
        slug: slugify(input.category),
      },
      update: { name: input.category, isActive: true },
    });
    data.category = input.category;
    data.categoryId = category.id;
  }
  const product = await prisma.menuItem.update({
    where: { id: productId },
    data,
  });
  await audit(request.userId, "PRODUCT_UPDATED", "menu_item", productId, input);
  return response.json({ success: true, product });
});

router.delete("/products/:productId", adminOnly, async (request, response) => {
  const { productId } = z
    .object({ productId: z.string().uuid() })
    .parse(request.params);
  const product = await prisma.menuItem.findUnique({
    where: { id: productId },
  });
  if (!product || product.archivedAt)
    throw new HttpError(404, "PRODUCT_NOT_FOUND", "Product not found.");
  await getCanteen(product.canteenId, request);
  await prisma.menuItem.update({
    where: { id: productId },
    data: { archivedAt: new Date(), isAvailable: false, updatedAt: new Date() },
  });
  await audit(request.userId, "PRODUCT_ARCHIVED", "menu_item", productId);
  return response.status(204).end();
});

router.post(
  "/products/:productId/image",
  adminOnly,
  upload.single("image"),
  async (request, response) => {
    const { productId } = z
      .object({ productId: z.string().uuid() })
      .parse(request.params);
    const product = await prisma.menuItem.findUnique({
      where: { id: productId },
    });
    if (!product || product.archivedAt)
      throw new HttpError(404, "PRODUCT_NOT_FOUND", "Product not found.");
    await getCanteen(product.canteenId, request);
    if (!request.file)
      throw new HttpError(400, "IMAGE_REQUIRED", "Choose an image to upload.");
    const image = await uploadImage(
      request.file,
      `campusbite/products/${product.canteenId}`,
    );
    const updated = await prisma.menuItem.update({
      where: { id: productId },
      data: { imageUrl: image.url, updatedAt: new Date() },
    });
    await audit(
      request.userId,
      "PRODUCT_IMAGE_UPDATED",
      "menu_item",
      productId,
    );
    return response.json({ success: true, product: updated });
  },
);

router.get(
  "/canteens/:canteenId/categories",
  adminOnly,
  async (request, response) => {
    const { canteenId } = z
      .object({ canteenId: z.string().uuid() })
      .parse(request.params);
    await getCanteen(canteenId, request);
    const categories = await prisma.category.findMany({
      where: { canteenId },
      include: { _count: { select: { products: true } } },
      orderBy: { name: "asc" },
    });
    return response.json({ success: true, categories });
  },
);

router.post(
  "/canteens/:canteenId/categories",
  adminOnly,
  async (request, response) => {
    const { canteenId } = z
      .object({ canteenId: z.string().uuid() })
      .parse(request.params);
    const { name } = z
      .object({ name: z.string().trim().min(1).max(60) })
      .parse(request.body);
    await getCanteen(canteenId, request);
    const category = await prisma.category.create({
      data: { canteenId, name, slug: slugify(name) },
    });
    await audit(request.userId, "CATEGORY_CREATED", "category", category.id);
    return response.status(201).json({ success: true, category });
  },
);

router.patch(
  "/categories/:categoryId",
  adminOnly,
  async (request, response) => {
    const { categoryId } = z
      .object({ categoryId: z.string().uuid() })
      .parse(request.params);
    const input = z
      .object({
        name: z.string().trim().min(1).max(60).optional(),
        isActive: z.boolean().optional(),
      })
      .refine((value) => Object.keys(value).length > 0)
      .parse(request.body);
    const existing = await prisma.category.findUnique({
      where: { id: categoryId },
    });
    if (!existing)
      throw new HttpError(404, "CATEGORY_NOT_FOUND", "Category not found.");
    await getCanteen(existing.canteenId, request);
    const category = await prisma.category.update({
      where: { id: categoryId },
      data: {
        ...input,
        ...(input.name ? { slug: slugify(input.name) } : {}),
      },
    });
    await audit(
      request.userId,
      "CATEGORY_UPDATED",
      "category",
      categoryId,
      input,
    );
    return response.json({ success: true, category });
  },
);

router.get(
  "/canteens/:canteenId/pickup-slots",
  adminOnly,
  async (request, response) => {
    const { canteenId } = z
      .object({ canteenId: z.string().uuid() })
      .parse(request.params);
    await getCanteen(canteenId, request);
    const slots = await prisma.pickupSlot.findMany({
      where: { canteenId, startsAt: { gte: new Date() } },
      orderBy: { startsAt: "asc" },
      take: 200,
    });
    return response.json({ success: true, slots });
  },
);

router.post(
  "/canteens/:canteenId/pickup-slots",
  adminOnly,
  async (request, response) => {
    const { canteenId } = z
      .object({ canteenId: z.string().uuid() })
      .parse(request.params);
    const input = z
      .object({
        startsAt: z.string().datetime({ offset: true }),
        endsAt: z.string().datetime({ offset: true }),
        capacity: z.number().int().min(1).max(500),
      })
      .parse(request.body);
    await getCanteen(canteenId, request);
    if (
      new Date(input.startsAt) <= new Date() ||
      new Date(input.endsAt) <= new Date(input.startsAt)
    ) {
      throw new HttpError(
        400,
        "INVALID_PICKUP_SLOT",
        "Pickup slots must have future start and end times.",
      );
    }
    const slot = await prisma.pickupSlot.create({
      data: {
        canteenId,
        startsAt: new Date(input.startsAt),
        endsAt: new Date(input.endsAt),
        capacity: input.capacity,
      },
    });
    await audit(request.userId, "PICKUP_SLOT_CREATED", "pickup_slot", slot.id);
    return response.status(201).json({ success: true, slot });
  },
);

router.patch("/pickup-slots/:slotId", adminOnly, async (request, response) => {
  const { slotId } = z
    .object({ slotId: z.string().uuid() })
    .parse(request.params);
  const input = z
    .object({
      isOpen: z.boolean().optional(),
      capacity: z.number().int().min(1).max(500).optional(),
    })
    .refine((value) => Object.keys(value).length > 0)
    .parse(request.body);
  const slot = await prisma.pickupSlot.findUnique({ where: { id: slotId } });
  if (!slot)
    throw new HttpError(404, "PICKUP_SLOT_NOT_FOUND", "Pickup slot not found.");
  await getCanteen(slot.canteenId, request);
  if (input.capacity !== undefined && input.capacity < slot.booked) {
    throw new HttpError(
      409,
      "CAPACITY_BELOW_BOOKED",
      "Capacity cannot be lower than existing bookings.",
    );
  }
  const updated = await prisma.pickupSlot.update({
    where: { id: slotId },
    data: input,
  });
  await audit(
    request.userId,
    "PICKUP_SLOT_UPDATED",
    "pickup_slot",
    slotId,
    input,
  );
  return response.json({ success: true, slot: updated });
});

router.patch(
  "/canteens/:canteenId/hours",
  adminOnly,
  async (request, response) => {
    const { canteenId } = z
      .object({ canteenId: z.string().uuid() })
      .parse(request.params);
    const input = z
      .object({
        opensAt: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
        closesAt: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
      })
      .parse(request.body);
    await getCanteen(canteenId, request);
    const canteen = await prisma.canteen.update({
      where: { id: canteenId },
      data: input,
    });
    await audit(
      request.userId,
      "CANTEEN_HOURS_UPDATED",
      "canteen",
      canteenId,
      input,
    );
    return response.json({ success: true, canteen });
  },
);

router.get("/orders", adminOnly, async (request, response) => {
  const query = pageSchema
    .extend({
      canteenId: z.string().uuid().optional(),
      status: z.string().max(24).optional(),
    })
    .parse(request.query);
  if (query.canteenId) await getCanteen(query.canteenId, request);
  const where = {
    ...(query.canteenId ? { canteenId: query.canteenId } : {}),
    ...(query.status ? { status: query.status } : {}),
  };
  const [total, orders] = await prisma.$transaction([
    prisma.campusOrder.count({ where }),
    prisma.campusOrder.findMany({
      where,
      include: {
        canteen: { select: { name: true } },
        user: { select: { id: true, name: true, email: true, phone: true } },
        items: true,
      },
      orderBy: { createdAt: "desc" },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
  ]);
  return response.json({
    success: true,
    orders,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      pages: Math.ceil(total / query.limit),
    },
  });
});

router.patch(
  "/orders/:orderId/status",
  adminOnly,
  async (request, response) => {
    const { orderId } = z
      .object({ orderId: z.string().uuid() })
      .parse(request.params);
    const input = z
      .object({
        status: z.enum([
          "accepted",
          "confirmed",
          "preparing",
          "ready",
          "completed",
          "rejected",
        ]),
        reason: z.string().trim().max(240).optional(),
      })
      .parse(request.body);
    const order = await transitionOrder(
      orderId,
      { id: request.userId, role: request.userRole },
      input.status,
      input.reason,
    );
    return response.json({ success: true, order });
  },
);

router.get("/dashboard", adminOnly, async (request, response) => {
  const { canteenId } = z
    .object({ canteenId: z.string().uuid().optional() })
    .parse(request.query);
  if (canteenId) await getCanteen(canteenId, request);
  const where = {
    ...(canteenId ? { canteenId } : {}),
    createdAt: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) },
  };
  const [byStatus, sales] = await Promise.all([
    prisma.campusOrder.groupBy({
      by: ["status"],
      where: canteenId ? { canteenId } : {},
      _count: { _all: true },
    }),
    prisma.campusOrder.aggregate({
      where: { ...where, status: { in: ["ready", "completed"] } },
      _sum: { totalPaise: true },
      _count: { _all: true },
    }),
  ]);
  const canteenFilter = canteenId
    ? Prisma.sql`AND canteen_id = ${canteenId}::uuid`
    : Prisma.empty;
  const dailySales = await prisma.$queryRaw(Prisma.sql`
    SELECT date_trunc('day', created_at)::date AS day,
           count(*)::int AS orders,
           coalesce(sum(total_paise), 0)::bigint AS revenue_paise
    FROM orders
    WHERE created_at >= now() - interval '30 days'
      AND status IN ('ready', 'completed')
      ${canteenFilter}
    GROUP BY date_trunc('day', created_at)
    ORDER BY day
  `);
  const [weeklySales, monthlySales] = await Promise.all([
    prisma.$queryRaw(Prisma.sql`
      SELECT date_trunc('week', created_at)::date AS period,
             count(*)::int AS orders,
             coalesce(sum(total_paise), 0)::bigint AS revenue_paise
      FROM orders
      WHERE created_at >= now() - interval '12 weeks'
        AND status = 'completed' ${canteenFilter}
      GROUP BY date_trunc('week', created_at)
      ORDER BY period
    `),
    prisma.$queryRaw(Prisma.sql`
      SELECT date_trunc('month', created_at)::date AS period,
             count(*)::int AS orders,
             coalesce(sum(total_paise), 0)::bigint AS revenue_paise
      FROM orders
      WHERE created_at >= now() - interval '12 months'
        AND status = 'completed' ${canteenFilter}
      GROUP BY date_trunc('month', created_at)
      ORDER BY period
    `),
  ]);
  const formatSales = (rows) =>
    rows.map((row) => ({
      period: row.period,
      orders: row.orders,
      revenue: Number(row.revenue_paise) / 100,
    }));
  return response.json({
    success: true,
    dashboard: {
      ordersByStatus: Object.fromEntries(
        byStatus.map((row) => [row.status, row._count._all]),
      ),
      last30Days: {
        completedOrders: sales._count._all,
        revenue: Number(sales._sum.totalPaise ?? 0) / 100,
      },
      dailySales: dailySales.map((row) => ({
        day: row.day,
        orders: row.orders,
        revenue: Number(row.revenue_paise) / 100,
      })),
      weeklySales: formatSales(weeklySales),
      monthlySales: formatSales(monthlySales),
    },
  });
});

router.post("/staff", superAdminOnly, async (request, response) => {
  const input = staffAccountSchema.parse(request.body);
  const [canteen, existingUser] = await Promise.all([
    prisma.canteen.findUnique({
      where: { id: input.canteenId },
      select: { id: true, name: true, campusId: true, isActive: true },
    }),
    prisma.user.findFirst({
      where: { email: input.email },
      select: { id: true },
    }),
  ]);
  if (!canteen || !canteen.isActive) {
    throw new HttpError(404, "CANTEEN_NOT_FOUND", "Choose an active canteen.");
  }
  if (existingUser) {
    throw new HttpError(
      409,
      "EMAIL_IN_USE",
      "An account with this email already exists.",
    );
  }

  const passwordHash = await bcrypt.hash(input.password, 12);
  try {
    const user = await prisma.$transaction(async (transaction) => {
      const created = await transaction.user.create({
        data: {
          name: input.name,
          email: input.email,
          campusId: canteen.campusId,
          passwordHash,
          role: "CANTEEN_STAFF",
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          isActive: true,
        },
      });
      await transaction.canteenStaff.create({
        data: { userId: created.id, canteenId: canteen.id },
      });
      await transaction.adminLog.create({
        data: {
          actorId: request.userId,
          action: "CANTEEN_STAFF_CREATED",
          entityType: "user",
          entityId: created.id,
          metadata: { canteenId: canteen.id },
        },
      });
      return created;
    });
    return response.status(201).json({
      success: true,
      message: "Seller account created and assigned to the canteen.",
      user,
      canteen: { id: canteen.id, name: canteen.name },
    });
  } catch (error) {
    if (error?.code === "P2002" || error?.code === "23505") {
      throw new HttpError(
        409,
        "EMAIL_IN_USE",
        "An account with this email already exists.",
      );
    }
    throw error;
  }
});

router.get("/staff", superAdminOnly, async (_request, response) => {
  const users = await prisma.user.findMany({
    where: { role: "CANTEEN_STAFF", deletedAt: null },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
      staffCanteens: {
        select: { canteen: { select: { id: true, name: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
    orderBy: { createdAt: "desc" },
  });
  return response.json({
    success: true,
    staff: users.map(({ staffCanteens, ...user }) => ({
      ...user,
      canteens: staffCanteens.map(({ canteen }) => canteen),
    })),
  });
});

router.post(
  "/canteens/:canteenId/staff",
  superAdminOnly,
  async (request, response) => {
    const { canteenId } = z
      .object({ canteenId: z.string().uuid() })
      .parse(request.params);
    const { email } = z
      .object({ email: z.string().trim().email().max(254) })
      .parse(request.body);
    const [canteen, user] = await Promise.all([
      prisma.canteen.findUnique({
        where: { id: canteenId },
        select: { id: true },
      }),
      prisma.user.findFirst({
        where: { email: email.toLowerCase(), isActive: true },
        select: { id: true, role: true },
      }),
    ]);
    if (!canteen)
      throw new HttpError(404, "CANTEEN_NOT_FOUND", "Canteen not found.");
    if (!user)
      throw new HttpError(
        404,
        "USER_NOT_FOUND",
        "Create the staff account before assigning a canteen.",
      );
    if (user.role === "SUPER_ADMIN")
      throw new HttpError(
        400,
        "INVALID_STAFF_ROLE",
        "Super administrators cannot be canteen staff.",
      );
    await prisma.$transaction(async (transaction) => {
      await transaction.canteenStaff.upsert({
        where: { userId_canteenId: { userId: user.id, canteenId } },
        create: { userId: user.id, canteenId },
        update: {},
      });
      await transaction.user.update({
        where: { id: user.id },
        data: { role: "CANTEEN_STAFF", tokenVersion: { increment: 1 } },
      });
      await transaction.adminLog.create({
        data: {
          actorId: request.userId,
          action: "CANTEEN_STAFF_ASSIGNED",
          entityType: "user",
          entityId: user.id,
          metadata: { canteenId },
        },
      });
    });
    return response
      .status(201)
      .json({ success: true, message: "Staff assigned to canteen." });
  },
);

router.delete(
  "/canteens/:canteenId/staff/:userId",
  superAdminOnly,
  async (request, response) => {
    const { canteenId, userId } = z
      .object({
        canteenId: z.string().uuid(),
        userId: z.string().uuid(),
      })
      .parse(request.params);
    await prisma.$transaction(async (transaction) => {
      await transaction.canteenStaff.deleteMany({
        where: { canteenId, userId },
      });
      const remaining = await transaction.canteenStaff.count({
        where: { userId },
      });
      if (!remaining) {
        await transaction.user.updateMany({
          where: { id: userId, role: "CANTEEN_STAFF" },
          data: { role: "STUDENT", tokenVersion: { increment: 1 } },
        });
      }
      await transaction.adminLog.create({
        data: {
          actorId: request.userId,
          action: "CANTEEN_STAFF_REMOVED",
          entityType: "user",
          entityId: userId,
          metadata: { canteenId },
        },
      });
    });
    return response.status(204).end();
  },
);

router.patch(
  "/users/:userId/role",
  superAdminOnly,
  async (request, response) => {
    const { userId } = z
      .object({ userId: z.string().uuid() })
      .parse(request.params);
    const { role } = z
      .object({ role: z.enum(["STUDENT", "ADMIN", "CANTEEN_STAFF"]) })
      .parse(request.body);
    if (userId === request.userId && role !== "SUPER_ADMIN") {
      throw new HttpError(
        400,
        "CANNOT_CHANGE_OWN_ROLE",
        "Do not change your own administrator role.",
      );
    }
    const user = await prisma.user.update({
      where: { id: userId },
      data: { role, tokenVersion: { increment: 1 } },
      select: { id: true, email: true, role: true },
    });
    await audit(request.userId, "USER_ROLE_CHANGED", "user", userId, { role });
    return response.json({ success: true, user });
  },
);

router.get("/users", superAdminOnly, async (request, response) => {
  const query = pageSchema
    .extend({
      q: z.string().trim().max(100).optional(),
      role: z
        .enum(["STUDENT", "CANTEEN_STAFF", "ADMIN", "SUPER_ADMIN"])
        .optional(),
    })
    .parse(request.query);
  const where = {
    deletedAt: null,
    ...(query.role ? { role: query.role } : {}),
    ...(query.q
      ? {
          OR: [
            { name: { contains: query.q, mode: "insensitive" } },
            { email: { contains: query.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const [total, users] = await prisma.$transaction([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
  ]);
  return response.json({
    success: true,
    users,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      pages: Math.ceil(total / query.limit),
    },
  });
});

router.patch(
  "/users/:userId/active",
  superAdminOnly,
  async (request, response) => {
    const { userId } = z
      .object({ userId: z.string().uuid() })
      .parse(request.params);
    const { isActive } = z
      .object({ isActive: z.boolean() })
      .parse(request.body);
    if (userId === request.userId && !isActive) {
      throw new HttpError(
        400,
        "CANNOT_DEACTIVATE_SELF",
        "Do not deactivate your own account.",
      );
    }
    const user = await prisma.user.update({
      where: { id: userId },
      data: { isActive, tokenVersion: { increment: 1 } },
      select: { id: true, email: true, role: true, isActive: true },
    });
    await audit(request.userId, "USER_ACTIVE_STATE_CHANGED", "user", userId, {
      isActive,
    });
    return response.json({ success: true, user });
  },
);

router.get(
  "/canteens/:canteenId/staff",
  superAdminOnly,
  async (request, response) => {
    const { canteenId } = z
      .object({ canteenId: z.string().uuid() })
      .parse(request.params);
    const canteen = await prisma.canteen.findUnique({
      where: { id: canteenId },
      select: { id: true },
    });
    if (!canteen)
      throw new HttpError(404, "CANTEEN_NOT_FOUND", "Canteen not found.");
    const staff = await prisma.canteenStaff.findMany({
      where: { canteenId },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            isActive: true,
          },
        },
      },
      orderBy: { createdAt: "asc" },
    });
    return response.json({
      success: true,
      staff: staff.map(({ user }) => user),
    });
  },
);

router.post("/orders/:orderId/refund", adminOnly, async (request, response) => {
  if (!config.RAZORPAY_KEY_ID || !config.RAZORPAY_KEY_SECRET) {
    throw new HttpError(
      503,
      "PAYMENTS_UNAVAILABLE",
      "Razorpay is not configured on this server.",
    );
  }
  const { orderId } = z
    .object({ orderId: z.string().uuid() })
    .parse(request.params);
  const order = await prisma.campusOrder.findUnique({
    where: { id: orderId },
    include: { payment: true },
  });
  if (!order) throw new HttpError(404, "ORDER_NOT_FOUND", "Order not found.");
  await getCanteen(order.canteenId, request);
  if (
    !order.payment ||
    order.payment.status !== "success" ||
    !order.payment.providerPaymentId
  ) {
    throw new HttpError(
      409,
      "PAYMENT_NOT_REFUNDABLE",
      "A captured Razorpay payment is required for refund.",
    );
  }
  const razorpay = new Razorpay({
    key_id: config.RAZORPAY_KEY_ID,
    key_secret: config.RAZORPAY_KEY_SECRET,
  });
  const refund = await razorpay.payments.refund(
    order.payment.providerPaymentId,
    {
      amount: order.payment.amountPaise,
      notes: { orderId: order.id, requestedBy: request.userId },
    },
  );
  await prisma.$transaction(async (transaction) => {
    await transaction.payment.update({
      where: { id: order.payment.id },
      data: {
        status: "refund_pending",
        failureReason: `Refund ${refund.id} requested.`,
      },
    });
    await transaction.adminLog.create({
      data: {
        actorId: request.userId,
        action: "PAYMENT_REFUND_REQUESTED",
        entityType: "payment",
        entityId: order.payment.id,
        metadata: { providerRefundId: refund.id, orderId: order.id },
      },
    });
  });
  return response.json({
    success: true,
    message: "Refund requested; final status arrives from Razorpay webhook.",
  });
});

router.get("/settings", superAdminOnly, async (_request, response) => {
  const settings = await prisma.systemSetting.findMany({
    orderBy: { key: "asc" },
  });
  return response.json({ success: true, settings });
});

router.put("/settings/:key", superAdminOnly, async (request, response) => {
  const { key } = z
    .object({
      key: z.string().regex(/^[a-z][a-z0-9_.-]{1,99}$/),
    })
    .parse(request.params);
  const { value } = z.object({ value: z.unknown() }).parse(request.body);
  const setting = await prisma.systemSetting.upsert({
    where: { key },
    create: { key, value },
    update: { value, updatedAt: new Date() },
  });
  await audit(request.userId, "SYSTEM_SETTING_UPDATED", "system_setting", key);
  return response.json({ success: true, setting });
});
