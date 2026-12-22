const SESSION_COOKIE = "__Host-ndr_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14;
const PBKDF2_ITERATIONS = 100000;
const LOGIN_WINDOW_SECONDS = 15 * 60;
const LOGIN_MAX_ATTEMPTS = 8;
const LOGIN_BLOCK_SECONDS = 15 * 60;

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers
    }
  });
}

function error(status, message) {
  return json({ ok: false, error: message }, status);
}

function secureResponse(response) {
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  headers.set("Strict-Transport-Security", "max-age=31536000");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function readJson(request) {
  try { return await request.json(); } catch { return null; }
}

function bytesToBase64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value) {
  const binary = atob(value);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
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
    const iterations = Number(iterationsText);
    if (scheme !== "pbkdf2" || !Number.isInteger(iterations) || iterations < 50000 || iterations > 1000000) return false;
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
  } catch { return false; }
}

function cookieValue(request, name) {
  const cookie = request.headers.get("Cookie") || "";
  const item = cookie.split(";").map(part => part.trim()).find(part => part.startsWith(`${name}=`));
  return item ? item.slice(name.length + 1) : null;
}

function sessionCookie(token, maxAge = SESSION_TTL_SECONDS) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}

async function createSession(db, userId) {
  const token = randomToken();
  const tokenHash = await sha256(token);
  const now = Math.floor(Date.now() / 1000);
  await db.prepare(
    "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)"
  ).bind(tokenHash, userId, now + SESSION_TTL_SECONDS, now).run();
  return token;
}

async function currentUser(request, env) {
  const token = cookieValue(request, SESSION_COOKIE);
  if (!token || !env.DB) return null;
  const tokenHash = await sha256(token);
  const now = Math.floor(Date.now() / 1000);
  return env.DB.prepare(
    `SELECT u.id, u.username, u.full_name, u.phone, u.role
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ? AND u.is_active = 1`
  ).bind(tokenHash, now).first();
}

async function loginKey(identifier, ip) {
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

async function handleApi(request, env, url) {
  const { pathname, searchParams } = url;
  const method = request.method.toUpperCase();

  if (method === "GET" && pathname === "/api/health") {
    return json({ ok: true, app: "NDR BEAUTY", environment: env.APP_ENV, timestamp: new Date().toISOString() });
  }

  if (method === "POST" && pathname === "/api/admin/bootstrap") {
    const setupKey = env.ADMIN_SETUP_KEY;
    if (!setupKey) return error(404, "راه‌اندازی اولیه در دسترس نیست.");
    if (request.headers.get("X-Admin-Setup-Key") !== setupKey) return error(403, "کلید راه‌اندازی معتبر نیست.");
    if (!env.DB) return error(503, "پایگاه داده متصل نیست.");
    const body = await readJson(request);
    const password = String(body?.password || "");
    if (!password || password.length > 1024) return error(400, "رمز مدیر معتبر نیست.");
    const existing = await env.DB.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").first();
    if (existing) return error(409, "مدیر قبلاً ساخته شده است.");
    const username = env.ADMIN_USERNAME || "AhoraXY0";
    const now = Math.floor(Date.now() / 1000);
    const passwordHash = await hashPassword(password);
    const result = await env.DB.prepare(
      "INSERT INTO users (username, full_name, password_hash, role, is_active, created_at, updated_at) VALUES (?, ?, ?, 'admin', 1, ?, ?)"
    ).bind(username, "مدیر فروشگاه", passwordHash, now, now).run();
    const token = await createSession(env.DB, result.meta.last_row_id);
    return json({ ok: true, user: { username, role: "admin" } }, 201, { "Set-Cookie": sessionCookie(token) });
  }

  if (method === "POST" && pathname === "/api/auth/register") {
    if (!env.DB) return error(503, "پایگاه داده متصل نیست.");
    const body = await readJson(request);
    if (!body) return error(400, "درخواست نامعتبر است.");
    const fullName = String(body.fullName || "").trim();
    const phone = String(body.phone || "").trim();
    const password = String(body.password || "");
    if (fullName.length < 2 || fullName.length > 100) return error(400, "نام و نام خانوادگی معتبر نیست.");
    if (!/^09\d{9}$/.test(phone)) return error(400, "شماره موبایل معتبر نیست.");
    if (!password || password.length > 128) return error(400, "رمز عبور معتبر نیست.");
    const existing = await env.DB.prepare("SELECT id FROM users WHERE phone = ? OR username = ?").bind(phone, phone).first();
    if (existing) return error(409, "این شماره موبایل قبلاً ثبت شده است.");
    const now = Math.floor(Date.now() / 1000);
    const passwordHash = await hashPassword(password);
    const result = await env.DB.prepare(
      "INSERT INTO users (username, full_name, phone, password_hash, role, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, 'customer', 1, ?, ?)"
    ).bind(phone, fullName, phone, passwordHash, now, now).run();
    const token = await createSession(env.DB, result.meta.last_row_id);
    return json({ ok: true, user: { fullName, phone, role: "customer" } }, 201, { "Set-Cookie": sessionCookie(token) });
  }

  if (method === "POST" && pathname === "/api/auth/login") {
    if (!env.DB) return error(503, "پایگاه داده متصل نیست.");
    const body = await readJson(request);
    if (!body) return error(400, "درخواست نامعتبر است.");
    const identifier = String(body.identifier || "").trim();
    const password = String(body.password || "");
    if (!identifier || !password || identifier.length > 128 || password.length > 128) {
      return error(400, "نام کاربری یا رمز عبور نامعتبر است.");
    }
    const now = Math.floor(Date.now() / 1000);
    const key = await loginKey(identifier, request.headers.get("CF-Connecting-IP"));
    if (await isLoginBlocked(env.DB, key, now)) {
      return error(429, "تلاش‌های ورود بیش از حد مجاز است. بعداً دوباره تلاش کنید.");
    }
    const user = await env.DB.prepare(
      "SELECT id, username, full_name, phone, password_hash, role FROM users WHERE (username = ? OR phone = ?) AND is_active = 1 LIMIT 1"
    ).bind(identifier, identifier).first();
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      await recordLoginFailure(env.DB, key, now);
      return error(401, "نام کاربری یا رمز عبور اشتباه است.");
    }
    await env.DB.prepare("DELETE FROM login_attempts WHERE attempt_key = ?").bind(key).run();
    const token = await createSession(env.DB, user.id);
    return json({ ok: true, user: { username: user.username, fullName: user.full_name, phone: user.phone, role: user.role } }, 200, { "Set-Cookie": sessionCookie(token) });
  }

  if (method === "GET" && pathname === "/api/auth/me") {
    const user = await currentUser(request, env);
    if (!user) return error(401, "برای ادامه وارد حساب شوید.");
    return json({ ok: true, user });
  }

  if (method === "POST" && pathname === "/api/auth/change-password") {
    if (!env.DB) return error(503, "پایگاه داده متصل نیست.");
    const user = await currentUser(request, env);
    if (!user) return error(401, "برای ادامه وارد حساب شوید.");
    const body = await readJson(request);
    if (!body) return error(400, "درخواست نامعتبر است.");
    const currentPassword = String(body.currentPassword || "");
    const newPassword = String(body.newPassword || "");
    if (!newPassword || newPassword.length > 1024) return error(400, "رمز جدید معتبر نیست.");
    const account = await env.DB.prepare("SELECT password_hash FROM users WHERE id = ?").bind(user.id).first();
    if (!account || !(await verifyPassword(currentPassword, account.password_hash))) return error(401, "رمز فعلی صحیح نیست.");
    const passwordHash = await hashPassword(newPassword);
    await env.DB.prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?")
      .bind(passwordHash, Math.floor(Date.now() / 1000), user.id).run();
    const token = cookieValue(request, SESSION_COOKIE);
    const tokenHash = await sha256(token);
    await env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?")
      .bind(user.id, tokenHash).run();
    return json({ ok: true, message: "رمز عبور با موفقیت تغییر کرد." });
  }

  if (method === "POST" && pathname === "/api/auth/logout") {
    const token = cookieValue(request, SESSION_COOKIE);
    if (token && env.DB) {
      await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
    }
    return json({ ok: true }, 200, { "Set-Cookie": sessionCookie("", 0) });
  }

  if (method === "GET" && pathname === "/api/storefront/settings") {
    if (!env.DB) return error(503, "پایگاه داده متصل نیست.");
    const result = await env.DB.prepare("SELECT key, value_json FROM store_settings").all();
    const raw = {};
    const names = {
      store_name: "storeName", support_phone: "supportPhone", shipping_fee_toman: "shippingFeeToman",
      bank_name: "bankName", bank_owner: "bankOwner", bank_card: "bankCard",
      bank_account: "bankAccount", bank_iban: "bankIban", delivery_note: "deliveryNote", visual_builder: "visualBuilder"
    };
    for (const row of result.results || []) {
      const key = names[row.key] || row.key;
      try { raw[key] = JSON.parse(row.value_json); } catch { raw[key] = null; }
    }
    return json({
      ok: true,
      settings: {
        storeName: raw.storeName || "NDR BEAUTY",
        supportPhone: raw.supportPhone || "",
        shippingFeeToman: Number(raw.shippingFeeToman || 0),
        bankName: raw.bankName || "",
        bankOwner: raw.bankOwner || "",
        bankCard: raw.bankCard || "",
        bankAccount: raw.bankAccount || "",
        bankIban: raw.bankIban || "",
        deliveryNote: raw.deliveryNote || "",
        visualBuilder: raw.visualBuilder || null
      }
    });
  }

  if (method === "GET" && pathname === "/api/products") {
    if (!env.DB) return error(503, "پایگاه داده متصل نیست.");
    const category = searchParams.get("category");
    const search = searchParams.get("q");
    let query = "SELECT id, name, slug, description, category, brand, price_toman, compare_at_price_toman, stock_quantity, min_order_quantity, image_url, is_featured FROM products WHERE is_active = 1";
    const params = [];
    if (category) { query += " AND category = ?"; params.push(category); }
    if (search) { query += " AND (name LIKE ? OR description LIKE ?)"; params.push(`%${search.slice(0, 80)}%`, `%${search.slice(0, 80)}%`); }
    query += " ORDER BY is_featured DESC, created_at DESC LIMIT 1000";
    const result = await env.DB.prepare(query).bind(...params).all();
    return json({ ok: true, products: result.results || [] });
  }

  if (method === "GET" && pathname === "/api/orders") {
    const user = await currentUser(request, env);
    if (!user) return error(401, "برای مشاهده سفارش‌ها وارد حساب شوید.");
    const result = await env.DB.prepare(
      "SELECT id, order_number, subtotal_toman, shipping_toman, discount_toman, total_toman, status, created_at, updated_at FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 100"
    ).bind(user.id).all();
    return json({ ok: true, orders: result.results || [] });
  }

  if (method === "POST" && pathname === "/api/orders") {
    const user = await currentUser(request, env);
    if (!user) return error(401, "برای ثبت سفارش ابتدا وارد حساب شوید.");
    if (!env.DB) return error(503, "پایگاه داده متصل نیست.");
    const body = await readJson(request);
    if (!body || !Array.isArray(body.items) || body.items.length < 1 || body.items.length > 30) {
      return error(400, "سبد خرید معتبر نیست.");
    }
    const customerName = String(body.customerName || user.full_name || "").trim();
    const customerPhone = String(body.customerPhone || user.phone || "").trim();
    const shippingAddress = String(body.shippingAddress || "").trim();
    const postalCode = String(body.postalCode || "").trim();
    if (customerName.length < 2 || customerName.length > 100) return error(400, "نام گیرنده معتبر نیست.");
    if (!/^09\d{9}$/.test(customerPhone)) return error(400, "شماره موبایل گیرنده معتبر نیست.");
    if (shippingAddress.length < 10 || shippingAddress.length > 500) return error(400, "نشانی ارسال باید بین ۱۰ تا ۵۰۰ نویسه باشد.");
    if (postalCode && !/^\d{10}$/.test(postalCode)) return error(400, "کد پستی باید ۱۰ رقم باشد.");

    const quantities = new Map();
    for (const item of body.items) {
      const productId = String(item?.productId || "").trim();
      const quantity = Number(item?.quantity);
      if (!productId || productId.length > 100 || !Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
        return error(400, "یکی از اقلام سبد خرید معتبر نیست.");
      }
      quantities.set(productId, (quantities.get(productId) || 0) + quantity);
    }
    if (quantities.size > 20) return error(400, "حداکثر ۲۰ محصول متفاوت در هر سفارش مجاز است.");
    if ([...quantities.values()].some(quantity => quantity > 20)) return error(400, "تعداد هر محصول در سفارش نمی‌تواند بیشتر از ۲۰ باشد.");

    const items = [];
    let subtotal = 0;
    for (const [productId, quantity] of quantities) {
      const product = await env.DB.prepare(
        "SELECT id, name, price_toman, cost_toman, stock_quantity, min_order_quantity FROM products WHERE id = ? AND is_active = 1"
      ).bind(productId).first();
      if (!product) return error(409, "یکی از محصولات دیگر در دسترس نیست.");
      if (quantity < Number(product.min_order_quantity || 1)) return error(409, `حداقل تعداد خرید محصول «${product.name}» ${product.min_order_quantity} عدد است.`);
      if (product.stock_quantity < quantity) return error(409, `موجودی محصول «${product.name}» کافی نیست.`);
      const lineTotal = product.price_toman * quantity;
      if (!Number.isSafeInteger(lineTotal) || !Number.isSafeInteger(subtotal + lineTotal)) return error(400, "مبلغ سفارش بیش از حد مجاز است.");
      subtotal += lineTotal;
      items.push({ productId, name: product.name, unitPrice: product.price_toman, unitCost: product.cost_toman, quantity, lineTotal });
    }

    let shipping = 0;
    const shippingSetting = await env.DB.prepare("SELECT value_json FROM store_settings WHERE key = 'shipping_fee_toman'").first();
    if (shippingSetting?.value_json) {
      try {
        const value = Number(JSON.parse(shippingSetting.value_json));
        if (Number.isSafeInteger(value) && value >= 0) shipping = value;
      } catch {}
    }
    const total = subtotal + shipping;
    if (!Number.isSafeInteger(total)) return error(400, "مبلغ نهایی سفارش معتبر نیست.");

    const id = crypto.randomUUID();
    const trackingToken = randomToken();
    const trackingHash = await sha256(trackingToken);
    const now = Math.floor(Date.now() / 1000);
    const orderNumber = `NDR-${now.toString().slice(-8)}-${randomToken().slice(0, 5).toUpperCase()}`;
    const statements = [
      env.DB.prepare(
        `INSERT INTO orders
         (id, order_number, user_id, customer_name, customer_phone, shipping_address, postal_code,
          subtotal_toman, shipping_toman, discount_toman, total_toman, status, stock_deducted,
          tracking_token_hash, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'pending_payment', 0, ?, ?, ?)`
      ).bind(id, orderNumber, user.id, customerName, customerPhone, shippingAddress, postalCode, subtotal, shipping, total, trackingHash, now, now),
      ...items.map(item => env.DB.prepare(
        "INSERT INTO order_items (order_id, product_id, product_name, unit_price_toman, unit_cost_toman, quantity, line_total_toman) VALUES (?, ?, ?, ?, ?, ?, ?)"
      ).bind(id, item.productId, item.name, item.unitPrice, item.unitCost, item.quantity, item.lineTotal))
    ];
    await env.DB.batch(statements);
    return json({
      ok: true,
      order: { id, orderNumber, subtotalToman: subtotal, shippingToman: shipping, totalToman: total, status: "pending_payment" },
      trackingToken
    }, 201);
  }

  const customerReceiptMatch = pathname.match(new RegExp("^/api/orders/([^/]+)/receipt$"));
  if (method === "POST" && customerReceiptMatch) {
    const user = await currentUser(request, env);
    if (!user) return error(401, "برای ارسال رسید وارد حساب شوید.");
    const orderId = decodeURIComponent(customerReceiptMatch[1]);
    const order = await env.DB.prepare(
      "SELECT id, status FROM orders WHERE id = ? AND user_id = ?"
    ).bind(orderId, user.id).first();
    if (!order) return error(404, "سفارش پیدا نشد.");
    if (!["pending_payment", "payment_review"].includes(order.status)) {
      return error(409, "برای این سفارش امکان ارسال رسید وجود ندارد.");
    }
    const body = await readJson(request);
    const contentType = String(body?.contentType || "");
    const dataBase64 = String(body?.dataBase64 || "");
    const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
    if (!allowedTypes.has(contentType) || !dataBase64 || dataBase64.length > 960000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(dataBase64)) {
      return error(400, "فایل رسید باید تصویر JPG، PNG یا WebP و حداکثر ۷۰۰ کیلوبایت باشد.");
    }
    let bytes;
    try {
      const binary = atob(dataBase64);
      bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    } catch { return error(400, "محتوای فایل رسید معتبر نیست."); }
    if (bytes.length < 16 || bytes.length > 700 * 1024) return error(400, "حجم فایل رسید مجاز نیست.");
    const isPng = bytes.length >= 8 && [137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v);
    const isJpeg = bytes.length >= 3 && bytes[0]===255 && bytes[1]===216 && bytes[2]===255;
    const isWebp = bytes.length >= 12 && String.fromCharCode(...bytes.slice(0,4))==="RIFF" && String.fromCharCode(...bytes.slice(8,12))==="WEBP";
    if (!(contentType === "image/png" && isPng) &&
        !(contentType === "image/jpeg" && isJpeg) &&
        !(contentType === "image/webp" && isWebp)) {
      return error(400, "نوع واقعی فایل با پسوند اعلام‌شده مطابقت ندارد.");
    }
    const pendingReceipt = await env.DB.prepare(
      "SELECT id FROM payment_receipts WHERE order_id = ? AND status = 'pending' LIMIT 1"
    ).bind(orderId).first();
    if (pendingReceipt) return error(409, "برای این سفارش یک رسید در انتظار بررسی وجود دارد.");

    const receiptId = crypto.randomUUID();
    const now = Math.floor(Date.now() / 1000);
    try {
      await env.DB.prepare(
        "INSERT INTO payment_receipts (id, order_id, object_key, content_type, file_size, data_base64, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)"
      ).bind(receiptId, orderId, receiptId, contentType, bytes.length, dataBase64, now).run();
    } catch (insertError) {
      if (String(insertError?.message || insertError).includes("idx_one_pending_receipt_per_order") ||
          String(insertError?.message || insertError).includes("UNIQUE constraint failed")) {
        return error(409, "برای این سفارش یک رسید در انتظار بررسی وجود دارد.");
      }
      throw insertError;
    }
    const orderUpdated = await env.DB.prepare(
      "UPDATE orders SET status = 'payment_review', updated_at = ? WHERE id = ? AND user_id = ? AND status IN ('pending_payment','payment_review')"
    ).bind(now, orderId, user.id).run();
    if (!orderUpdated.meta.changes) {
      await env.DB.prepare("DELETE FROM payment_receipts WHERE id = ? AND status = 'pending'").bind(receiptId).run();
      return error(409, "وضعیت سفارش تغییر کرده است؛ صفحه را تازه‌سازی کنید.");
    }
    return json({ ok: true, receiptId, status: "pending" }, 201);
  }

  const customerOrderMatch = pathname.match(new RegExp("^/api/orders/([^/]+)$"));
  if (method === "GET" && customerOrderMatch) {
    const user = await currentUser(request, env);
    if (!user) return error(401, "برای مشاهده سفارش وارد حساب شوید.");
    const id = decodeURIComponent(customerOrderMatch[1]);
    const order = await env.DB.prepare(
      "SELECT id, order_number, customer_name, customer_phone, shipping_address, postal_code, subtotal_toman, shipping_toman, discount_toman, total_toman, status, created_at FROM orders WHERE id = ? AND user_id = ?"
    ).bind(id, user.id).first();
    if (!order) return error(404, "سفارش پیدا نشد.");
    const items = await env.DB.prepare(
      "SELECT product_name, unit_price_toman, quantity, line_total_toman FROM order_items WHERE order_id = ?"
    ).bind(id).all();
    return json({ ok: true, order, items: items.results || [] });
  }

  if (method === "POST" && pathname === "/api/stock-inquiries") {
    const body = await readJson(request);
    const productName = String(body?.productName || "").trim().slice(0,180);
    const customerName = String(body?.customerName || "").trim().slice(0,100);
    const customerPhone = String(body?.customerPhone || "").trim();
    const message = String(body?.message || "").trim().slice(0,500);
    if (productName.length<2 || customerName.length<2 || !/^09[0-9]{9}$/.test(customerPhone)) return error(400,"اطلاعات درخواست معتبر نیست.");
    const id=randomToken().slice(0,24), now=Math.floor(Date.now()/1000);
    await env.DB.prepare("INSERT INTO stock_inquiries (id,product_name,customer_name,customer_phone,message,status,created_at) VALUES (?,?,?,?,?,'pending',?)").bind(id,productName,customerName,customerPhone,message,now).run();
    return json({ok:true,id});
  }
  const productMatch = pathname.match(new RegExp("^/api/admin/products/([^/]+)$"));
  const orderMatch = pathname.match(new RegExp("^/api/admin/orders/([^/]+)$"));
  const knownAdminRoute =
    pathname === "/api/admin/products" ||
    pathname === "/api/admin/dashboard" ||
    pathname === "/api/admin/orders" ||
    pathname === "/api/admin/customers" ||
    pathname === "/api/admin/settings" ||
    pathname === "/api/admin/receipts" ||
    pathname === "/api/admin/stock-inquiries" ||
    Boolean(pathname.match(new RegExp("^/api/admin/stock-inquiries/([^/]+)$"))) ||
    pathname === "/api/admin/pricing-bulk" ||
    Boolean(pathname.match(new RegExp("^/api/admin/receipts/([^/]+)/image$"))) ||
    Boolean(pathname.match(new RegExp("^/api/admin/receipts/([^/]+)$"))) ||
    Boolean(productMatch) ||
    Boolean(orderMatch);
  if (!knownAdminRoute) return error(404, "API endpoint not found");

  const adminUser = await currentUser(request, env);
  if (!adminUser || adminUser.role !== "admin") return error(403, "دسترسی مدیر لازم است.");

  if (method === "GET" && pathname === "/api/admin/stock-inquiries") {
    const result=await env.DB.prepare("SELECT id,product_name,customer_name,customer_phone,message,status,created_at FROM stock_inquiries ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END,created_at DESC LIMIT 300").all();
    return json({ok:true,stockInquiries:result.results||[]});
  }
  const inquiryMatch=pathname.match(new RegExp("^/api/admin/stock-inquiries/([^/]+)$"));
  if(method==="PATCH" && inquiryMatch){const body=await readJson(request);if(body?.status!=="reviewed")return error(400,"وضعیت معتبر نیست.");const result=await env.DB.prepare("UPDATE stock_inquiries SET status='reviewed',reviewed_at=? WHERE id=? AND status='pending'").bind(Math.floor(Date.now()/1000),decodeURIComponent(inquiryMatch[1])).run();if(!result.meta.changes)return error(404,"درخواست پیدا نشد.");return json({ok:true});}
  const adminReceiptImageMatch = pathname.match(new RegExp("^/api/admin/receipts/([^/]+)/image$"));
  if (method === "GET" && adminReceiptImageMatch) {
    const receipt = await env.DB.prepare(
      "SELECT content_type, data_base64 FROM payment_receipts WHERE id = ?"
    ).bind(decodeURIComponent(adminReceiptImageMatch[1])).first();
    if (!receipt || !receipt.data_base64) return error(404, "تصویر رسید پیدا نشد.");
    const bytes = base64ToBytes(receipt.data_base64);
    return new Response(bytes, { headers: {
      "Content-Type": receipt.content_type,
      "Content-Length": String(bytes.length),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline"
    }});
  }

  if (method === "GET" && pathname === "/api/admin/receipts") {
    const result = await env.DB.prepare(
      `SELECT r.id, r.order_id, r.content_type, r.file_size, r.status, r.review_note, r.created_at,
              o.order_number, o.customer_name, o.customer_phone, o.total_toman
       FROM payment_receipts r JOIN orders o ON o.id = r.order_id
       WHERE r.status = 'pending'
       ORDER BY r.created_at DESC LIMIT 5`
    ).all();
    return json({ ok: true, receipts: result.results || [] });
  }

  const adminReceiptMatch = pathname.match(new RegExp("^/api/admin/receipts/([^/]+)$"));
  if (adminReceiptMatch && method === "PATCH") {
    const body = await readJson(request);
    const status = String(body?.status || "");
    const reviewNote = String(body?.reviewNote || "").slice(0, 300);
    if (!["approved", "rejected"].includes(status)) return error(400, "نتیجه بررسی رسید معتبر نیست.");
    const receiptId = decodeURIComponent(adminReceiptMatch[1]);
    const receipt = await env.DB.prepare("SELECT id, order_id, status FROM payment_receipts WHERE id = ?").bind(receiptId).first();
    if (!receipt) return error(404, "رسید پیدا نشد.");
    if (receipt.status !== "pending") return error(409, "این رسید قبلاً بررسی شده است.");
    const order = await env.DB.prepare("SELECT id, status, stock_deducted FROM orders WHERE id = ?").bind(receipt.order_id).first();
    if (!order || order.status !== "payment_review") return error(409, "وضعیت سفارش برای بررسی رسید معتبر نیست.");

    const now = Math.floor(Date.now() / 1000);
    let reservedItems = [];
    if (status === "approved" && !order.stock_deducted) {
      const itemsResult = await env.DB.prepare(
        "SELECT product_id, quantity FROM order_items WHERE order_id = ? AND product_id IS NOT NULL"
      ).bind(order.id).all();
      const items = itemsResult.results || [];
      const stockResults = items.length ? await env.DB.batch(items.map(item => env.DB.prepare(
        "UPDATE products SET stock_quantity = stock_quantity - ?, updated_at = ? WHERE id = ? AND stock_quantity >= ?"
      ).bind(item.quantity, now, item.product_id, item.quantity))) : [];
      const failed = stockResults.some(result => !result.meta?.changes);
      if (failed) {
        const rollback = stockResults.map((result, index) => result.meta?.changes
          ? env.DB.prepare("UPDATE products SET stock_quantity = stock_quantity + ?, updated_at = ? WHERE id = ?")
              .bind(items[index].quantity, now, items[index].product_id)
          : null).filter(Boolean);
        if (rollback.length) await env.DB.batch(rollback);
        return error(409, "موجودی کافی برای تأیید این سفارش وجود ندارد؛ قبل از تأیید پرداخت، موجودی را بررسی کنید.");
      }
      reservedItems = items;
    }

    const nextOrderStatus = status === "approved" ? "paid" : "pending_payment";
    const nextStockDeducted = status === "approved" ? 1 : order.stock_deducted;
    const orderUpdated = await env.DB.prepare(
      "UPDATE orders SET status = ?, stock_deducted = ?, updated_at = ? WHERE id = ? AND status = 'payment_review' AND stock_deducted = ?"
    ).bind(nextOrderStatus, nextStockDeducted, now, order.id, order.stock_deducted).run();
    if (!orderUpdated.meta.changes) {
      if (reservedItems.length) await env.DB.batch(reservedItems.map(item => env.DB.prepare(
        "UPDATE products SET stock_quantity = stock_quantity + ?, updated_at = ? WHERE id = ?"
      ).bind(item.quantity, now, item.product_id)));
      return error(409, "سفارش هم‌زمان تغییر کرده است؛ رسید بررسی نشد.");
    }

    const reviewed = await env.DB.prepare(
      "UPDATE payment_receipts SET status = ?, reviewed_by = ?, review_note = ?, reviewed_at = ? WHERE id = ? AND status = 'pending'"
    ).bind(status, adminUser.id, reviewNote, now, receiptId).run();
    if (!reviewed.meta.changes) {
      await env.DB.prepare(
        "UPDATE orders SET status = 'payment_review', stock_deducted = ?, updated_at = ? WHERE id = ? AND status = ?"
      ).bind(order.stock_deducted, now, order.id, nextOrderStatus).run();
      if (reservedItems.length) await env.DB.batch(reservedItems.map(item => env.DB.prepare(
        "UPDATE products SET stock_quantity = stock_quantity + ?, updated_at = ? WHERE id = ?"
      ).bind(item.quantity, now, item.product_id)));
      return error(409, "این رسید هم‌زمان توسط مدیر دیگری بررسی شده است.");
    }

    await env.DB.prepare(
      "INSERT INTO admin_audit_logs (admin_user_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, 'payment_receipt_reviewed', 'payment_receipt', ?, ?, ?)"
    ).bind(adminUser.id, receiptId, JSON.stringify({ status, reviewNote, stockReserved: reservedItems.length }), now).run();
    return json({ ok: true, orderStatus: nextOrderStatus });
  }

  if (method === "GET" && pathname === "/api/admin/settings") {
    const result = await env.DB.prepare("SELECT key, value_json FROM store_settings").all();
    const settings = {};
    const names = {
      store_name: "storeName", support_phone: "supportPhone", shipping_fee_toman: "shippingFeeToman",
      bank_name: "bankName", bank_owner: "bankOwner", bank_card: "bankCard",
      bank_account: "bankAccount", bank_iban: "bankIban", delivery_note: "deliveryNote", visual_builder: "visualBuilder"
    };
    for (const row of result.results || []) {
      try { settings[names[row.key] || row.key] = JSON.parse(row.value_json); } catch { settings[names[row.key] || row.key] = null; }
    }
    return json({ ok: true, settings });
  }

  if (method === "PUT" && pathname === "/api/admin/settings") {
    const body = await readJson(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) return error(400, "درخواست تنظیمات معتبر نیست.");
    const allowed = {
      storeName: "store_name",
      supportPhone: "support_phone",
      shippingFeeToman: "shipping_fee_toman",
      bankName: "bank_name",
      bankOwner: "bank_owner",
      bankCard: "bank_card",
      bankAccount: "bank_account",
      bankIban: "bank_iban",
      deliveryNote: "delivery_note",
      visualBuilder: "visual_builder"
    };
    const entries = Object.entries(body).filter(([key]) => allowed[key]);
    if (!entries.length) return error(400, "هیچ تنظیم قابل ذخیره‌ای ارسال نشده است.");
    const now = Math.floor(Date.now() / 1000);
    const statements = [];
    for (const [key, value] of entries) {
      if (key === "shippingFeeToman") {
        if (!Number.isSafeInteger(value) || value < 0 || value > 100000000) return error(400, "هزینه ارسال معتبر نیست.");
      } else if (key === "visualBuilder") {
        if (!value || typeof value !== "object" || Array.isArray(value) || JSON.stringify(value).length > 12000) return error(400, "تنظیمات طراحی معتبر نیست.");
        const allowedSections = new Set(["hero", "benefits", "categories", "products", "promo", "about"]);
        const textLimits = { heading: 140, heroText: 500, announcement: 160, promoHeading: 140, promoText: 300, footerText: 200, menuHome: 40, menuShop: 40, menuAbout: 40, menuContact: 40 };
        for (const [field, max] of Object.entries(textLimits)) if (value[field] !== undefined && (typeof value[field] !== "string" || value[field].length > max)) return error(400, "یکی از متن‌های سایت‌ساز معتبر نیست.");
        if (value.accent !== undefined && !/^#[0-9a-fA-F]{6}$/.test(value.accent)) return error(400, "رنگ اصلی معتبر نیست.");
        if (value.background !== undefined && !/^#[0-9a-fA-F]{6}$/.test(value.background)) return error(400, "رنگ پس‌زمینه معتبر نیست.");
        if (value.fontFamily !== undefined && !["vazirmatn", "system", "serif"].includes(value.fontFamily)) return error(400, "فونت انتخابی معتبر نیست.");
        if (value.fontScale !== undefined && (!Number.isFinite(value.fontScale) || value.fontScale < 0.9 || value.fontScale > 1.2)) return error(400, "اندازه فونت معتبر نیست.");
        if (value.spacingScale !== undefined && (!Number.isFinite(value.spacingScale) || value.spacingScale < 0.8 || value.spacingScale > 1.3)) return error(400, "فاصله بخش‌ها معتبر نیست.");
        if (value.heroImageUrl !== undefined && value.heroImageUrl !== "") { try { if (new URL(value.heroImageUrl).protocol !== "https:") return error(400, "تصویر بنر باید HTTPS باشد."); } catch { return error(400, "نشانی تصویر بنر معتبر نیست."); } }
        if (value.sections !== undefined && (!Array.isArray(value.sections) || value.sections.length > 6 || value.sections.some(item => !allowedSections.has(item)))) return error(400, "ترتیب بخش‌های صفحه معتبر نیست.");
        if (value.hidden !== undefined && (!Array.isArray(value.hidden) || value.hidden.some(item => !allowedSections.has(item)))) return error(400, "بخش‌های مخفی معتبر نیستند.");
      } else if (typeof value !== "string" || value.length > 300) {
        return error(400, "یکی از مقادیر تنظیمات معتبر نیست.");
      }
      statements.push(env.DB.prepare(
        "INSERT INTO store_settings (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at"
      ).bind(allowed[key], JSON.stringify(value), now));
    }
    await env.DB.batch(statements);
    await env.DB.prepare(
      "INSERT INTO admin_audit_logs (admin_user_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, 'store_settings_updated', 'store', 'settings', ?, ?)"
    ).bind(adminUser.id, JSON.stringify({ keys: entries.map(([key]) => key) }), now).run();
    return json({ ok: true });
  }

  if (pathname === "/api/admin/pricing-bulk" && method === "POST") {
    const body = await readJson(request);
    const action = String(body?.action || "preview");
    if (!body || typeof body !== "object" || Array.isArray(body)) return error(400, "درخواست قیمت‌گذاری معتبر نیست.");
    if (action === "undo") {
      const last = await env.DB.prepare(
        "SELECT id, details_json FROM admin_audit_logs WHERE action = 'bulk_price_update' AND entity_type = 'products' ORDER BY id DESC LIMIT 1"
      ).first();
      if (!last) return error(404, "عملیات گروهی برای بازگردانی پیدا نشد.");
      let details;
      try { details = JSON.parse(last.details_json || "{}"); } catch { return error(500, "اطلاعات بازگردانی قابل خواندن نیست."); }
      if (details.undone) return error(409, "آخرین عملیات گروهی قبلاً بازگردانی شده است.");
      const rows = Array.isArray(details.rows) ? details.rows : [];
      if (!rows.length || rows.length > 900) return error(409, "اطلاعات عملیات قبلی معتبر نیست.");
      const integrity = await env.DB.prepare(
        "SELECT COUNT(*) AS mismatch FROM json_each(?) AS j LEFT JOIN products p ON p.id = json_extract(j.value, '$.id') WHERE p.id IS NULL OR p.price_toman != CAST(json_extract(j.value, '$.newPrice') AS INTEGER)"
      ).bind(JSON.stringify(rows)).first();
      if (Number(integrity?.mismatch || 0) > 0) return error(409, "قیمت بعضی محصولات بعد از عملیات گروهی تغییر کرده است؛ برای جلوگیری از بازنویسی، بازگردانی لغو شد.");
      const now = Math.floor(Date.now() / 1000);
      await env.DB.batch([
        env.DB.prepare(
          "UPDATE products SET price_toman = CAST(json_extract(j.value, '$.oldPrice') AS INTEGER), updated_at = ? FROM json_each(?) AS j WHERE products.id = json_extract(j.value, '$.id') AND products.price_toman = CAST(json_extract(j.value, '$.newPrice') AS INTEGER)"
        ).bind(now, JSON.stringify(rows)),
        env.DB.prepare(
          "UPDATE admin_audit_logs SET details_json = json_set(details_json, '$.undone', json('true')) WHERE id = ? AND action = 'bulk_price_update'"
        ).bind(last.id)
      ]);
      await env.DB.prepare(
        "INSERT INTO admin_audit_logs (admin_user_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, 'bulk_price_undo', 'products', ?, ?, ?)"
      ).bind(adminUser.id, String(last.id), JSON.stringify({ restored: rows.length }), now).run();
      return json({ ok: true, restored: rows.length });
    }
    const mode = String(body.mode || "");
    const direction = String(body.direction || "");
    const amount = Number(body.amount);
    const category = String(body.category || "").trim();
    const productIds = Array.isArray(body.productIds) ? [...new Set(body.productIds.map(String))] : [];
    if (!["fixed", "percent"].includes(mode) || !["increase", "decrease"].includes(direction) ||
        !Number.isSafeInteger(amount) || amount < 1 || amount > (mode === "percent" ? 100 : 100000000000) ||
        category.length > 80 || productIds.length > 900 || productIds.some(id => !id || id.length > 80)) {
      return error(400, "پارامترهای افزایش یا کاهش قیمت معتبر نیست.");
    }
    const clauses = ["price_toman > 0"];
    const params = [];
    if (category) { clauses.push("category = ?"); params.push(category); }
    if (productIds.length) { clauses.push("id IN (" + productIds.map(() => "?").join(",") + ")"); params.push(...productIds); }
    const where = clauses.join(" AND ");
    const rowsResult = await env.DB.prepare(
      "SELECT id, name, category, price_toman FROM products WHERE " + where + " ORDER BY name LIMIT 901"
    ).bind(...params).all();
    const rows = rowsResult.results || [];
    if (rows.length > 900) return error(413, "برای ایمنی، هر عملیات گروهی حداکثر روی ۹۰۰ محصول انجام می‌شود.");
    const calculate = price => {
      const delta = mode === "fixed" ? amount : Math.round(price * amount / 100);
      return Math.max(0, direction === "increase" ? price + delta : price - delta);
    };
    const preview = rows.map(row => ({ id: row.id, name: row.name, category: row.category, oldPrice: row.price_toman, newPrice: calculate(row.price_toman) }));
    if (action === "preview") return json({ ok: true, count: preview.length, rows: preview, totalOldToman: preview.reduce((n,r)=>n+r.oldPrice,0), totalNewToman: preview.reduce((n,r)=>n+r.newPrice,0) });
    if (action !== "apply" || body.confirm !== true) return error(400, "برای ثبت تغییرات، تأیید صریح لازم است.");
    if (!preview.length) return error(400, "محصولی با این شرایط برای تغییر قیمت پیدا نشد.");
    if (!Array.isArray(body.expected) || body.expected.length !== preview.length) return error(409, "فهرست محصولات از زمان پیش‌نمایش تغییر کرده است؛ دوباره پیش‌نمایش بگیرید.");
    const expected = new Map(body.expected.map(row => [String(row.id), Number(row.oldPrice)]));
    if (preview.some(row => expected.get(row.id) !== row.oldPrice)) return error(409, "قیمت بعضی محصولات از زمان پیش‌نمایش تغییر کرده است؛ دوباره پیش‌نمایش بگیرید.");
    const operationId = crypto.randomUUID();
    const now = Math.floor(Date.now() / 1000);
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO admin_audit_logs (admin_user_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, 'bulk_price_update', 'products', ?, ?, ?)"
      ).bind(adminUser.id, operationId, JSON.stringify({ mode, direction, amount, rows: preview, undone: false }), now),
      env.DB.prepare(
        "UPDATE products SET price_toman = CAST(json_extract(j.value, '$.newPrice') AS INTEGER), updated_at = ? FROM json_each(?) AS j WHERE products.id = json_extract(j.value, '$.id') AND products.price_toman = CAST(json_extract(j.value, '$.oldPrice') AS INTEGER)"
      ).bind(now, JSON.stringify(preview))
    ]);
    return json({ ok: true, operationId, updated: preview.length });
  }

  if (method === "GET" && pathname === "/api/admin/dashboard") {
    const [products, customers, orders, revenue, lowStock, margin] = await Promise.all([
      env.DB.prepare("SELECT COUNT(*) AS count FROM products WHERE is_active = 1").first(),
      env.DB.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'customer' AND is_active = 1").first(),
      env.DB.prepare("SELECT COUNT(*) AS count FROM orders").first(),
      env.DB.prepare("SELECT COALESCE(SUM(total_toman), 0) AS total FROM orders WHERE status IN ('paid','processing','shipped','delivered')").first(),
      env.DB.prepare("SELECT COUNT(*) AS count FROM products WHERE is_active = 1 AND stock_quantity <= 5").first(),
      env.DB.prepare(`SELECT
        COALESCE(SUM(CASE WHEN oi.unit_cost_toman IS NOT NULL THEN oi.line_total_toman - (oi.unit_cost_toman * oi.quantity) ELSE 0 END), 0) AS gross_margin,
        COALESCE(SUM(CASE WHEN oi.unit_cost_toman IS NULL THEN oi.quantity ELSE 0 END), 0) AS quantity_without_cost
        FROM order_items oi JOIN orders o ON o.id = oi.order_id
        WHERE o.status IN ('paid','processing','shipped','delivered')`).first()
    ]);
    const statusRows = await env.DB.prepare("SELECT status, COUNT(*) AS count FROM orders GROUP BY status").all();
    return json({
      ok: true,
      stats: {
        activeProducts: products?.count || 0,
        customers: customers?.count || 0,
        orders: orders?.count || 0,
        confirmedRevenueToman: revenue?.total || 0,
        grossProductMarginToman: margin?.gross_margin || 0,
        quantityWithoutCost: margin?.quantity_without_cost || 0,
        lowStockProducts: lowStock?.count || 0,
        ordersByStatus: statusRows.results || []
      }
    });
  }

  if (method === "GET" && pathname === "/api/admin/orders") {
    const result = await env.DB.prepare(
      `SELECT o.id, o.order_number, o.customer_name, o.customer_phone, o.shipping_address, o.postal_code,
              o.subtotal_toman, o.shipping_toman, o.total_toman,
              o.status, o.created_at, o.updated_at,
              (SELECT COUNT(*) FROM order_items i WHERE i.order_id = o.id) AS item_count,
              (SELECT COUNT(*) FROM payment_receipts r WHERE r.order_id = o.id AND r.status = 'pending') AS pending_receipts
       FROM orders o ORDER BY o.created_at DESC LIMIT 300`
    ).all();
    return json({ ok: true, orders: result.results || [] });
  }

  if (method === "GET" && pathname === "/api/admin/customers") {
    const result = await env.DB.prepare(
      `SELECT u.id, u.full_name, u.phone, u.created_at,
              COUNT(o.id) AS order_count,
              COALESCE(SUM(CASE WHEN o.status IN ('paid','processing','shipped','delivered') THEN o.total_toman ELSE 0 END), 0) AS confirmed_spend_toman
       FROM users u LEFT JOIN orders o ON o.user_id = u.id
       WHERE u.role = 'customer' AND u.is_active = 1
       GROUP BY u.id ORDER BY u.created_at DESC LIMIT 500`
    ).all();
    return json({ ok: true, customers: result.results || [] });
  }

  if (method === "GET" && pathname === "/api/admin/products") {
    const result = await env.DB.prepare("SELECT * FROM products ORDER BY created_at DESC LIMIT 1200").all();
    return json({ ok: true, products: result.results || [] });
  }

  if (method === "POST" && pathname === "/api/admin/products/import-supplier") {
    const body = await readJson(request);
    const page = Number(body?.page || 1);
    if (!Number.isInteger(page) || page < 1 || page > 100) return error(400, "شماره صفحه معتبر نیست.");

    let response;
    try {
      const supplierUrl = new URL("https://stararayeshi.com/wp-json/wc/store/v1/products");
      supplierUrl.searchParams.set("per_page", "100");
      supplierUrl.searchParams.set("page", String(page));
      supplierUrl.searchParams.set("exclude", "541");
      response = await fetch(supplierUrl, {
        headers: { Accept: "application/json", "User-Agent": "NDR-BEAUTY-Catalogue-Sync/1.0" },
        signal: AbortSignal.timeout(12000)
      });
    } catch {
      return error(502, "ارتباط با کاتالوگ تأمین‌کننده برقرار نشد؛ دوباره تلاش کنید.");
    }
    if (!response.ok) return error(502, `دریافت کاتالوگ تأمین‌کننده ناموفق بود (HTTP ${response.status}).`);
    let products;
    try { products = await response.json(); } catch { return error(502, "پاسخ کاتالوگ تأمین‌کننده قابل خواندن نیست."); }
    if (!Array.isArray(products)) return error(502, "ساختار کاتالوگ تأمین‌کننده معتبر نیست.");
    const totalPages = Math.max(page, Math.min(100, Number(response.headers.get("X-WP-TotalPages") || (products.length === 100 ? page + 1 : page))));
    const normalized = products.map(product => {
      const categories = Array.isArray(product.categories) ? product.categories.map(item => String(item?.name || "").trim()).filter(Boolean) : [];
      const rawCategory = categories.join(" / ") || String(product.name || "");
      const key = rawCategory.toLowerCase();
      let category = "سایر محصولات";
      if (/eye|چشم|eyeliner|mascara|shadow/.test(key)) category = "آرایش چشم";
      else if (/face|صورت|concealer|foundation|blush|powder/.test(key)) category = "آرایش صورت";
      else if (/lip|لب|gloss|lipstick|liner/.test(key)) category = "آرایش لب";
      else if (/accessor|ابزار|اکسسوری|brush|sponge|puff|آرایشگاه/.test(key)) category = "ابزار و اکسسوری";
      else if (/hair|مو|شامپو|ماسک مو|روغن مو|سرم مو|skincare|cream|serum|cleanser|skin|پوست/.test(key)) category = /hair|مو|شامپو/.test(key) ? "مراقبت مو" : "مراقبت پوست";
      else if (/perfume|عطر|بهداشت|hygiene|personal care|اسپری|بادی اسپلش/.test(key)) category = "عطر و بهداشت";
      const name = String(product.name || "").trim().slice(0, 180);
      const sku = String(product.sku || product.id || "").trim().slice(0, 80);
      let supplierUrl = "";
      try {
        const candidate = new URL(String(product.permalink || ""));
        if (candidate.protocol === "https:" && candidate.hostname === "stararayeshi.com") supplierUrl = candidate.href;
      } catch {}
      return { name, category, sku, supplierUrl };
    }).filter(product => product.name.length >= 2 && product.supplierUrl);

    if (products.length && !normalized.length) return error(502, "محصولات دریافتی قابل پردازش نیستند.");
    const now = Math.floor(Date.now() / 1000);
    const statements = normalized.map(product => {
      const id = crypto.randomUUID();
      const slugPart = product.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 70);
      const slug = `${id.slice(0, 8)}-${slugPart || "product"}`;
      return env.DB.prepare(
        `INSERT INTO products
         (id, name, slug, description, category, brand, sku, price_toman, compare_at_price_toman, cost_toman, stock_quantity, image_url, supplier_url, is_active, is_featured, created_at, updated_at)
         SELECT ?, ?, ?, '', ?, '', ?, 0, NULL, NULL, 0, '', ?, 0, 0, ?, ?
         WHERE NOT EXISTS (SELECT 1 FROM products WHERE supplier_url = ? OR (name = ? COLLATE NOCASE AND category = ? COLLATE NOCASE))`
      ).bind(id, product.name, slug, product.category, product.sku, product.supplierUrl, now, now, product.supplierUrl, product.name, product.category);
    });
    let imported = 0;
    for (let offset = 0; offset < statements.length; offset += 50) {
      const results = await env.DB.batch(statements.slice(offset, offset + 50));
      imported += results.reduce((sum, result) => sum + Number(result.meta?.changes || 0), 0);
    }
    return json({
      ok: true,
      page,
      pages: totalPages,
      received: products.length,
      imported,
      skipped: products.length - imported,
      hasMore: page < totalPages,
      note: "نام، دسته‌بندی، شناسه و لینک منبع ثبت شد؛ قیمت فروش، موجودی، توضیحات و تصاویر عمداً خالی ماندند."
    });
  }

  if (method === "POST" && pathname === "/api/admin/products/import") {
    const body = await readJson(request);
    const rows = body?.products;
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > 50) {
      return error(400, "هر بار باید بین ۱ تا ۵۰ محصول وارد شود.");
    }
    const normalized = [];
    for (const row of rows) {
      const name = String(row?.name || "").trim();
      const category = String(row?.category || "").trim();
      const description = String(row?.description || "");
      const brand = String(row?.brand || "").trim();
      const sku = String(row?.sku || "").trim();
      const imageUrl = String(row?.imageUrl || "").trim();
      const cost = row?.costToman == null || row.costToman === "" ? null : Number(row.costToman);
      let safeImageUrl = !imageUrl;
      if (imageUrl) {
        try { safeImageUrl = new URL(imageUrl).protocol === "https:"; } catch { safeImageUrl = false; }
      }
      if (name.length < 2 || name.length > 180 || category.length < 2 || category.length > 80 ||
          description.length > 5000 || brand.length > 80 || sku.length > 80 ||
          !safeImageUrl || (cost !== null && (!Number.isSafeInteger(cost) || cost < 0 || cost > 100000000000))) {
        return error(400, "یکی از ردیف‌های فایل معتبر نیست؛ نام، دسته‌بندی، قیمت خرید و تصویر را بررسی کنید.");
      }
      normalized.push({ name, category, description, brand, sku, imageUrl, cost });
    }
    const now = Math.floor(Date.now() / 1000);
    const statements = normalized.map(row => {
      const id = crypto.randomUUID();
      const slugPart = row.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 70);
      const slug = `${id.slice(0, 8)}-${slugPart || "product"}`;
      return env.DB.prepare(
        `INSERT INTO products
         (id, name, slug, description, category, brand, sku, price_toman, compare_at_price_toman, cost_toman, stock_quantity, image_url, is_active, is_featured, created_at, updated_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, 0, ?, 0, 0, ?, ?
         WHERE NOT EXISTS (SELECT 1 FROM products WHERE name = ? COLLATE NOCASE AND brand = ? COLLATE NOCASE AND category = ? COLLATE NOCASE)`
      ).bind(id, row.name, slug, row.description, row.category, row.brand, row.sku, row.cost, row.imageUrl, now, now, row.name, row.brand, row.category);
    });
    const results = await env.DB.batch(statements);
    const imported = results.reduce((sum, result) => sum + Number(result.meta?.changes || 0), 0);
    return json({ ok: true, received: rows.length, imported, skipped: rows.length - imported, requiresPricing: imported });
  }

  if (method === "POST" && pathname === "/api/admin/products") {
    const body = await readJson(request);
    if (!body) return error(400, "درخواست نامعتبر است.");
    const name = String(body.name || "").trim();
    const category = String(body.category || "").trim();
    const price = Number(body.priceToman);
    const stock = Number(body.stockQuantity ?? 0);
    const compare = body.compareAtPriceToman == null ? null : Number(body.compareAtPriceToman);
    const cost = body.costToman == null ? null : Number(body.costToman);
    const minOrderQuantity = Number(body.minOrderQuantity ?? 1);
    const description = String(body.description || "");
    const brand = String(body.brand || "");
    const sku = String(body.sku || "");
    const imageUrl = String(body.imageUrl || "").trim();
    let safeImageUrl = !imageUrl;
    if (imageUrl) {
      try { safeImageUrl = new URL(imageUrl).protocol === "https:"; } catch { safeImageUrl = false; }
    }
    if (name.length < 2 || name.length > 180 || category.length < 2 || category.length > 80 ||
        description.length > 5000 || brand.length > 80 || sku.length > 80 ||
        !safeImageUrl || !Number.isSafeInteger(price) || price < 1 || price > 100000000000 ||
        !Number.isSafeInteger(stock) || stock < 0 || stock > 1000000 ||
        (compare !== null && (!Number.isSafeInteger(compare) || compare < 0 || compare > 100000000000)) ||
        (cost !== null && (!Number.isSafeInteger(cost) || cost < 0 || cost > 100000000000)) ||
        !Number.isSafeInteger(minOrderQuantity) || minOrderQuantity < 1 || minOrderQuantity > 20) {
      return error(400, "اطلاعات محصول معتبر نیست؛ حداقل خرید باید بین ۱ تا ۲۰ باشد و تصویر باید HTTPS باشد.");
    }
    const id = crypto.randomUUID();
    const slugPart = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 80);
    const slug = `${id.slice(0, 8)}-${slugPart || "product"}`;
    const now = Math.floor(Date.now() / 1000);
    await env.DB.prepare(
      `INSERT INTO products
       (id, name, slug, description, category, brand, sku, price_toman, compare_at_price_toman, cost_toman, stock_quantity, image_url, min_order_quantity, is_active, is_featured, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      id, name, slug, description, category, brand,
      sku, price, compare, cost, stock, imageUrl, minOrderQuantity,
      body.isActive === false ? 0 : 1, body.isFeatured ? 1 : 0, now, now
    ).run();
    return json({ ok: true, id }, 201);
  }

  if (productMatch && method === "PATCH") {
    const body = await readJson(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) return error(400, "درخواست نامعتبر است.");
    const allowed = {
      name: "name", description: "description", category: "category", brand: "brand",
      sku: "sku", priceToman: "price_toman", compareAtPriceToman: "compare_at_price_toman",
      costToman: "cost_toman", stockQuantity: "stock_quantity", minOrderQuantity: "min_order_quantity", imageUrl: "image_url",
      isActive: "is_active", isFeatured: "is_featured"
    };
    const entries = Object.entries(body).filter(([key]) => allowed[key]);
    if (!entries.length) return error(400, "هیچ فیلد قابل ویرایشی ارسال نشده است.");
    if (body.isActive === true) {
      const currentProduct = await env.DB.prepare("SELECT price_toman FROM products WHERE id = ?").bind(decodeURIComponent(productMatch[1])).first();
      if (!currentProduct) return error(404, "محصول پیدا نشد.");
      const effectivePrice = body.priceToman === undefined ? currentProduct.price_toman : body.priceToman;
      if (!Number.isSafeInteger(effectivePrice) || effectivePrice < 1) {
        return error(409, "برای فعال‌کردن محصول ابتدا قیمت فروش را تعیین کنید.");
      }
    }
    const numericKeys = new Set(["priceToman", "compareAtPriceToman", "costToman", "stockQuantity", "minOrderQuantity"]);
    const nullableNumeric = new Set(["compareAtPriceToman", "costToman"]);
    const booleanKeys = new Set(["isActive", "isFeatured"]);
    for (const [key, value] of entries) {
      if (numericKeys.has(key) && !(nullableNumeric.has(key) && value === null) && (!Number.isSafeInteger(value) || value < 0 || value > 100000000000)) return error(400, "مقدار عددی محصول معتبر نیست.");
      if (key === "priceToman" && value < 1) return error(400, "قیمت فروش باید بیشتر از صفر باشد.");
      if (key === "stockQuantity" && value > 1000000) return error(400, "موجودی واردشده بیش از حد مجاز است.");
      if (key === "minOrderQuantity" && (value < 1 || value > 20)) return error(400, "حداقل خرید باید بین ۱ تا ۲۰ باشد.");
      if (booleanKeys.has(key) && typeof value !== "boolean") return error(400, "مقدار وضعیت محصول معتبر نیست.");
      if (key === "name" && (typeof value !== "string" || value.trim().length < 2 || value.length > 180)) return error(400, "نام محصول معتبر نیست.");
      if (key === "category" && (typeof value !== "string" || value.trim().length < 2 || value.length > 80)) return error(400, "دسته‌بندی محصول معتبر نیست.");
      if (key === "description" && (typeof value !== "string" || value.length > 5000)) return error(400, "توضیحات محصول بیش از حد طولانی است.");
      if (key === "brand" && (typeof value !== "string" || value.length > 80)) return error(400, "نام برند معتبر نیست.");
      if (key === "sku" && (typeof value !== "string" || value.length > 80)) return error(400, "شناسه محصول معتبر نیست.");
      if (key === "imageUrl") {
        if (typeof value !== "string" || value.length > 2048) return error(400, "نشانی تصویر معتبر نیست.");
        if (value.trim()) { try { if (new URL(value).protocol !== "https:") return error(400, "نشانی تصویر باید HTTPS باشد."); } catch { return error(400, "نشانی تصویر معتبر نیست."); } }
      }
    }
    const sets = entries.map(([key]) => `${allowed[key]} = ?`);
    const values = entries.map(([key, value]) => booleanKeys.has(key) ? (value ? 1 : 0) : value);
    sets.push("updated_at = ?");
    values.push(Math.floor(Date.now() / 1000), decodeURIComponent(productMatch[1]));
    const result = await env.DB.prepare(`UPDATE products SET ${sets.join(", ")} WHERE id = ?`).bind(...values).run();
    if (!result.meta.changes) return error(404, "محصول پیدا نشد.");
    return json({ ok: true });
  }

  if (orderMatch && method === "PATCH") {
    const body = await readJson(request);
    const allowedStatuses = new Set(["processing", "shipped", "delivered", "cancelled", "refunded"]);
    const status = String(body?.status || "");
    if (!allowedStatuses.has(status)) return error(400, "وضعیت سفارش معتبر نیست. تأیید پرداخت فقط از بخش بررسی رسید انجام می‌شود.");
    const orderId = decodeURIComponent(orderMatch[1]);
    const order = await env.DB.prepare("SELECT id, status, stock_deducted FROM orders WHERE id = ?").bind(orderId).first();
    if (!order) return error(404, "سفارش پیدا نشد.");
    if (status === "processing" && order.status !== "paid") {
      return error(409, "ابتدا باید رسید پرداخت تأیید شود.");
    }
    if (status === "shipped" && order.status !== "processing") {
      return error(409, "فقط سفارش در حال آماده‌سازی قابل ارسال است.");
    }
    if (status === "delivered" && order.status !== "shipped") {
      return error(409, "فقط سفارش ارسال‌شده قابل ثبت به‌عنوان تحویل‌شده است.");
    }
    if (status === "refunded" && !["paid", "processing", "shipped", "delivered"].includes(order.status)) {
      return error(409, "فقط سفارش پرداخت‌شده قابل ثبت به‌عنوان مرجوعی است.");
    }
    if (status === "cancelled" && !["pending_payment", "payment_review", "paid", "processing"].includes(order.status)) {
      return error(409, "این سفارش در وضعیت فعلی قابل لغو نیست.");
    }
    if (["processing", "shipped", "delivered"].includes(status) && !order.stock_deducted && order.status !== "paid") {
      return error(409, "قبل از آماده‌سازی یا ارسال، پرداخت سفارش باید تأیید شود.");
    }
    if (["shipped", "delivered"].includes(status) && !order.stock_deducted) {
      return error(409, "برای ارسال سفارش، ابتدا موجودی سفارش باید کسر شود.");
    }
    const now = Math.floor(Date.now() / 1000);
    const itemsResult = await env.DB.prepare(
      "SELECT product_id, quantity FROM order_items WHERE order_id = ? AND product_id IS NOT NULL"
    ).bind(orderId).all();
    const items = itemsResult.results || [];

    if (status === "processing" && !order.stock_deducted) {
      const statements = items.map(item => env.DB.prepare(
        "UPDATE products SET stock_quantity = stock_quantity - ?, updated_at = ? WHERE id = ? AND is_active = 1 AND stock_quantity >= ?"
      ).bind(item.quantity, now, item.product_id, item.quantity));
      const results = statements.length ? await env.DB.batch(statements) : [];
      const failed = results.some(result => !result.meta?.changes);
      if (failed) {
        const rollback = results.map((result, index) => result.meta?.changes
          ? env.DB.prepare("UPDATE products SET stock_quantity = stock_quantity + ?, updated_at = ? WHERE id = ?")
              .bind(items[index].quantity, now, items[index].product_id)
          : null).filter(Boolean);
        if (rollback.length) await env.DB.batch(rollback);
        return error(409, "موجودی یکی از محصولات کافی نیست؛ سفارش به مرحله آماده‌سازی نرفت.");
      }
      const updated = await env.DB.prepare(
        "UPDATE orders SET status = ?, stock_deducted = 1, updated_at = ? WHERE id = ? AND stock_deducted = 0 AND status = 'paid'"
      ).bind(status, now, orderId).run();
      if (!updated.meta.changes) {
        if (items.length) await env.DB.batch(items.map(item => env.DB.prepare(
          "UPDATE products SET stock_quantity = stock_quantity + ?, updated_at = ? WHERE id = ?"
        ).bind(item.quantity, now, item.product_id)));
        return error(409, "سفارش هم‌زمان تغییر کرده است؛ دوباره تلاش کنید.");
      }
    } else if (status === "cancelled" && order.stock_deducted) {
      const statements = [
        env.DB.prepare(
          "UPDATE orders SET status = ?, stock_deducted = 0, updated_at = ? WHERE id = ? AND stock_deducted = 1 AND status = ?"
        ).bind(status, now, orderId, order.status),
        ...items.map(item => env.DB.prepare(
          "UPDATE products SET stock_quantity = stock_quantity + ?, updated_at = ? WHERE id = ?"
        ).bind(item.quantity, now, item.product_id))
      ];
      const results = await env.DB.batch(statements);
      if (!results[0]?.meta?.changes) {
        if (items.length) await env.DB.batch(items.map(item => env.DB.prepare(
          "UPDATE products SET stock_quantity = stock_quantity - ?, updated_at = ? WHERE id = ?"
        ).bind(item.quantity, now, item.product_id)));
        return error(409, "سفارش هم‌زمان تغییر کرده است؛ دوباره تلاش کنید.");
      }
    } else {
      const updated = await env.DB.prepare("UPDATE orders SET status = ?, updated_at = ? WHERE id = ? AND status = ?")
        .bind(status, now, orderId, order.status).run();
      if (!updated.meta.changes) return error(409, "وضعیت سفارش هم‌زمان تغییر کرده است؛ فهرست را تازه‌سازی کنید.");
    }

    if (status === "cancelled") {
      await env.DB.prepare(
        "UPDATE payment_receipts SET status = 'rejected', reviewed_by = ?, review_note = 'سفارش لغو شد.', reviewed_at = ? WHERE order_id = ? AND status = 'pending'"
      ).bind(adminUser.id, now, orderId).run();
    }

    await env.DB.prepare(
      "INSERT INTO admin_audit_logs (admin_user_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, ?, 'order', ?, ?, ?)"
    ).bind(adminUser.id, "order_status_changed", orderId, JSON.stringify({ from: order.status, to: status }), now).run();
    return json({ ok: true });
  }

  if (productMatch && method === "DELETE") {
    const result = await env.DB.prepare(
      "UPDATE products SET is_active = 0, updated_at = ? WHERE id = ?"
    ).bind(Math.floor(Date.now() / 1000), decodeURIComponent(productMatch[1])).run();
    if (!result.meta.changes) return error(404, "محصول پیدا نشد.");
    return json({ ok: true });
  }

  return error(404, "API endpoint not found");
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      if (url.pathname === "/image") {
        const source = url.searchParams.get("src");
        const width = Number(url.searchParams.get("w") || 640);
        if (!source || ![320, 640, 960, 1280].includes(width)) {
          return secureResponse(error(400, "Invalid image request"));
        }
        let sourceUrl;
        try { sourceUrl = new URL(source); } catch { return secureResponse(error(400, "Invalid image URL")); }
        const allowedHost = sourceUrl.hostname === "stararayeshi.com" || sourceUrl.hostname === "images.unsplash.com";
        if (sourceUrl.protocol !== "https:" || !allowedHost ||
            (sourceUrl.hostname === "stararayeshi.com" && !sourceUrl.pathname.startsWith("/wp-content/uploads/"))) {
          return secureResponse(error(403, "Image source is not allowed"));
        }
        const imageResponse = await fetch(sourceUrl.toString(), {
          cf: { image: { width, fit: "scale-down", format: "webp", quality: 80 } }
        });
        if (!imageResponse.ok) return secureResponse(error(502, "Image source could not be optimized"));
        const headers = new Headers(imageResponse.headers);
        headers.set("Content-Type", "image/webp");
        headers.set("Cache-Control", "public, max-age=31536000, immutable");
        headers.set("X-Content-Type-Options", "nosniff");
        return secureResponse(new Response(imageResponse.body, { status: 200, headers }));
      }
      if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
        return secureResponse(await handleApi(request, env, url));
      }
      if (env.ASSETS?.fetch) return secureResponse(await env.ASSETS.fetch(request));
      return secureResponse(error(404, "Not found"));
    } catch (err) {
      console.error("Worker error:", err);
      return error(500, "Internal server error");
    }
  }
};
