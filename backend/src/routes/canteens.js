import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { HttpError } from "../errors.js";

export const canteensRouter = Router();

const pageSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

canteensRouter.get("/", async (request, response) => {
  const { page, limit, campusSlug } = pageSchema
    .extend({
      campusSlug: z.string().trim().min(1).max(100).default("main-campus"),
    })
    .parse(request.query);
  const campus = await prisma.campus.findFirst({
    where: { slug: campusSlug, isActive: true },
    select: { id: true },
  });
  if (!campus)
    throw new HttpError(404, "CAMPUS_NOT_FOUND", "Campus not found.");
  const where = { isActive: true, campusId: campus.id };
  const [total, canteens] = await prisma.$transaction([
    prisma.canteen.count({ where }),
    prisma.canteen.findMany({
      where,
      select: {
        slug: true,
        name: true,
        shortName: true,
        subtitle: true,
        location: true,
        emoji: true,
        wait: true,
        rating: true,
        paymentMethods: true,
      },
      orderBy: { name: "asc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);
  return response.json({
    success: true,
    canteens: canteens.map((canteen) => ({
      ...canteen,
      rating: Number(canteen.rating),
      payments: canteen.paymentMethods,
    })),
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  });
});

canteensRouter.get("/campuses", async (_request, response) => {
  const campuses = await prisma.campus.findMany({
    where: { isActive: true },
    select: { slug: true, name: true, timezone: true },
    orderBy: { name: "asc" },
  });
  return response.json({ success: true, campuses });
});

canteensRouter.get("/:slug/pickup-slots", async (request, response) => {
  const { from } = z
    .object({
      from: z.coerce.date().optional(),
    })
    .parse(request.query);
  const canteen = await prisma.canteen.findFirst({
    where: {
      slug: request.params.slug,
      isActive: true,
      campus: { isActive: true },
    },
    select: { id: true },
  });
  if (!canteen)
    throw new HttpError(404, "CANTEEN_NOT_FOUND", "Canteen not found.");
  const startsAt = from && from > new Date() ? from : new Date();
  const slots = await prisma.pickupSlot.findMany({
    where: {
      canteenId: canteen.id,
      isOpen: true,
      startsAt: { gte: startsAt },
      endsAt: { gt: startsAt },
    },
    orderBy: { startsAt: "asc" },
    take: 100,
  });
  return response.json({
    success: true,
    slots: slots
      .filter((slot) => slot.booked < slot.capacity)
      .map((slot) => ({
        id: slot.id,
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
        capacity: slot.capacity,
        remaining: slot.capacity - slot.booked,
      })),
  });
});

canteensRouter.get("/:slug/menu", async (request, response) => {
  const query = z
    .object({
      q: z.string().trim().max(100).optional(),
      category: z.string().trim().max(60).optional(),
      sort: z
        .enum(["name", "price_asc", "price_desc", "popular"])
        .default("name"),
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(100),
    })
    .parse(request.query);
  const canteen = await prisma.canteen.findFirst({
    where: {
      slug: request.params.slug,
      isActive: true,
      campus: { isActive: true },
    },
    select: { id: true },
  });
  if (!canteen)
    throw new HttpError(404, "CANTEEN_NOT_FOUND", "Canteen not found.");
  const where = {
    canteenId: canteen.id,
    isAvailable: true,
    archivedAt: null,
    ...(query.category
      ? { category: { equals: query.category, mode: "insensitive" } }
      : {}),
    ...(query.q
      ? {
          OR: [
            { name: { contains: query.q, mode: "insensitive" } },
            { description: { contains: query.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const orderBy = {
    name: { name: "asc" },
    price_asc: { pricePaise: "asc" },
    price_desc: { pricePaise: "desc" },
    popular: [{ isPopular: "desc" }, { name: "asc" }],
  }[query.sort];
  const [total, menuItems] = await prisma.$transaction([
    prisma.menuItem.count({ where }),
    prisma.menuItem.findMany({
      where,
      select: {
        slug: true,
        name: true,
        description: true,
        pricePaise: true,
        category: true,
        isPopular: true,
        imageUrl: true,
        prepMinutes: true,
      },
      orderBy,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
  ]);
  return response.json({
    success: true,
    items: menuItems.map((item) => ({
      slug: item.slug,
      name: item.name,
      description: item.description,
      price: item.pricePaise / 100,
      category: item.category,
      popular: item.isPopular,
      imageUrl: item.imageUrl,
      prepMinutes: item.prepMinutes,
    })),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      pages: Math.ceil(total / query.limit),
    },
  });
});
