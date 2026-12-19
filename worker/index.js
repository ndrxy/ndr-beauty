import { Hono } from "hono";

const app = new Hono();

app.get("/api/health", (c) => {
  return c.json({
    ok: true,
    app: "NDR BEAUTY",
    environment: c.env.APP_ENV,
    timestamp: new Date().toISOString()
  });
});

app.notFound(async (c) => {
  const pathname = new URL(c.req.url).pathname;

  if (pathname === "/api" || pathname.startsWith("/api/")) {
    return c.json(
      {
        ok: false,
        error: "API endpoint not found"
      },
      404
    );
  }

  if (c.env?.ASSETS?.fetch) {
    return c.env.ASSETS.fetch(c.req.raw);
  }

  return c.json(
    {
      ok: false,
      error: "Not found"
    },
    404
  );
});

app.onError((error, c) => {
  console.error("Worker error:", error);

  return c.json(
    {
      ok: false,
      error: "Internal server error"
    },
    500
  );
});

export default app;
