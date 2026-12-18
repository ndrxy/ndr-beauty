
import { describe, it, expect } from "vitest";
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

  it("should return 404 for unknown API routes", async () => {
    const response = await app.request(
      "/api/unknown",
      {},
      { APP_ENV: "test" }
    );

    expect(response.status).toBe(404);
  });
});
