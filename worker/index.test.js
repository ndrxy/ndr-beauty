import { describe, it, expect, vi } from "vitest";
import app from "./index.js";

describe("NDR BEAUTY Worker API", () => {
  it("should return a healthy API response", async () => {
    const response = await app.request(
      "/api/health",
      {},
      { APP_ENV: "test" }
    );

    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.ok).toBe(true);
    expect(data.app).toBe("NDR BEAUTY");
    expect(data.environment).toBe("test");
    expect(data.timestamp).toBeDefined();
  });

  it("should return 404 for unknown API routes without requiring an ASSETS binding", async () => {
    const response = await app.request(
      "/api/unknown",
      {},
      { APP_ENV: "test" }
    );

    const data = await response.json();

    expect(response.status).toBe(404);
    expect(data.ok).toBe(false);
    expect(data.error).toBe("API endpoint not found");
  });

  it("should forward non-API routes to the static assets binding", async () => {
    const fetch = vi.fn(async () => new Response("SPA index", { status: 200 }));
    const response = await app.request(
      "/ahoraxy",
      {},
      { APP_ENV: "test", ASSETS: { fetch } }
    );

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("SPA index");
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("should return 404 for non-API routes when no assets binding is available", async () => {
    const response = await app.request(
      "/missing-page",
      {},
      { APP_ENV: "test" }
    );

    expect(response.status).toBe(404);
  });
});
