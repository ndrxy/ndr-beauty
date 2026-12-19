import { describe, it, expect, vi } from "vitest";
import worker from "./index.js";

function call(path, options = {}, env = { APP_ENV: "test" }) {
  return worker.fetch(new Request(`https://example.test${path}`, options), env);
}

describe("NDR BEAUTY Worker API", () => {
  it("returns a healthy API response", async () => {
    const response = await call("/api/health");
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(data.ok).toBe(true);
    expect(data.app).toBe("NDR BEAUTY");
    expect(data.environment).toBe("test");
    expect(data.timestamp).toBeDefined();
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("X-Frame-Options")).toBe("DENY");
    expect(response.headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(response.headers.get("Strict-Transport-Security")).toContain("max-age=31536000");
  });

  it("converts approved supplier images to cached WebP", async () => {
    const originalFetch = globalThis.fetch;
    const upstream = new Response("webp-image-bytes", {
      status: 200,
      headers: { "Content-Type": "image/webp" }
    });
    const mockedFetch = vi.fn(async () => upstream);
    vi.stubGlobal("fetch", mockedFetch);
    try {
      const source = "https://stararayeshi.com/wp-content/uploads/product.jpg";
      const response = await call(`/image?src=${encodeURIComponent(source)}&w=640`);
      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Type")).toBe("image/webp");
      expect(response.headers.get("Cache-Control")).toContain("max-age=31536000");
      expect(mockedFetch).toHaveBeenCalledWith(source, {
        cf: { image: { width: 640, fit: "scale-down", format: "webp", quality: 80 } }
      });
    } finally {
      vi.stubGlobal("fetch", originalFetch);
    }
  });

  it("rejects unapproved image origins and unsupported image widths", async () => {
    const foreign = await call(`/image?src=${encodeURIComponent("https://evil.example/image.jpg")}&w=640`);
    const invalidWidth = await call(`/image?src=${encodeURIComponent("https://stararayeshi.com/wp-content/uploads/x.jpg")}&w=123`);
    expect(foreign.status).toBe(403);
    expect(invalidWidth.status).toBe(400);
  });

  it("returns JSON 404 for unknown API routes", async () => {
    const response = await call("/api/unknown");
    const data = await response.json();
    expect(response.status).toBe(404);
    expect(data.error).toBe("API endpoint not found");
  });

  it("forwards non-API routes to the SPA assets binding", async () => {
    const fetch = vi.fn(async () => new Response("SPA index", { status: 200 }));
    const response = await call("/ahoraxy/dashboard", {}, { APP_ENV: "test", ASSETS: { fetch } });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("SPA index");
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("returns 404 for non-API routes when no assets binding exists", async () => {
    const response = await call("/missing-page");
    expect(response.status).toBe(404);
  });

  it("returns 503 instead of throwing when login has no database binding", async () => {
    const response = await call("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: "AhoraXY0", password: "anything" })
    });
    expect(response.status).toBe(503);
  });

  it("includes minimum purchase quantity in the public product catalogue", async () => {
    let sql = "";
    const DB = { prepare(query) { sql = query; return { bind() { return this; }, all: async () => ({ results: [{ id: "product-1", min_order_quantity: 3 }] }) }; } };
    const response = await call("/api/products", {}, { APP_ENV: "test", DB });
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(sql).toContain("min_order_quantity");
    expect(data.products[0].min_order_quantity).toBe(3);
  });

  it("does not allow admin product access without an authenticated admin session", async () => {
    const response = await call("/api/admin/products");
    expect(response.status).toBe(403);
  });

  it("protects minimum purchase quantity updates behind admin authorization", async () => {
    const response = await call("/api/admin/products/product-test", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ minOrderQuantity: 3 })
    });
    expect(response.status).toBe(403);
  });

  it("protects bulk price preview, apply and undo behind admin authorization", async () => {
    for (const body of [{ action: "preview", mode: "percent", direction: "increase", amount: 10 }, { action: "undo" }]) {
      const response = await call("/api/admin/pricing-bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      expect(response.status).toBe(403);
    }
  });

  it("protects bulk catalogue import behind admin authorization", async () => {
    const response = await call("/api/admin/products/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ products: [{ name: "نمونه محصول", category: "آرایش چشم" }] })
    });
    expect(response.status).toBe(403);
  });

  it("protects supplier catalogue sync behind admin authorization", async () => {
    const response = await call("/api/admin/products/import-supplier", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ page: 1 })
    });
    expect(response.status).toBe(403);
  });

  it("protects dashboard, orders and customer data behind admin authorization", async () => {
    const paths = ["/api/admin/dashboard", "/api/admin/orders", "/api/admin/customers"];
    for (const path of paths) {
      const response = await call(path);
      expect(response.status).toBe(403);
    }
  });

  it("protects order status changes behind admin authorization", async () => {
    const response = await call("/api/admin/orders/order-test", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "shipped" })
    });
    expect(response.status).toBe(403);
  });

  it("requires a customer session to read or create orders", async () => {
    const list = await call("/api/orders");
    const create = await call("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: [{ productId: "product-1", quantity: 1 }] })
    });
    expect(list.status).toBe(401);
    expect(create.status).toBe(401);
  });

  it("protects store settings and returns 503 for public settings without D1", async () => {
    const adminSettings = await call("/api/admin/settings");
    const publicSettings = await call("/api/storefront/settings");
    expect(adminSettings.status).toBe(403);
    expect(publicSettings.status).toBe(503);
  });

  it("requires customer authentication for receipt uploads and admin authentication for receipt review", async () => {
    const upload = await call("/api/orders/order-test/receipt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contentType: "image/png", dataBase64: "aGVsbG8=" })
    });
    const review = await call("/api/admin/receipts");
    expect(upload.status).toBe(401);
    expect(review.status).toBe(403);
  });

  it("maps stored public settings to the storefront field names", async () => {
    const rows = [
      { key: "store_name", value_json: '"NDR BEAUTY"' },
      { key: "support_phone", value_json: '"09120000000"' },
      { key: "shipping_fee_toman", value_json: "45000" },
      { key: "bank_card", value_json: '"1234-5678"' }
    ];
    const DB = { prepare: () => ({ all: async () => ({ results: rows }) }) };
    const response = await call("/api/storefront/settings", {}, { APP_ENV: "test", DB });
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(data.settings.storeName).toBe("NDR BEAUTY");
    expect(data.settings.supportPhone).toBe("09120000000");
    expect(data.settings.shippingFeeToman).toBe(45000);
    expect(data.settings.bankCard).toBe("1234-5678");
  });

  it("keeps admin bootstrap disabled unless server-side secrets are configured", async () => {
    const response = await call("/api/admin/bootstrap", { method: "POST" });
    expect(response.status).toBe(404);
  });

  it("protects receipt metadata and image routes behind admin authorization", async () => {
    const list = await call("/api/admin/receipts");
    const image = await call("/api/admin/receipts/receipt-test/image");
    expect(list.status).toBe(403);
    expect(image.status).toBe(403);
  });
});
