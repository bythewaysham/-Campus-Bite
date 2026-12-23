const bearer = [{ bearerAuth: [] }];
const ok = { description: "Successful response." };
const errors = {
  400: { description: "Invalid input." },
  401: { description: "Authentication required or token invalid." },
  403: { description: "Insufficient permission." },
  404: { description: "Resource not found." },
  409: { description: "Conflicting state or duplicate request." },
  500: { description: "Unexpected server error." },
};
const jsonRequest = (
  schema = { type: "object", additionalProperties: true },
) => ({
  required: true,
  content: { "application/json": { schema } },
});
const id = { type: "string", format: "uuid" };

const secured = (tags, summary, requestBody) => ({
  tags,
  summary,
  security: bearer,
  ...(requestBody ? { requestBody: jsonRequest(requestBody) } : {}),
  responses: { 200: ok, ...errors },
});
const operation = (tags, summary, requestBody, status = "201") => ({
  tags,
  summary,
  ...(requestBody ? { requestBody: jsonRequest(requestBody) } : {}),
  responses: { [status]: ok, ...errors },
});
const securedOperation = (tags, summary, requestBody, status = "201") => ({
  ...operation(tags, summary, requestBody, status),
  security: bearer,
});

export const openApiDocument = {
  openapi: "3.1.0",
  info: {
    title: "CampusBite API",
    version: "1.0.0",
    description:
      "REST API for CampusBite students, canteen staff, administrators, orders and payments.",
  },
  servers: [{ url: "/api/v1", description: "Current API host" }],
  tags: [
    { name: "Auth" },
    { name: "Canteens" },
    { name: "Users" },
    { name: "Cart" },
    { name: "Orders" },
    { name: "Staff" },
    { name: "Admin" },
    { name: "Payments" },
    { name: "Notifications" },
  ],
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
    },
    schemas: {
      Register: {
        type: "object",
        required: ["name", "email", "password"],
        properties: {
          name: { type: "string", maxLength: 80 },
          email: { type: "string", format: "email" },
          password: { type: "string", minLength: 8, maxLength: 72 },
          campusSlug: { type: "string", default: "main-campus" },
          studentId: { type: "string" },
          collegeName: { type: "string" },
          department: { type: "string" },
          course: { type: "string" },
          year: { type: "integer", minimum: 1, maximum: 12 },
          phone: { type: "string" },
        },
      },
      Order: {
        type: "object",
        required: ["canteen", "items", "pickupAt", "paymentMethod"],
        properties: {
          canteen: { type: "string" },
          items: {
            type: "array",
            minItems: 1,
            maxItems: 20,
            items: {
              type: "object",
              required: ["name", "quantity"],
              properties: {
                name: { type: "string" },
                quantity: { type: "integer", minimum: 1, maximum: 20 },
              },
            },
          },
          pickupAt: { type: "string", format: "date-time" },
          pickupSlotId: id,
          paymentMethod: {
            type: "string",
            enum: ["upi", "card", "pay_at_pickup"],
          },
        },
      },
    },
  },
  paths: {
    "/auth/register": {
      post: operation(
        ["Auth"],
        "Register a student; public registration always assigns STUDENT role.",
        { $ref: "#/components/schemas/Register" },
      ),
    },
    "/auth/bootstrap-owner": {
      post: operation(
        ["Auth"],
        "Create the first SUPER_ADMIN owner when no owner exists. Requires the private x-owner-bootstrap-key server secret and is permanently blocked after first owner creation.",
      ),
    },
    "/auth/login": {
      post: operation(
        ["Auth"],
        "Sign in and receive access and refresh tokens.",
      ),
    },
    "/auth/refresh": {
      post: operation(["Auth"], "Rotate a refresh token."),
    },
    "/auth/logout": {
      post: secured(
        ["Auth"],
        "Revoke refresh tokens and invalidate access tokens.",
      ),
    },
    "/auth/forgot-password": {
      post: operation(["Auth"], "Request a password reset email."),
    },
    "/auth/reset-password": {
      post: operation(["Auth"], "Complete a one-time password reset."),
    },
    "/auth/change-password": {
      post: secured(["Auth"], "Change password for current user."),
    },
    "/auth/me": {
      get: secured(["Auth"], "Get current user profile."),
    },
    "/canteens/campuses": {
      get: operation(["Canteens"], "List active campuses.", undefined, "200"),
    },
    "/canteens": {
      get: operation(
        ["Canteens"],
        "List active canteens for a campus.",
        undefined,
        "200",
      ),
    },
    "/canteens/{slug}/menu": {
      get: {
        tags: ["Canteens"],
        summary: "Search, filter, sort and paginate available products.",
        parameters: [
          {
            in: "path",
            name: "slug",
            required: true,
            schema: { type: "string" },
          },
          { in: "query", name: "q", schema: { type: "string" } },
          { in: "query", name: "category", schema: { type: "string" } },
          {
            in: "query",
            name: "sort",
            schema: {
              type: "string",
              enum: ["name", "price_asc", "price_desc", "popular"],
            },
          },
          {
            in: "query",
            name: "page",
            schema: { type: "integer", minimum: 1 },
          },
          {
            in: "query",
            name: "limit",
            schema: { type: "integer", minimum: 1, maximum: 100 },
          },
        ],
        responses: { 200: ok, ...errors },
      },
    },
    "/canteens/{slug}/pickup-slots": {
      get: {
        tags: ["Canteens"],
        summary: "List available capacity-limited pickup slots.",
        parameters: [
          {
            in: "path",
            name: "slug",
            required: true,
            schema: { type: "string" },
          },
        ],
        responses: { 200: ok, ...errors },
      },
    },
    "/users/me": {
      get: secured(["Users"], "Get account profile."),
      patch: secured(["Users"], "Update account profile."),
      delete: {
        ...secured(["Users"], "Deactivate and anonymize account."),
        responses: { 204: { description: "Account deactivated." }, ...errors },
      },
    },
    "/users/me/profile-picture": {
      post: {
        tags: ["Users"],
        security: bearer,
        summary:
          "Upload profile picture (JPEG/PNG/WebP, 5 MB; Cloudinary required).",
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                properties: { image: { type: "string", format: "binary" } },
              },
            },
          },
        },
        responses: { 200: ok, ...errors },
      },
    },
    "/cart": {
      get: secured(["Cart"], "Get cart with current server prices."),
      delete: secured(["Cart"], "Clear cart."),
    },
    "/cart/items/{menuItemId}": {
      put: {
        ...secured(["Cart"], "Set an item quantity (zero removes item).", {
          type: "object",
        }),
        parameters: [
          { in: "path", name: "menuItemId", required: true, schema: id },
        ],
      },
      delete: {
        ...secured(["Cart"], "Remove item from cart."),
        parameters: [
          { in: "path", name: "menuItemId", required: true, schema: id },
        ],
      },
    },
    "/orders": {
      get: secured(["Orders"], "List the current student’s orders."),
      post: {
        ...secured(
          ["Orders"],
          "Place an order using server-calculated prices. Requires Idempotency-Key header.",
          { $ref: "#/components/schemas/Order" },
        ),
        parameters: [
          {
            in: "header",
            name: "Idempotency-Key",
            required: true,
            schema: { type: "string", minLength: 8, maxLength: 128 },
          },
        ],
        responses: {
          201: ok,
          200: { description: "Idempotent replay." },
          ...errors,
        },
      },
    },
    "/orders/{orderId}": {
      get: {
        ...secured(["Orders"], "Get an owned order and status history."),
        parameters: [
          { in: "path", name: "orderId", required: true, schema: id },
        ],
      },
    },
    "/orders/{orderId}/cancel": {
      post: secured(
        ["Orders"],
        "Cancel an eligible unpaid order before cutoff.",
      ),
    },
    "/orders/{orderId}/reorder": {
      post: secured(
        ["Orders"],
        "Add available items from an owned previous order to cart.",
      ),
    },
    "/staff/canteens": {
      get: secured(["Staff"], "List assigned canteens."),
    },
    "/staff/orders": {
      get: secured(["Staff"], "List orders for assigned canteens."),
    },
    "/staff/menu": {
      get: {
        ...secured(["Staff"], "List menu items for an assigned canteen."),
        parameters: [
          {
            name: "canteenId",
            in: "query",
            required: true,
            schema: id,
          },
          {
            name: "page",
            in: "query",
            schema: { type: "integer", minimum: 1, default: 1 },
          },
          {
            name: "limit",
            in: "query",
            schema: { type: "integer", minimum: 1, maximum: 100, default: 100 },
          },
        ],
      },
    },
    "/staff/menu/{itemId}/availability": {
      patch: {
        ...secured(
          ["Staff"],
          "Update availability for a menu item in an assigned canteen.",
          {
            type: "object",
            required: ["isAvailable"],
            properties: { isAvailable: { type: "boolean" } },
            additionalProperties: false,
          },
        ),
        parameters: [
          {
            name: "itemId",
            in: "path",
            required: true,
            schema: id,
          },
        ],
      },
    },
    "/staff/orders/{orderId}/status": {
      patch: secured(
        ["Staff"],
        "Advance an order through validated staff workflow.",
      ),
    },
    "/admin/products": {
      get: secured(
        ["Admin"],
        "Search and paginate products (ADMIN/SUPER_ADMIN).",
      ),
      post: securedOperation(
        ["Admin"],
        "Create a product (ADMIN/SUPER_ADMIN).",
      ),
    },
    "/admin/products/{productId}": {
      patch: secured(["Admin"], "Update product."),
      delete: secured(["Admin"], "Archive product."),
    },
    "/admin/products/{productId}/image": {
      post: secured(
        ["Admin"],
        "Upload product image (requires configured Cloudinary).",
      ),
    },
    "/admin/canteens/{canteenId}/categories": {
      get: secured(["Admin"], "List canteen categories."),
      post: securedOperation(["Admin"], "Create canteen category."),
    },
    "/admin/categories/{categoryId}": {
      patch: secured(["Admin"], "Rename or deactivate a category."),
    },
    "/admin/canteens/{canteenId}/pickup-slots": {
      get: secured(["Admin"], "List managed pickup slots."),
      post: securedOperation(["Admin"], "Create capacity-limited pickup slot."),
    },
    "/admin/pickup-slots/{slotId}": {
      patch: secured(["Admin"], "Close slot or update capacity."),
    },
    "/admin/canteens/{canteenId}/hours": {
      patch: secured(["Admin"], "Set canteen operating hours."),
    },
    "/admin/orders": {
      get: secured(["Admin"], "Filter and paginate orders."),
    },
    "/admin/orders/{orderId}/status": {
      patch: secured(
        ["Admin"],
        "Update order status using allowed transitions.",
      ),
    },
    "/admin/orders/{orderId}/refund": {
      post: secured(["Admin"], "Request Razorpay refund."),
    },
    "/admin/dashboard": {
      get: secured(
        ["Admin"],
        "Order status counts and daily, weekly and monthly sales.",
      ),
    },
    "/admin/staff": {
      get: secured(
        ["Admin"],
        "List seller accounts and assigned canteens (SUPER_ADMIN).",
      ),
      post: securedOperation(
        ["Admin"],
        "Create a canteen seller account and assign it to an active canteen (SUPER_ADMIN).",
      ),
    },
    "/admin/canteens/{canteenId}/staff": {
      get: secured(["Admin"], "List assigned staff (SUPER_ADMIN)."),
      post: securedOperation(
        ["Admin"],
        "Assign existing staff account (SUPER_ADMIN).",
      ),
    },
    "/admin/canteens/{canteenId}/staff/{userId}": {
      delete: secured(["Admin"], "Remove canteen assignment (SUPER_ADMIN)."),
    },
    "/admin/users": {
      get: secured(["Admin"], "List and search users (SUPER_ADMIN)."),
    },
    "/admin/users/{userId}/role": {
      patch: secured(["Admin"], "Assign user role (SUPER_ADMIN)."),
    },
    "/admin/users/{userId}/active": {
      patch: secured(["Admin"], "Deactivate or reactivate user (SUPER_ADMIN)."),
    },
    "/admin/settings": {
      get: secured(["Admin"], "List system settings (SUPER_ADMIN)."),
    },
    "/admin/settings/{key}": {
      put: secured(["Admin"], "Update a system setting (SUPER_ADMIN)."),
    },
    "/payments/orders/{orderId}/razorpay": {
      post: secured(["Payments"], "Create a Razorpay checkout order."),
    },
    "/payments/razorpay/verify": {
      post: secured(
        ["Payments"],
        "Verify checkout signature and query captured payment with Razorpay.",
      ),
    },
    "/payments/razorpay/webhook": {
      post: operation(
        ["Payments"],
        "Verify raw-body Razorpay webhook signature; duplicate events are idempotent.",
        undefined,
        "200",
      ),
    },
    "/notifications": {
      get: secured(["Notifications"], "List notification history."),
    },
    "/notifications/{notificationId}/read": {
      patch: secured(["Notifications"], "Mark owned notification as read."),
    },
    "/notifications/devices": {
      post: securedOperation(["Notifications"], "Register push-device token."),
      delete: secured(["Notifications"], "Remove own push-device token."),
    },
  },
};

for (const [path, pathItem] of Object.entries(openApiDocument.paths)) {
  const names = [...path.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]);
  if (names.length) {
    pathItem.parameters = names.map((name) => ({
      in: "path",
      name,
      required: true,
      schema: name.toLowerCase().endsWith("id") ? id : { type: "string" },
    }));
  }
}
