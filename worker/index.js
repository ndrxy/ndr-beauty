import { Hono } from "hono";

const app = new Hono();
const SESSION_COOKIE = "__Host-ndr_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14;
const PBKDF2_ITERATIONS = 100000;
const LOGIN_WINDOW_SECONDS = 15 * 60;
const LOGIN_MAX_ATTEMPTS = 8;
const LOGIN_BLOCK_SECONDS = 15 * 60;

function jsonError(c, status, error) {
  return c.json({ ok: false, error }, status);
}

function bytesToBase64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value) {
  const binary = atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return bytesToBase64(new Uint8Array(digest));
}

async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
    key,
    256
  );
  return `pbkdf2$${PBKDF2_ITERATIONS}$${bytesToBase64(salt)}$${bytesToBase64(new Uint8Array(bits))}`;
}

async function verifyPassword(password, stored) {
  try {
    const [scheme, iterationsText, saltText, expectedText] = stored.split("$");
    if (scheme !== "pbkdf2") return false;
    const iterations = Number(iterationsText);
    if (!Number.isInteger(iterations) || iterations < 50000 || iterations > 1000000) return false;
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt: base64ToBytes(saltText), iterations, hash: "SHA-256" },
      key,
      256
    );
    const actual = new Uint8Array(bits);
    const expected = base64ToBytes(expectedText);
    if (actual.length !== expected.length) return false;
    let difference = 0;
    for (let i = 0; i < actual.length; i++) difference |= actual[i] ^ expected[i];
    return difference === 0;
  } catch {
    return false;
  }
}

function setSessionCookie(c, token, maxAge = SESSION_TTL_SECONDS) {
  c.header(
    "Set-Cookie",
    `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`
  );
}

function getCookie(c, name) {
  const cookie = c.req.header("Cookie") || "";
  const item = cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  return item ? item.slice(name.length + 1) : null;
}

async function createSession(db, userId) {
  const token = randomToken();
  const tokenHash = await sha256(token);
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + SESSION_TTL_SECONDS;
  await db.prepare(
    "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)"
  ).bind(tokenHash, userId, expiresAt, now).run();
  return token;
}

async function getCurrentUser(c) {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token || !c.env.DB) return null;
  const tokenHash = await sha256(token);
  const now = Math.floor(Date.now() / 1000);
  return await c.env.DB.prepare(
    `SELECT u.id, u.username, u.full_name, u.phone, u.role
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ? AND u.is_active = 1`
  ).bind(tokenHash, now).first();
}

async function requireUser(c, next) {
  const user = await getCurrentUser(c);
  if (!user) return jsonError(c, 401, "برای ادامه وارد حساب شوید.");
  c.set("user", user);
  await next();
}

async function requireAdmin(c, next) {
  const user = await getCurrentUser(c);
  if (!user || user.role !== "admin") return jsonError(c, 403, "دسترسی مدیر لازم است.");
  c.set("user", user);
  await next();
}

async function loginAttemptKey(identifier, ip) {
  return sha256(`${identifier.toLowerCase()}|${ip || "unknown"}`);
}

async function isLoginBlocked(db, key, now) {
  const row = await db.prepare(
    "SELECT attempts, window_started_at, blocked_until FROM login_attempts WHERE attempt_key = ?"
  ).bind(key).first();
  if (!row) return false;
  if (row.blocked_until > now) return true;
  if (now - row.window_started_at > LOGIN_WINDOW_SECONDS) {
    await db.prepare("DELETE FROM login_attempts WHERE attempt_key = ?").bind(key).run();
    return false;
  }
  return row.attempts >= LOGIN_MAX_ATTEMPTS;
}

async function recordLoginFailure(db, key, now) {
  const row = await db.prepare(
    "SELECT attempts, window_started_at FROM login_attempts WHERE attempt_key = ?"
  ).bind(key).first();
  if (!row || now - row.window_started_at > LOGIN_WINDOW_SECONDS) {
    await db.prepare(
      "INSERT OR REPLACE INTO login_attempts (attempt_key, attempts, window_started_at, blocked_until) VALUES (?, 1, ?, 0)"
    ).bind(key, now).run();
    return;
  }
  const attempts = row.attempts + 1;
  await db.prepare(
    "UPDATE login_attempts SET attempts = ?, blocked_until = ? WHERE attempt_key = ?"
  ).bind(attempts, attempts >= LOGIN_MAX_ATTEMPTS ? now + LOGIN_BLOCK_SECONDS : 0, key).run();
}

app.get("/api/health", (c) => c.json({
  ok: true,
  app: "NDR BEAUTY",
  environment: c.env.APP_ENV,
  timestamp: new Date().toISOString()
}));

app.post("/api/admin/bootstrap", async (c) => {
  const setupKey = c.env.ADMIN_SETUP_KEY;
  const password = c.env.ADMIN_BOOTSTRAP_PASSWORD;
  if (!setupKey || !password) return jsonError(c, 404, "راه‌اندازی اولیه در دسترس نیست.");
  if (c.req.header("X-Admin-Setup-Key") !== setupKey) return jsonError(c, 403, "دسترسی غیرمجاز.");
  if (!c.env.DB) return jsonError(c, 503, "پایگاه داده متصل نیست.");
  const existing = await c.env.DB.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").first();
  if (existing) return jsonError(c, 409, "مدیر قبلاً ساخته شده است.");
  const username = c.env.ADMIN_USERNAME || "AhoraXY0";
  const now = Math.floor(Date.now() / 1000);
  const passwordHash = await hashPassword(password);
  const result = await c.env.DB.prepare(
    "INSERT INTO users (username, full_name, password_hash, role, is_active, created_at, updated_at) VALUES (?, ?, ?, 'admin', 1, ?, ?)"
  ).bind(username, "مدیر فروشگاه", passwordHash, now, now).run();
  const token = await createSession(c.env.DB, result.meta.last_row_id);
  setSessionCookie(c, token);
  return c.json({ ok: true, user: { username, role: "admin" } }, 201);
});

app.post("/api/auth/register", async (c) => {
  if (!c.env.DB) return jsonError(c, 503, "پایگاه داده متصل نیست.");
  let body;
  try { body = await c.req.json(); } catch { return jsonError(c, 400, "درخواست نامعتبر است."); }
  const fullName = String(body.fullName || "").trim();
  const phone = String(body.phone || "").trim();
  const password = String(body.password || "");
  if (fullName.length < 2 || fullName.length > 100) return jsonError(c, 400, "نام و نام خانوادگی معتبر نیست.");
  if (!/^09\d{9}$/.test(phone)) return jsonError(c, 400, "شماره موبایل معتبر نیست.");
  if (password.length < 10 || password.length > 128) return jsonError(c, 400, "رمز عبور باید حداقل ۱۰ نویسه باشد.");
  const existing = await c.env.DB.prepare("SELECT id FROM users WHERE phone = ? OR username = ?").bind(phone, phone).first();
  if (existing) return jsonError(c, 409, "این شماره موبایل قبلاً ثبت شده است.");
  const now = Math.floor(Date.now() / 1000);
  const passwordHash = await hashPassword(password);
  const result = await c.env.DB.prepare(
    "INSERT INTO users (username, full_name, phone, password_hash, role, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, 'customer', 1, ?, ?)"
  ).bind(phone, fullName, phone, passwordHash, now, now).run();
  const token = await createSession(c.env.DB, result.meta.last_row_id);
  setSessionCookie(c, token);
  return c.json({ ok: true, user: { fullName, phone, role: "customer" } }, 201);
});

app.post("/api/auth/login", async (c) => {
  if (!c.env.DB) return jsonError(c, 503, "پایگاه داده متصل نیست.");
  let body;
  try { body = await c.req.json(); } catch { return jsonError(c, 400, "درخواست نامعتبر است."); }
  const identifier = String(body.identifier || "").trim();
  const password = String(body.password || "");
  if (!identifier || !password || identifier.length > 128 || password.length > 128) {
    return jsonError(c, 400, "نام کاربری یا رمز عبور نامعتبر است.");
  }
  const now = Math.floor(Date.now() / 1000);
  const key = await loginAttemptKey(identifier, c.req.header("CF-Connecting-IP"));
  if (await isLoginBlocked(c.env.DB, key, now)) {
    c.header("Retry-After", String(LOGIN_BLOCK_SECONDS));
    return jsonError(c, 429, "تلاش‌های ورود بیش از حد مجاز است. بعداً دوباره تلاش کنید.");
  }
  const user = await c.env.DB.prepare(
    "SELECT id, username, full_name, phone, password_hash, role FROM users WHERE (username = ? OR phone = ?) AND is_active = 1 LIMIT 1"
  ).bind(identifier, identifier).first();
  if (!user || !(await verifyPassword(password, user.password_hash))) {
    await recordLoginFailure(c.env.DB, key, now);
    return jsonError(c, 401, "نام کاربری یا رمز عبور اشتباه است.");
  }
  await c.env.DB.prepare("DELETE FROM login_attempts WHERE attempt_key = ?").bind(key).run();
  const token = await createSession(c.env.DB, user.id);
  setSessionCookie(c, token);
  return c.json({ ok: true, user: { username: user.username, fullName: user.full_name, phone: user.phone, role: user.role } });
});

app.get("/api/auth/me", requireUser, (c) => c.json({ ok: true, user: c.get("user") }));

app.post("/api/auth/logout", async (c) => {
  const token = getCookie(c, SESSION_COOKIE);
  if (token && c.env.DB) {
    await c.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
  }
  setSessionCookie(c, "", 0);
  return c.json({ ok: true });
});

app.get("/api/products", async (c) => {
  if (!c.env.DB) return jsonError(c, 503, "پایگاه داده متصل نیست.");
  const category = c.req.query("category");
  const search = c.req.query("q");
  let query = "SELECT id, name, slug, description, category, brand, price_toman, compare_at_price_toman, stock_quantity, image_url, is_featured FROM products WHERE is_active = 1";
  const params = [];
  if (category) { query += " AND category = ?"; params.push(category); }
  if (search) { query += " AND (name LIKE ? OR description LIKE ?)"; params.push(`%${search.slice(0, 80)}%`, `%${search.slice(0, 80)}%`); }
  query += " ORDER BY is_featured DESC, created_at DESC LIMIT 100";
  const result = await c.env.DB.prepare(query).bind(...params).all();
  return c.json({ ok: true, products: result.results || [] });
});

app.get("/api/admin/products", requireAdmin, async (c) => {
  const result = await c.env.DB.prepare("SELECT * FROM products ORDER BY created_at DESC LIMIT 500").all();
  return c.json({ ok: true, products: result.results || [] });
});

app.post("/api/admin/products", requireAdmin, async (c) => {
  let body;
  try { body = await c.req.json(); } catch { return jsonError(c, 400, "درخواست نامعتبر است."); }
  const name = String(body.name || "").trim();
  const category = String(body.category || "").trim();
  const price = Number(body.priceToman);
  const stock = Number(body.stockQuantity ?? 0);
  if (name.length < 2 || name.length > 180 || !category || !Number.isSafeInteger(price) || price < 0 || !Number.isSafeInteger(stock) || stock < 0) {
    return jsonError(c, 400, "اطلاعات محصول معتبر نیست.");
  }
  const id = crypto.randomUUID();
  const slugPart = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 80);
  const slug = `${id.slice(0, 8)}-${slugPart || "product"}`;
  const now = Math.floor(Date.now() / 1000);
  await c.env.DB.prepare(
    `INSERT INTO products
     (id, name, slug, description, category, brand, sku, price_toman, compare_at_price_toman, cost_toman, stock_quantity, image_url, is_active, is_featured, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    id, name, slug, String(body.description || ""), category, String(body.brand || ""),
    String(body.sku || ""), price,
    body.compareAtPriceToman == null ? null : Number(body.compareAtPriceToman),
    body.costToman == null ? null : Number(body.costToman), stock, String(body.imageUrl || ""),
    body.isActive === false ? 0 : 1, body.isFeatured ? 1 : 0, now, now
  ).run();
  return c.json({ ok: true, id }, 201);
});

app.patch("/api/admin/products/:id", requireAdmin, async (c) => {
  let body;
  try { body = await c.req.json(); } catch { return jsonError(c, 400, "درخواست نامعتبر است."); }
  const allowed = {
    name: "name", description: "description", category: "category", brand: "brand",
    sku: "sku", priceToman: "price_toman", compareAtPriceToman: "compare_at_price_toman",
    costToman: "cost_toman", stockQuantity: "stock_quantity", imageUrl: "image_url",
    isActive: "is_active", isFeatured: "is_featured"
  };
  const entries = Object.entries(body).filter(([key]) => allowed[key]);
  if (!entries.length) return jsonError(c, 400, "هیچ فیلد قابل ویرایشی ارسال نشده است.");
  const numericKeys = new Set(["priceToman", "compareAtPriceToman", "costToman", "stockQuantity"]);
  const booleanKeys = new Set(["isActive", "isFeatured"]);
  for (const [key, value] of entries) {
    if (numericKeys.has(key) && value !== null && (!Number.isSafeInteger(value) || value < 0)) {
      return jsonError(c, 400, "مقدار عددی محصول معتبر نیست.");
    }
    if (booleanKeys.has(key) && typeof value !== "boolean") {
      return jsonError(c, 400, "مقدار وضعیت محصول معتبر نیست.");
    }
  }
  const sets = entries.map(([key]) => `${allowed[key]} = ?`);
  const values = entries.map(([key, value]) => booleanKeys.has(key) ? (value ? 1 : 0) : value);
  sets.push("updated_at = ?");
  values.push(Math.floor(Date.now() / 1000), c.req.param("id"));
  const result = await c.env.DB.prepare(`UPDATE products SET ${sets.join(", ")} WHERE id = ?`).bind(...values).run();
  if (!result.meta.changes) return jsonError(c, 404, "محصول پیدا نشد.");
  return c.json({ ok: true });
});

app.delete("/api/admin/products/:id", requireAdmin, async (c) => {
  const result = await c.env.DB.prepare(
    "UPDATE products SET is_active = 0, updated_at = ? WHERE id = ?"
  ).bind(Math.floor(Date.now() / 1000), c.req.param("id")).run();
  if (!result.meta.changes) return jsonError(c, 404, "محصول پیدا نشد.");
  return c.json({ ok: true });
});

app.notFound(async (c) => {
  const pathname = new URL(c.req.url).pathname;
  if (pathname === "/api" || pathname.startsWith("/api/")) return jsonError(c, 404, "API endpoint not found");
  if (c.env?.ASSETS?.fetch) return c.env.ASSETS.fetch(c.req.raw);
  return jsonError(c, 404, "Not found");
});

app.onError((error, c) => {
  console.error("Worker error:", error);
  return jsonError(c, 500, "Internal server error");
});

export default app;
