import { describe, it, expect, vi } from "vitest";
import app from "./index.js";

describe("NDR BEAUTY Worker API", () => {
  it("returns a healthy API response", async () => {
    const response = await app.request("/api/health", {}, { APP_ENV: "test" });
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(data.ok).toBe(true);
    expect(data.app).toBe("NDR BEAUTY");
    expect(data.environment).toBe("test");
    expect(data.timestamp).toBeDefined();
  });

  it("returns JSON 404 for unknown API routes without an ASSETS binding", async () => {
    const response = await app.request("/api/unknown", {}, { APP_ENV: "test" });
    const data = await response.json();
    expect(response.status).toBe(404);
    expect(data.ok).toBe(false);
    expect(data.error).toBe("API endpoint not found");
  });

  it("forwards non-API routes to the SPA assets binding", async () => {
    const fetch = vi.fn(async () => new Response("SPA index", { status: 200 }));
    const response = await app.request(
      "/ahoraxy/dashboard",
      {},
      { APP_ENV: "test", ASSETS: { fetch } }
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("SPA index");
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("returns 404 for non-API routes when no assets binding exists", async () => {
    const response = await app.request("/missing-page", {}, { APP_ENV: "test" });
    expect(response.status).toBe(404);
  });

  it("does not allow admin product access without an authenticated admin session", async () => {
    const response = await app.request("/api/admin/products", {}, { APP_ENV: "test" });
    expect(response.status).toBe(403);
  });

  it("reports unavailable database instead of throwing on login", async () => {
    const response = await app.request(
      "/api/auth/login",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier: "AhoraXY0", password: "anything" }) },
      { APP_ENV: "test" }
    );
    expect(response.status).toBe(503);
  });

  it("keeps admin bootstrap disabled unless server-side secrets are configured", async () => {
    const response = await app.request(
      "/api/admin/bootstrap",
      { method: "POST" },
      { APP_ENV: "test" }
    );
    expect(response.status).toBe(404);
  });
});
