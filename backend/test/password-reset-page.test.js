import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";

process.env.DATABASE_URL ??=
  "postgresql://test:test@127.0.0.1:1/campusbite_test";
process.env.JWT_SECRET ??=
  "test-only-secret-that-is-at-least-thirty-two-characters";
process.env.NODE_ENV = "test";

const mocks = vi.hoisted(() => ({
  $transaction: vi.fn(),
}));

vi.mock("../src/db.js", () => ({
  prisma: { $transaction: mocks.$transaction },
}));

const { app } = await import("../src/app.js");

describe("password reset page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("serves a non-cacheable page that submits the fragment token to the reset API", async () => {
    const response = await request(app).get("/reset-password");

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("text/html");
    expect(response.headers["cache-control"]).toContain("no-store");
    expect(response.headers["referrer-policy"]).toBe("no-referrer");
    expect(response.text).toContain("location.hash.slice(1)");
    expect(response.text).toContain("/api/v1/auth/reset-password");
  });
});
