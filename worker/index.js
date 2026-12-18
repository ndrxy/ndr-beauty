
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

app.all("*", async (c) => {
  return c.env.ASSETS.fetch(c.req.raw);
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
