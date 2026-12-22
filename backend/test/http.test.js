import { beforeAll, describe, expect, it } from "vitest";
import request from "supertest";

process.env.DATABASE_URL ??=
  "postgresql://test:test@127.0.0.1:1/campusbite_test";
process.env.JWT_SECRET ??=
  "test-only-secret-that-is-at-least-thirty-two-characters";
process.env.NODE_ENV = "test";

let app;
beforeAll(async () => {
  ({ app } = await import("../src/app.js"));
});

describe("CampusBite HTTP API", () => {
  it("serves a liveness health check without querying the database", async () => {
    const response = await request(app).get("/health");
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok" });
  });

  it("rejects protected order requests without an access token", async () => {
    const response = await request(app).get("/api/v1/orders");
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHORIZED");
  });

  it("rejects malformed registration before database access", async () => {
    const response = await request(app)
      .post("/api/v1/auth/register")
      .send({ name: "", email: "not-an-email", password: "short" });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    expect(response.body.errors.length).toBeGreaterThan(0);
  });

  it("rejects invalid bearer tokens before database access", async () => {
    const response = await request(app)
      .post("/api/v1/orders")
      .set("Authorization", "Bearer invalid")
      .send({
        canteen: "The Green Fork",
        items: [],
        pickupAt: new Date(Date.now() + 10 * 60_000).toISOString(),
        paymentMethod: "upi",
      });
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("INVALID_TOKEN");
  });

  it("returns a consistent structured not-found response", async () => {
    const response = await request(app).get("/missing");
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("NOT_FOUND");
    expect(response.body.success).toBe(false);
  });

  it("serves the OpenAPI specification", async () => {
    const response = await request(app).get("/openapi.json");
    expect(response.status).toBe(200);
    expect(response.body.openapi).toBe("3.1.0");
    expect(response.body.paths["/orders"]).toBeTruthy();
    expect(response.body.paths["/canteens/campuses"]).toBeTruthy();
    expect(response.body.paths["/canteens/{slug}/pickup-slots"]).toBeTruthy();
    const pathsWithoutParameters = Object.entries(response.body.paths).filter(
      ([path, pathItem]) =>
        /\{[^}]+\}/.test(path) &&
        !pathItem.parameters?.some((parameter) => parameter.in === "path"),
    );
    expect(pathsWithoutParameters).toEqual([]);
  });
});
