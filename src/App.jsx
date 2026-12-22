import { useEffect, useMemo, useState } from "react";

const categories = ["مراقبت پوست", "مراقبت مو", "آرایش صورت", "آرایش چشم", "آرایش لب", "ابزار و اکسسوری", "عطر و بهداشت", "سایر محصولات"];
const money = (value) => new Intl.NumberFormat("fa-IR").format(Number(value || 0)) + " تومان";
const optimizedImageUrl = (source, width = 640) =>
  source ? `/image?src=${encodeURIComponent(source)}&w=${width}` : "";
const request = async (url, options = {}) => {
  const response = await fetch(url, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "خطا در ارتباط با سرور");
  return data;
};

function normalizeProductCategory(value) {
  const category = String(value || "").trim();
  const key = category.toLowerCase();
  if (/eye|چشم|eyeliner|mascara|shadow/.test(key)) return "آرایش چشم";
  if (/face|صورت|concealer|foundation|blush|powder/.test(key)) return "آرایش صورت";
  if (/lip|لب|gloss|lipstick|liner/.test(key)) return "آرایش لب";
  if (/accessor|ابزار|اکسسوری|brush|sponge|puff/.test(key)) return "ابزار و اکسسوری";
  if (/skin|پوست|skincare|cream|serum|cleanser/.test(key)) return "مراقبت پوست";
  if (/perfume|عطر|بهداشت|hygiene|personal care/.test(key)) return "عطر و بهداشت";
  return category;
}

function parseCsv(text) {
  const firstLine = text.split(/\r?\n/, 1)[0] || "";
  const delimiter = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ";" : ",";
  const rows = [];
  let row = [], field = "", quoted = false;
  const input = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted && char === '"' && input[i + 1] === '"') { field += '"'; i++; }
    else if (char === '"') quoted = !quoted;
    else if (!quoted && char === delimiter) { row.push(field.trim()); field = ""; }
    else if (!quoted && (char === "\n" || char === "\r")) {
      if (char === "\r" && input[i + 1] === "\n") i++;
      row.push(field.trim()); field = "";
      if (row.some(value => value !== "")) rows.push(row);
      row = [];
    } else field += char;
  }
  row.push(field.trim());
  if (row.some(value => value !== "")) rows.push(row);
  if (rows.length < 2) throw new Error("فایل CSV خالی است یا ردیفی برای واردکردن ندارد.");
  const headers = rows.shift().map(value => value.toLowerCase().replace(/\s+/g, " ").trim());
  const find = (...names) => headers.findIndex(header => names.includes(header));
  const nameIndex = find("name", "product name", "product_name", "title", "نام", "نام محصول", "عنوان");
  const categoryIndex = find("category", "categories", "دسته", "دسته بندی", "دسته‌بندی", "گروه");
  if (nameIndex < 0 || categoryIndex < 0) throw new Error("ستون‌های نام محصول و دسته‌بندی در فایل پیدا نشد.");
  const brandIndex = find("brand", "brands", "brand(s)", "برند");
  const skuIndex = find("sku", "code", "کد", "شناسه");
  const costIndex = find("supplier_price", "cost", "cost_toman", "purchase_price", "regular price", "price", "قیمت", "قیمت خرید", "قیمت تأمین کننده", "قیمت تامین کننده");
  const imageIndex = find("image_url", "image", "images", "تصویر", "عکس", "لینک تصویر");
  const descriptionIndex = find("description", "short description", "توضیحات", "شرح");
  const toNumber = value => {
    const digits = String(value || "").replace(/[۰-۹]/g, d => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g, d => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[^0-9]/g, "");
    return digits ? Number(digits) : null;
  };
  const categoryFromExport = value => {
    const parts = String(value || "").split(",").flatMap(group => group.split(/[>\\/]/)).map(part => part.trim()).filter(Boolean);
    const known = ["مراقبت پوست", "آرایش صورت", "آرایش چشم", "آرایش لب", "ابزار و اکسسوری", "عطر و بهداشت"];
    for (const part of parts.reverse()) {
      const normalized = normalizeProductCategory(part);
      if (known.includes(normalized)) return normalized;
    }
    return normalizeProductCategory(parts[0] || "");
  };
  return rows.map((values, index) => {
    const get = column => column < 0 ? "" : (values[column] || "");
    return {
      name: get(nameIndex),
      category: categoryFromExport(get(categoryIndex)),
      brand: get(brandIndex).split(",")[0].trim(),
      sku: get(skuIndex) || `STAR-${index + 1}`,
      costToman: toNumber(get(costIndex)),
      imageUrl: get(imageIndex).split(",")[0].trim(),
      description: get(descriptionIndex)
    };
  }).filter(row => row.name && row.category);
}

function Brand() {
  return <a className="brand" href="/" aria-label="NDR BEAUTY">
    <span className="brand-name">NDR BEAUTY</span>
    <span className="brand-subtitle">زیبایی، با انتخابی هوشمندانه</span>
  </a>;
}

function AuthLayout({ title, subtitle, children, footer }) {
  return <main className="auth-page">
    <div className="auth-card">
      <Brand />
      <span className="eyebrow">NDR BEAUTY ACCOUNT</span>
      <h1>{title}</h1>
      <p className="auth-subtitle">{subtitle}</p>
      {children}
      <div className="auth-footer">{footer}</div>
    </div>
  </main>;
}

function LoginPage({ admin = false }) {
  const [identifier, setIdentifier] = useState(admin ? "AhoraXY0" : "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const result = await request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ identifier, password })
      });
      if (admin && result.user?.role !== "admin") throw new Error("این حساب دسترسی مدیریت ندارد.");
      if (!admin && result.user?.role === "admin") {
        window.location.assign("/ahoraxy/dashboard");
      } else {
        window.location.assign(admin ? "/ahoraxy/dashboard" : "/account");
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return <AuthLayout
    title={admin ? "ورود مدیریت" : "ورود به حساب کاربری"}
    subtitle={admin ? "برای ورود به پنل مدیریت اطلاعات مدیر را وارد کنید." : "برای مشاهده حساب و پیگیری سفارش‌ها وارد شوید."}
    footer={admin ? <><a href="/ahoraxy/setup">راه‌اندازی اولیه مدیر</a><span> · </span><a href="/">بازگشت به فروشگاه</a></> : <>حساب ندارید؟ <a href="/register">ثبت‌نام کنید</a></>}
  >
    <form className="auth-form" onSubmit={submit}>
      <label>{admin ? "نام کاربری" : "شماره موبایل"}
        <input required autoComplete="username" value={identifier} onChange={e => setIdentifier(e.target.value)} placeholder={admin ? "نام کاربری مدیر" : "09xxxxxxxxx"} />
      </label>
      <label>رمز عبور
        <input required type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} placeholder="رمز عبور" />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="primary-button auth-submit" disabled={busy}>{busy ? "در حال بررسی..." : "ورود"}</button>
    </form>
  </AuthLayout>;
}

function RegisterPage() {
  const [form, setForm] = useState({ fullName: "", phone: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function change(key, value) { setForm(current => ({ ...current, [key]: value })); }
  async function submit(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await request("/api/auth/register", { method: "POST", body: JSON.stringify(form) });
      window.location.assign("/account");
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  return <AuthLayout title="ساخت حساب کاربری" subtitle="برای ثبت سفارش و پیگیری خرید، حساب خود را بسازید." footer={<>قبلاً ثبت‌نام کرده‌اید؟ <a href="/login">ورود به حساب</a></>}>
    <form className="auth-form" onSubmit={submit}>
      <label>نام و نام خانوادگی<input required minLength="2" maxLength="100" value={form.fullName} onChange={e => change("fullName", e.target.value)} /></label>
      <label>شماره موبایل<input required inputMode="numeric" pattern="09[0-9]{9}" placeholder="09xxxxxxxxx" value={form.phone} onChange={e => change("phone", e.target.value)} /></label>
      <label>رمز عبور<input required type="password" maxLength="128" autoComplete="new-password" value={form.password} onChange={e => change("password", e.target.value)} /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="primary-button auth-submit" disabled={busy}>{busy ? "در حال ثبت..." : "ثبت‌نام"}</button>
    </form>
  </AuthLayout>;
}

function AdminSetupPage() {
  const [setupKey, setSetupKey] = useState("");
  const [password, setPassword] = useState("");
  const [repeatPassword, setRepeatPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError("");
    if (password !== repeatPassword) {
      setError("تکرار رمز عبور یکسان نیست.");
      return;
    }
    setBusy(true);
    try {
      await request("/api/admin/bootstrap", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Admin-Setup-Key": setupKey },
        body: JSON.stringify({ password })
      });
      window.location.assign("/ahoraxy/dashboard");
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  return <AuthLayout title="راه‌اندازی مدیر" subtitle="نام کاربری مدیر ثابت است؛ رمز عبور را خودتان انتخاب می‌کنید. این مرحله فقط یک بار انجام می‌شود." footer={<a href="/ahoraxy">بازگشت به ورود مدیریت</a>}>
    <form className="auth-form" onSubmit={submit}>
      <label>نام کاربری مدیر<input value="AhoraXY0" readOnly /></label>
      <label>کلید یک‌بارمصرف راه‌اندازی<input required type="password" autoComplete="off" value={setupKey} onChange={e => setSetupKey(e.target.value)} /></label>
      <label>رمز عبور مدیر<input required type="password" maxLength="1024" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} /></label>
      <label>تکرار رمز عبور<input required type="password" maxLength="1024" autoComplete="new-password" value={repeatPassword} onChange={e => setRepeatPassword(e.target.value)} /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="primary-button auth-submit" disabled={busy}>{busy ? "در حال راه‌اندازی..." : "ساخت حساب مدیر"}</button>
    </form>
  </AuthLayout>;
}

function CustomerAccount() {
  const [user, setUser] = useState(null);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [uploadingOrderId, setUploadingOrderId] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      const [me, data] = await Promise.all([request("/api/auth/me"), request("/api/orders")]);
      setUser(me.user);
      setOrders(data.orders || []);
    } catch (e) {
      if (e.message.includes("وارد حساب")) window.location.assign("/login");
      else setError(e.message);
    } finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  async function uploadReceipt(event, orderId) {
    const file = event.target.files?.[0];
    if (!file) return;
    setError(""); setNotice("");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 700 * 1024) {
      setError("فقط تصویر JPG، PNG یا WebP تا حداکثر ۷۰۰ کیلوبایت پذیرفته می‌شود.");
      event.target.value = "";
      return;
    }
    setUploadingOrderId(orderId);
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      await request(`/api/orders/${encodeURIComponent(orderId)}/receipt`, {
        method: "POST",
        body: JSON.stringify({ contentType: file.type, dataBase64: btoa(binary) })
      });
      setNotice("رسید ارسال شد و در انتظار بررسی مدیریت است.");
      await load();
    } catch (e) { setError(e.message); }
    finally { setUploadingOrderId(""); event.target.value = ""; }
  }

  async function logout() {
    await request("/api/auth/logout", { method: "POST", body: "{}" }).catch(() => {});
    window.location.assign("/");
  }

  return <main className="admin-shell">
    <header className="admin-topbar"><Brand /><div className="admin-user"><span>{user?.full_name || "حساب کاربری"}</span><button className="secondary-button" onClick={logout}>خروج</button><a href="/">بازگشت به فروشگاه</a></div></header>
    <div className="admin-content">
      <div className="admin-heading"><div><span className="eyebrow">MY ACCOUNT</span><h1>حساب کاربری من</h1><p>مشاهده سفارش‌ها و ارسال رسید پرداخت</p></div><div className="admin-stat"><strong>{orders.length.toLocaleString("fa-IR")}</strong><span>سفارش ثبت‌شده</span></div></div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="form-success" role="status">{notice}</p>}
      {loading ? <p>در حال دریافت اطلاعات...</p> : orders.length === 0 ? <section className="admin-panel"><p className="admin-empty">هنوز سفارشی ثبت نکرده‌اید.</p><a className="primary-button" href="/#products">مشاهده محصولات</a></section> :
        <section className="admin-panel"><h2>سفارش‌های من</h2><div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>شماره سفارش</th><th>تاریخ ثبت</th><th>مبلغ</th><th>وضعیت</th><th>رسید پرداخت</th></tr></thead><tbody>
          {orders.map(order => <tr key={order.id}>
            <td>{order.order_number}</td>
            <td>{new Date(order.created_at * 1000).toLocaleDateString("fa-IR")}</td>
            <td>{money(order.total_toman)}</td>
            <td>{({ pending_payment: "در انتظار پرداخت", payment_review: "در انتظار بررسی پرداخت", paid: "پرداخت‌شده", processing: "در حال آماده‌سازی", shipped: "ارسال‌شده", delivered: "تحویل‌شده", cancelled: "لغوشده", refunded: "مرجوع‌شده" })[order.status] || order.status}</td>
            <td>{order.status === "pending_payment" ? <label className="customer-receipt-upload">{uploadingOrderId === order.id ? "در حال ارسال..." : "ارسال تصویر رسید"}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploadingOrderId === order.id} onChange={e => uploadReceipt(e, order.id)} /></label> : order.status === "payment_review" ? "رسید ارسال شده" : "—"}</td>
          </tr>)}
        </tbody></table></div></section>}
    </div>
  </main>;
}

function AdminDashboard() {
  const [user, setUser] = useState(null);
  const [products, setProducts] = useState([]);
  const [productStockTab, setProductStockTab] = useState("all");
  const [selectedProductIds, setSelectedProductIds] = useState([]);
  const [bulkConfig, setBulkConfig] = useState({ scope: "all", category: "", mode: "percent", direction: "increase", amount: "10" });
  const [bulkPreview, setBulkPreview] = useState(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [orders, setOrders] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [receipts, setReceipts] = useState([]);
  const [stockInquiries, setStockInquiries] = useState([]);
  const [importFile, setImportFile] = useState(null);
  const [importBusy, setImportBusy] = useState(false);
  const [importProgress, setImportProgress] = useState("");
  const [supplierSyncBusy, setSupplierSyncBusy] = useState(false);
  const [supplierSyncProgress, setSupplierSyncProgress] = useState("");
  const [stats, setStats] = useState({ activeProducts: 0, customers: 0, orders: 0, confirmedRevenueToman: 0, lowStockProducts: 0 });
  const [settings, setSettings] = useState({ storeName: "NDR BEAUTY", supportPhone: "", shippingFeeToman: 0, bankName: "", bankOwner: "", bankCard: "", bankAccount: "", bankIban: "", deliveryNote: "" });
  const [builderDraft, setBuilderDraft] = useState({ sections: ["hero", "benefits", "categories", "products", "promo", "about"], hidden: [], accent: "#b58a55", background: "#fbf8f3", fontFamily: "vazirmatn", fontScale: 1, spacingScale: 1, heading: "زیبایی تو، امضای انتخاب توست.", heroText: "دنیایی از محصولات آرایشی و مراقبتی را کشف کن و زیبایی را با انتخابی هوشمندانه تجربه کن.", announcement: "تجربه‌ای خاص از خرید محصولات زیبایی", heroImageUrl: "", menuHome: "خانه", menuShop: "فروشگاه", menuAbout: "درباره ما", menuContact: "تماس با ما", promoHeading: "زیبایی، یک حس خوب روزانه است.", promoText: "مجموعه محصولات NDR BEAUTY را کشف کن.", footerText: "زیبایی، با انتخابی هوشمندانه" });
  const [builderSaving, setBuilderSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [passwordForm, setPasswordForm] = useState({ currentPassword: "", newPassword: "", repeatPassword: "" });
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [form, setForm] = useState({ name: "", category: categories[0], priceToman: "", compareAtPriceToman: "", costToman: "", stockQuantity: "0", minOrderQuantity: "1", imageUrl: "", description: "", brand: "" });

  async function load() {
    setLoading(true);
    setError("");
    try {
      const me = await request("/api/auth/me");
      if (me.user.role !== "admin") throw new Error("دسترسی مدیر لازم است.");
      setUser(me.user);
      const [data, dashboard, orderData, customerData, settingsData, receiptData, inquiryData] = await Promise.all([
        request("/api/admin/products"),
        request("/api/admin/dashboard"),
        request("/api/admin/orders"),
        request("/api/admin/customers"),
        request("/api/admin/settings"),
        request("/api/admin/receipts"),
        request("/api/admin/stock-inquiries")
      ]);
      setProducts(data.products || []);
      setStats(dashboard.stats || {});
      setOrders(orderData.orders || []);
      setCustomers(customerData.customers || []);
      setReceipts(receiptData.receipts || []);
      setStockInquiries(inquiryData.stockInquiries || []);
      setSettings(current => ({ ...current, ...(settingsData.settings || {}) }));
      if (settingsData.settings?.visualBuilder) setBuilderDraft(current => ({ ...current, ...settingsData.settings.visualBuilder }));
    } catch (e) {
      if (/وارد حساب|دسترسی مدیر/.test(e.message)) window.location.assign("/ahoraxy");
      else setError(e.message);
    } finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);
  const visibleProducts = productStockTab === "out" ? products.filter(product => Number(product.stock_quantity || 0) <= 0) : productStockTab === "in" ? products.filter(product => Number(product.stock_quantity || 0) > 0) : products;

  async function syncSupplierCatalogue() {
    if (supplierSyncBusy) return;
    setError(""); setNotice(""); setSupplierSyncBusy(true); setSupplierSyncProgress("اتصال به کاتالوگ استار آرایشی...");
    let page = 1, imported = 0, skipped = 0, received = 0;
    try {
      while (page <= 100) {
        const result = await request("/api/admin/products/import-supplier", {
          method: "POST",
          body: JSON.stringify({ page })
        });
        imported += Number(result.imported || 0);
        skipped += Number(result.skipped || 0);
        received += Number(result.received || 0);
        setSupplierSyncProgress(`صفحه ${page.toLocaleString("fa-IR")} · ${received.toLocaleString("fa-IR")} محصول بررسی شد...`);
        if (!result.hasMore) break;
        page++;
      }
      if (page > 100) throw new Error("برای جلوگیری از اجرای نامحدود، همگام‌سازی پس از ۱۰۰ صفحه متوقف شد.");
      setNotice(`همگام‌سازی تمام شد: ${imported.toLocaleString("fa-IR")} محصول جدید ثبت شد، ${skipped.toLocaleString("fa-IR")} مورد تکراری بود. قیمت فروش و موجودی صفر است؛ محصولات تا قیمت‌گذاری و فعال‌سازی مخفی می‌مانند. تصاویر و توضیحات منبع کپی نشده‌اند.`);
      await load();
    } catch (e) {
      setError(e.message + (imported ? ` تا اینجا ${imported.toLocaleString("fa-IR")} محصول ثبت شده است.` : ""));
    } finally { setSupplierSyncBusy(false); setSupplierSyncProgress(""); }
  }


  function downloadCsvTemplate() {
    const csv = "\uFEFFname;categories;brands;sku;purchase_price;images;description\n";
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "ndr-beauty-catalogue-template.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function importCatalogue(event) {
    event.preventDefault();
    if (!importFile) { setError("ابتدا فایل CSV کاتالوگ را انتخاب کنید."); return; }
    if (importFile.size > 10 * 1024 * 1024) { setError("حجم فایل CSV نباید بیشتر از ۱۰ مگابایت باشد."); return; }
    setError(""); setNotice(""); setImportProgress(""); setImportBusy(true);
    let imported = 0, skipped = 0;
    try {
      const rows = parseCsv(await importFile.text());
      if (rows.length > 2000) throw new Error("در هر نوبت حداکثر ۲۰۰۰ محصول قابل واردکردن است.");
      for (let offset = 0; offset < rows.length; offset += 50) {
        const result = await request("/api/admin/products/import", {
          method: "POST",
          body: JSON.stringify({ products: rows.slice(offset, offset + 50) })
        });
        imported += Number(result.imported || 0);
        skipped += Number(result.skipped || 0);
        setImportProgress(`پردازش ${Math.min(offset + 50, rows.length).toLocaleString("fa-IR")} از ${rows.length.toLocaleString("fa-IR")} محصول...`);
      }
      setNotice(`${imported.toLocaleString("fa-IR")} محصول وارد شد؛ ${skipped.toLocaleString("fa-IR")} مورد تکراری رد شد. قیمت فروش را خودتان تعیین می‌کنید؛ محصولات جدید تا قیمت‌گذاری مخفی می‌مانند.`);
      setImportFile(null);
      event.currentTarget.reset();
      await load();
    } catch (e) {
      setError(e.message + (imported ? ` تا اینجا ${imported.toLocaleString("fa-IR")} محصول وارد شده است.` : ""));
    } finally { setImportBusy(false); setImportProgress(""); }
  }

  function change(key, value) { setForm(current => ({ ...current, [key]: value })); }

  async function addProduct(event) {
    event.preventDefault();
    setError(""); setNotice("");
    try {
      await request("/api/admin/products", {
        method: "POST",
        body: JSON.stringify({ ...form, priceToman: Number(form.priceToman), compareAtPriceToman: form.compareAtPriceToman === "" ? null : Number(form.compareAtPriceToman), costToman: form.costToman === "" ? null : Number(form.costToman), stockQuantity: Number(form.stockQuantity), minOrderQuantity: Number(form.minOrderQuantity) })
      });
      setForm({ name: "", category: categories[0], priceToman: "", compareAtPriceToman: "", costToman: "", stockQuantity: "0", minOrderQuantity: "1", imageUrl: "", description: "", brand: "" });
      setNotice("محصول ثبت شد.");
      await load();
    } catch (e) { setError(e.message); }
  }

  async function updateProduct(id, patch) {
    setError(""); setNotice("");
    try {
      await request(`/api/admin/products/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) });
      setNotice("تغییرات ذخیره شد.");
      await load();
    } catch (e) { setError(e.message); }
  }

  function bulkPayload(action) {
    return {
      action,
      mode: bulkConfig.mode,
      direction: bulkConfig.direction,
      amount: Number(bulkConfig.amount),
      category: bulkConfig.scope === "category" ? bulkConfig.category : "",
      productIds: bulkConfig.scope === "selected" ? selectedProductIds : []
    };
  }
  async function previewBulkPricing() {
    setBulkBusy(true); setError(""); setNotice(""); setBulkPreview(null);
    try {
      if (bulkConfig.scope === "selected" && !selectedProductIds.length) throw new Error("ابتدا حداقل یک محصول را در جدول انتخاب کنید.");
      if (bulkConfig.scope === "category" && !bulkConfig.category) throw new Error("ابتدا دسته‌بندی موردنظر را انتخاب کنید.");
      const result = await request("/api/admin/pricing-bulk", { method: "POST", body: JSON.stringify(bulkPayload("preview")) });
      setBulkPreview(result);
      if (!result.count) setNotice("محصولی با این شرایط برای تغییر قیمت پیدا نشد.");
    } catch (e) { setError(e.message); }
    finally { setBulkBusy(false); }
  }
  async function applyBulkPricing() {
    if (!bulkPreview?.rows?.length) return;
    if (!window.confirm(`قیمت ${bulkPreview.count.toLocaleString("fa-IR")} محصول تغییر کند؟ این عملیات قابل بازگردانی است.`)) return;
    setBulkBusy(true); setError(""); setNotice("");
    try {
      const result = await request("/api/admin/pricing-bulk", { method: "POST", body: JSON.stringify({ ...bulkPayload("apply"), confirm: true, expected: bulkPreview.rows.map(row => ({ id: row.id, oldPrice: row.oldPrice })) }) });
      setNotice(`قیمت ${Number(result.updated).toLocaleString("fa-IR")} محصول تغییر کرد. برای برگشت از دکمه بازگردانی استفاده کنید.`);
      setBulkPreview(null);
      setSelectedProductIds([]);
      await load();
    } catch (e) { setError(e.message); }
    finally { setBulkBusy(false); }
  }
  async function undoBulkPricing() {
    if (!window.confirm("آخرین تغییر گروهی قیمت بازگردانی شود؟ اگر قیمت محصولی بعداً دستی تغییر کرده باشد، عملیات برای جلوگیری از خراب‌شدن اطلاعات متوقف می‌شود.")) return;
    setBulkBusy(true); setError(""); setNotice("");
    try {
      const result = await request("/api/admin/pricing-bulk", { method: "POST", body: JSON.stringify({ action: "undo" }) });
      setNotice(`قیمت ${Number(result.restored).toLocaleString("fa-IR")} محصول به مقدار قبلی برگشت.`);
      setBulkPreview(null);
      await load();
    } catch (e) { setError(e.message); }
    finally { setBulkBusy(false); }
  }

  async function archiveProduct(id) {
    if (!window.confirm("این محصول از فروشگاه مخفی شود؟")) return;
    try {
      await request(`/api/admin/products/${encodeURIComponent(id)}`, { method: "DELETE" });
      setNotice("محصول از فروشگاه مخفی شد.");
      await load();
    } catch (e) { setError(e.message); }
  }

  async function updateOrderStatus(id, status) {
    setError(""); setNotice("");
    try {
      await request(`/api/admin/orders/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify({ status })
      });
      setNotice("وضعیت سفارش به‌روزرسانی شد.");
      await load();
    } catch (e) { setError(e.message); }
  }

  async function reviewReceipt(id, status) {
    setError(""); setNotice("");
    try {
      await request(`/api/admin/receipts/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify({ status })
      });
      setNotice(status === "approved" ? "رسید تأیید شد و سفارش پرداخت‌شده ثبت شد." : "رسید رد شد.");
      await load();
    } catch (e) { setError(e.message); }
  }

  async function saveSettings(event) {
    event.preventDefault();
    setError(""); setNotice("");
    try {
      await request("/api/admin/settings", { method: "PUT", body: JSON.stringify({
        ...settings,
        shippingFeeToman: Number(settings.shippingFeeToman)
      }) });
      setNotice("تنظیمات فروشگاه ذخیره شد.");
    } catch (e) { setError(e.message); }
  }

  function previewBuilder(next) {
    setBuilderDraft(next);
    document.getElementById("storefront-live-preview")?.contentWindow?.postMessage({ type: "ndr-visual-builder-preview", settings: next }, window.location.origin);
  }
  async function saveVisualBuilder() {
    setBuilderSaving(true); setError(""); setNotice("");
    try {
      await request("/api/admin/settings", { method: "PUT", body: JSON.stringify({ ...settings, visualBuilder: builderDraft, shippingFeeToman: Number(settings.shippingFeeToman) }) });
      setNotice("طراحی فروشگاه ذخیره شد.");
    } catch (e) { setError(e.message); } finally { setBuilderSaving(false); }
  }

  async function changePassword(event) {
    event.preventDefault();
    setError(""); setNotice("");
    if (passwordForm.newPassword !== passwordForm.repeatPassword) {
      setError("تکرار رمز جدید با رمز عبور یکسان نیست.");
      return;
    }
    setPasswordBusy(true);
    try {
      await request("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword: passwordForm.currentPassword, newPassword: passwordForm.newPassword })
      });
      setPasswordForm({ currentPassword: "", newPassword: "", repeatPassword: "" });
      setNotice("رمز عبور تغییر کرد. رمز جدید را در جای امن نگهداری کنید.");
    } catch (e) { setError(e.message); }
    finally { setPasswordBusy(false); }
  }

  async function logout() {
    await request("/api/auth/logout", { method: "POST", body: "{}" }).catch(() => {});
    window.location.assign("/ahoraxy");
  }

  if (loading && !user) return <main className="admin-shell"><p>در حال بررسی دسترسی...</p></main>;

  return <main className="admin-shell">
    <header className="admin-topbar"><Brand /><div className="admin-user"><span>{user?.full_name || "مدیر فروشگاه"}</span><button className="secondary-button" onClick={logout}>خروج</button><a href="/">مشاهده فروشگاه</a></div></header>
    <div className="admin-content">
      <div className="admin-heading"><div><span className="eyebrow">STORE CONTROL CENTER</span><h1>مدیریت فروشگاه</h1><p>مدیریت کاتالوگ و موجودی NDR BEAUTY</p></div><div className="admin-stat"><strong>{products.length.toLocaleString("fa-IR")}</strong><span>محصول ثبت‌شده</span></div></div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="form-success" role="status">{notice}</p>}
      <section className="admin-panel visual-builder-panel">
        <div className="panel-title"><div><span className="eyebrow">LIVE STORE DESIGNER</span><h2>سایت‌ساز بصری</h2></div><button className="primary-button" type="button" onClick={saveVisualBuilder} disabled={builderSaving}>{builderSaving ? "در حال ذخیره..." : "ذخیره طراحی"}</button></div>
        <p className="admin-footnote">ترتیب و نمایش بخش‌ها را تغییر بده؛ نتیجه در پیش‌نمایش زنده دیده می‌شود. تغییرات پس از ذخیره روی فروشگاه اعمال می‌شوند.</p>
        <div className="visual-builder-layout">
          <aside className="visual-builder-controls">
            <h3>بخش‌های صفحه اصلی</h3>
            {builderDraft.sections.map((key,index)=><div className="builder-section-row" key={key}><label><input type="checkbox" checked={!builderDraft.hidden.includes(key)} onChange={e=>previewBuilder({...builderDraft,hidden:e.target.checked?builderDraft.hidden.filter(x=>x!==key):[...builderDraft.hidden,key]})}/>{({hero:"بنر اصلی",benefits:"مزیت‌های فروشگاه",categories:"دسته‌بندی‌ها",products:"محصولات",promo:"بنر تبلیغاتی",about:"درباره ما"})[key]}</label><div><button type="button" disabled={index===0} onClick={()=>{const sections=[...builderDraft.sections];[sections[index-1],sections[index]]=[sections[index],sections[index-1]];previewBuilder({...builderDraft,sections});}}>↑</button><button type="button" disabled={index===builderDraft.sections.length-1} onClick={()=>{const sections=[...builderDraft.sections];[sections[index+1],sections[index]]=[sections[index],sections[index+1]];previewBuilder({...builderDraft,sections});}}>↓</button></div></div>)}
            <h3>رنگ‌ها و متن بنر</h3>
            <label className="builder-field">رنگ اصلی<input type="color" value={builderDraft.accent} onChange={e=>previewBuilder({...builderDraft,accent:e.target.value})}/></label>
            <label className="builder-field">پس‌زمینه<input type="color" value={builderDraft.background} onChange={e=>previewBuilder({...builderDraft,background:e.target.value})}/></label>
            <label className="builder-field">عنوان بنر<input value={builderDraft.heading} onChange={e=>previewBuilder({...builderDraft,heading:e.target.value})}/></label>
            <label className="builder-field">متن بنر<textarea rows="3" value={builderDraft.heroText} onChange={e=>previewBuilder({...builderDraft,heroText:e.target.value})}/></label>
            <label className="builder-field">تصویر بنر (نشانی HTTPS)<input type="url" value={builderDraft.heroImageUrl} placeholder="https://..." onChange={e=>previewBuilder({...builderDraft,heroImageUrl:e.target.value})}/></label>
            <label className="builder-field">فونت فروشگاه<select value={builderDraft.fontFamily||"vazirmatn"} onChange={e=>previewBuilder({...builderDraft,fontFamily:e.target.value})}><option value="vazirmatn">وزیرمتن</option><option value="system">فونت پیش‌فرض دستگاه</option><option value="serif">سریف</option></select></label>
            <label className="builder-field">اندازه نوشته‌ها<input type="range" min="0.9" max="1.2" step="0.05" value={builderDraft.fontScale||1} onChange={e=>previewBuilder({...builderDraft,fontScale:Number(e.target.value)})}/><small>{Math.round((builderDraft.fontScale||1)*100)}٪</small></label>
            <label className="builder-field">فاصله بخش‌ها<input type="range" min="0.8" max="1.3" step="0.05" value={builderDraft.spacingScale||1} onChange={e=>previewBuilder({...builderDraft,spacingScale:Number(e.target.value)})}/><small>{Math.round((builderDraft.spacingScale||1)*100)}٪</small></label>
            <h3>سربرگ، منو و پابرگ</h3>
            <label className="builder-field">متن نوار بالای سایت<input value={builderDraft.announcement||""} onChange={e=>previewBuilder({...builderDraft,announcement:e.target.value})}/></label>
            <label className="builder-field">عنوان منوی خانه<input value={builderDraft.menuHome||""} onChange={e=>previewBuilder({...builderDraft,menuHome:e.target.value})}/></label>
            <label className="builder-field">عنوان منوی فروشگاه<input value={builderDraft.menuShop||""} onChange={e=>previewBuilder({...builderDraft,menuShop:e.target.value})}/></label>
            <label className="builder-field">عنوان منوی درباره ما<input value={builderDraft.menuAbout||""} onChange={e=>previewBuilder({...builderDraft,menuAbout:e.target.value})}/></label>
            <label className="builder-field">عنوان منوی تماس<input value={builderDraft.menuContact||""} onChange={e=>previewBuilder({...builderDraft,menuContact:e.target.value})}/></label>
            <label className="builder-field">عنوان بنر تبلیغاتی<input value={builderDraft.promoHeading||""} onChange={e=>previewBuilder({...builderDraft,promoHeading:e.target.value})}/></label>
            <label className="builder-field">متن بنر تبلیغاتی<textarea rows="2" value={builderDraft.promoText||""} onChange={e=>previewBuilder({...builderDraft,promoText:e.target.value})}/></label>
            <label className="builder-field">متن پابرگ<input value={builderDraft.footerText||""} onChange={e=>previewBuilder({...builderDraft,footerText:e.target.value})}/></label>
          </aside>
          <div className="visual-builder-preview"><div className="builder-preview-toolbar"><strong>پیش‌نمایش زنده</strong><span>صفحه اصلی فروشگاه</span></div><iframe id="storefront-live-preview" title="پیش‌نمایش زنده فروشگاه" src="/" onLoad={e=>e.currentTarget.contentWindow?.postMessage({type:"ndr-visual-builder-preview",settings:builderDraft},window.location.origin)}/></div>
        </div>
      </section>
      <section className="admin-stats-grid" aria-label="آمار فروشگاه">
        <div className="admin-stat"><strong>{Number(stats.activeProducts || 0).toLocaleString("fa-IR")}</strong><span>محصول فعال</span></div>
        <div className="admin-stat"><strong>{Number(stats.orders || 0).toLocaleString("fa-IR")}</strong><span>کل سفارش‌ها</span></div>
        <div className="admin-stat"><strong>{Number(stats.customers || 0).toLocaleString("fa-IR")}</strong><span>مشتری‌ها</span></div>
        <div className="admin-stat"><strong>{money(stats.confirmedRevenueToman)}</strong><span>فروش تأییدشده</span></div>
        <div className="admin-stat"><strong>{money(stats.grossProductMarginToman)}</strong><span>حاشیه سود ناخالص کالا</span></div>
        <div className="admin-stat"><strong>{Number(stats.quantityWithoutCost || 0).toLocaleString("fa-IR")}</strong><span>تعداد اقلام بدون بهای خرید</span></div>
        <div className="admin-stat"><strong>{Number(stats.lowStockProducts || 0).toLocaleString("fa-IR")}</strong><span>محصول کم‌موجود</span></div>
      </section>
      <p className="admin-footnote">حاشیه سود ناخالص فقط از قیمت فروش و بهای خرید ثبت‌شده در زمان سفارش محاسبه می‌شود؛ هزینه ارسال، بسته‌بندی، تبلیغات و سایر هزینه‌های عملیاتی در آن لحاظ نشده‌اند.</p>
      <section className="admin-panel">
        <div className="panel-title"><h2>رسیدهای در انتظار بررسی</h2><span className="admin-muted">{receipts.length.toLocaleString("fa-IR")} رسید</span></div>
        {receipts.length === 0 ? <p className="admin-empty">رسید در انتظار بررسی وجود ندارد.</p> : <div className="receipt-grid">
          {receipts.map(receipt => <article className="receipt-card" key={receipt.id}>
            <img src={`/api/admin/receipts/${encodeURIComponent(receipt.id)}/image`} alt={`رسید سفارش ${receipt.order_number}`} loading="lazy" />
            <div className="receipt-meta"><strong>{receipt.order_number}</strong><span>{receipt.customer_name} · {receipt.customer_phone}</span><strong>{money(receipt.total_toman)}</strong><small>{new Date(receipt.created_at * 1000).toLocaleString("fa-IR")}</small></div>
            <div className="receipt-actions"><button className="primary-button" type="button" onClick={() => reviewReceipt(receipt.id, "approved")}>تأیید رسید</button><button className="danger-button" type="button" onClick={() => reviewReceipt(receipt.id, "rejected")}>رد رسید</button></div>
          </article>)}
        </div>}
      </section>
      <section className="admin-panel"><div className="panel-title"><h2>درخواست‌های استعلام موجودی</h2><span>{stockInquiries.filter(x=>x.status==="pending").length.toLocaleString("fa-IR")} درخواست جدید</span></div>{stockInquiries.length===0?<p className="admin-empty">درخواستی ثبت نشده است.</p>:<div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>محصول</th><th>نام</th><th>موبایل</th><th>پیام</th><th>وضعیت</th><th>اقدام</th></tr></thead><tbody>{stockInquiries.map(item=><tr key={item.id}><td>{item.product_name}</td><td>{item.customer_name}</td><td>{item.customer_phone}</td><td>{item.message||"—"}</td><td>{item.status==="pending"?"در انتظار بررسی":"بررسی‌شده"}</td><td>{item.status==="pending"&&<button className="primary-button" type="button" onClick={async()=>{try{await request("/api/admin/stock-inquiries/"+encodeURIComponent(item.id),{method:"PATCH",body:JSON.stringify({status:"reviewed"})});await load();}catch(e){setError(e.message);}}}>بررسی شد</button>}</td></tr>)}</tbody></table></div>}</section>
      <section className="admin-panel">
        <div className="panel-title"><h2>آخرین سفارش‌ها</h2><button className="secondary-button" onClick={load}>به‌روزرسانی</button></div>
        {orders.length === 0 ? <p className="admin-empty">هنوز سفارشی ثبت نشده است.</p> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>شماره سفارش</th><th>مشتری</th><th>تلفن</th><th>نشانی ارسال</th><th>مبلغ</th><th>وضعیت</th><th>تعداد اقلام</th></tr></thead><tbody>
          {orders.map(order => <tr key={order.id}><td>{order.order_number}</td><td>{order.customer_name}</td><td>{order.customer_phone}</td><td className="order-address">{order.shipping_address}<small>کد پستی: {order.postal_code || "—"}</small></td><td>{money(order.total_toman)}</td><td><select className="order-status-select" aria-label={`وضعیت سفارش ${order.order_number}`} value={order.status} onChange={e => updateOrderStatus(order.id, e.target.value)}>{!["processing","shipped","delivered","cancelled","refunded"].includes(order.status) && <option value={order.status} disabled>{({ pending_payment: "در انتظار پرداخت", payment_review: "در انتظار بررسی رسید", paid: "پرداخت تأیید شده" })[order.status] || order.status}</option>}{[["processing","در حال آماده‌سازی"],["shipped","ارسال‌شده"],["delivered","تحویل‌شده"],["cancelled","لغوشده"],["refunded","مرجوع‌شده"]].map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></td><td>{Number(order.item_count || 0).toLocaleString("fa-IR")}</td></tr>)}
        </tbody></table></div>}
      </section>
      <section className="admin-panel">
        <div className="panel-title"><h2>بررسی رسیدهای پرداخت</h2><span className="admin-muted">{receipts.filter(r => r.status === "pending").length.toLocaleString("fa-IR")} رسید در انتظار بررسی</span></div>
        {receipts.length === 0 ? <p className="admin-empty">هنوز رسیدی ارسال نشده است.</p> : <div className="receipt-admin-list">
          {receipts.map(receipt => <article className="receipt-admin-card" key={receipt.id}>
            <div className="receipt-admin-meta">
              <strong>{receipt.order_number}</strong>
              <span>{receipt.customer_name} · {receipt.customer_phone}</span>
              <span>مبلغ سفارش: {money(receipt.total_toman)}</span>
              <span>وضعیت رسید: {receipt.status === "pending" ? "در انتظار بررسی" : receipt.status === "approved" ? "تأییدشده" : "ردشده"}</span>
              <span>تاریخ ارسال: {new Date(receipt.created_at * 1000).toLocaleString("fa-IR")}</span>
              {receipt.review_note && <span>یادداشت: {receipt.review_note}</span>}
            </div>
            <a className="receipt-image-link" href={`/api/admin/receipts/${encodeURIComponent(receipt.id)}/image`} target="_blank" rel="noreferrer"><img src={`/api/admin/receipts/${encodeURIComponent(receipt.id)}/image`} alt={`رسید پرداخت سفارش ${receipt.order_number}`} loading="lazy" /></a>
            {receipt.status === "pending" && <div className="receipt-actions">
              <button className="primary-button" type="button" onClick={() => reviewReceipt(receipt.id, "approved")}>تأیید پرداخت</button>
              <button className="danger-button" type="button" onClick={() => reviewReceipt(receipt.id, "rejected")}>رد رسید</button>
            </div>}
          </article>)}
        </div>}
      </section>
      <section className="admin-panel">
        <div className="panel-title"><h2>مشتری‌ها</h2><span className="admin-muted">{customers.length.toLocaleString("fa-IR")} حساب</span></div>
        {customers.length === 0 ? <p className="admin-empty">هنوز مشتری ثبت‌نام نکرده است.</p> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>نام مشتری</th><th>شماره موبایل</th><th>تعداد سفارش</th><th>خرید تأییدشده</th></tr></thead><tbody>
          {customers.map(customer => <tr key={customer.id}><td>{customer.full_name}</td><td>{customer.phone || "—"}</td><td>{Number(customer.order_count || 0).toLocaleString("fa-IR")}</td><td>{money(customer.confirmed_spend_toman)}</td></tr>)}
        </tbody></table></div>}
      </section>
      <section className="admin-panel">
        <h2>همگام‌سازی مستقیم کاتالوگ استار آرایشی</h2>
        <p className="admin-footnote">این دکمه فقط محصولات جدید را با نام، دسته‌بندی، شناسه و لینک منبع وارد می‌کند؛ قیمت فروش، موجودی، تصویر و توضیحات را کپی نمی‌کند. موجودی و حداقل خرید محصولات ثبت‌شده در همگام‌سازی جداگانه از صفحه جزئیات تأمین‌کننده به‌روزرسانی می‌شود؛ اگر سایت منبع دسترسی را محدود کند، اطلاعات قبلی حفظ می‌شود. محصولات جدید مخفی می‌مانند تا قیمت‌گذاری و حقوق استفاده از تصاویر بررسی شود.</p>
        <button className="primary-button" type="button" disabled={supplierSyncBusy} onClick={syncSupplierCatalogue}>{supplierSyncBusy ? "در حال همگام‌سازی..." : "دریافت محصولات جدید از استار آرایشی"}</button>
        {supplierSyncProgress && <p className="admin-muted" role="status">{supplierSyncProgress}</p>}
      </section>
      <section className="admin-panel">
        <h2>ورود گروهی کاتالوگ از CSV</h2>
        <p className="admin-footnote">فایل CSV خروجی ووکامرس یا فایل نمونه را وارد کنید. ستون‌های لازم: نام محصول و دسته‌بندی. قیمت فروش هر محصول را خودتان تعیین می‌کنید؛ محصولات جدید تا زمان قیمت‌گذاری مخفی می‌مانند.</p>
        <button className="secondary-button" type="button" onClick={downloadCsvTemplate}>دانلود قالب CSV نمونه</button>
        <form className="product-form" onSubmit={importCatalogue}>
          <label className="wide-field">فایل CSV محصولات<input type="file" accept=".csv,text/csv" onChange={e => setImportFile(e.target.files?.[0] || null)} /></label>
          <button className="primary-button" type="submit" disabled={importBusy || !importFile}>{importBusy ? "در حال واردکردن..." : "واردکردن کاتالوگ"}</button>
          {importProgress && <p className="admin-muted" role="status">{importProgress}</p>}
        </form>
      </section>
      <section className="admin-panel">
        <h2>افزودن محصول</h2>
        <form className="product-form" onSubmit={addProduct}>
          <label>نام محصول<input required minLength="2" maxLength="180" value={form.name} onChange={e => change("name", e.target.value)} /></label>
          <label>دسته‌بندی<select value={form.category} onChange={e => change("category", e.target.value)}>{categories.map(x => <option key={x}>{x}</option>)}</select></label>
          <label>قیمت فروش (تومان)<input required type="number" min="1" step="1" value={form.priceToman} onChange={e => change("priceToman", e.target.value)} /></label>
          <label>قیمت قبل از تخفیف (اختیاری)<input type="number" min="0" step="1" value={form.compareAtPriceToman} onChange={e => change("compareAtPriceToman", e.target.value)} /></label>
          <label>قیمت خرید / بهای تمام‌شده (محرمانه)<input type="number" min="0" step="1" value={form.costToman} onChange={e => change("costToman", e.target.value)} /></label>
          <label>موجودی<input type="number" min="0" step="1" value={form.stockQuantity} onChange={e => change("stockQuantity", e.target.value)} /></label>
          <label>حداقل تعداد خرید<input type="number" min="1" max="20" step="1" value={form.minOrderQuantity} onChange={e => change("minOrderQuantity", e.target.value)} /><small>برای خرید بدون محدودیت، عدد ۱ را وارد کنید.</small></label>
          <label>برند<input value={form.brand} onChange={e => change("brand", e.target.value)} /></label>
          <label>آدرس تصویر<input type="url" value={form.imageUrl} onChange={e => change("imageUrl", e.target.value)} placeholder="https://..." /></label>
          <label className="wide-field">توضیحات<textarea rows="3" value={form.description} onChange={e => change("description", e.target.value)} /></label>
          <button className="primary-button" type="submit">ثبت محصول</button>
        </form>
      </section>
      <section className="admin-panel">
        <h2>تنظیمات فروشگاه و پرداخت</h2>
        <form className="product-form" onSubmit={saveSettings}>
          <label>نام فروشگاه<input maxLength="100" value={settings.storeName || ""} onChange={e => setSettings(v => ({ ...v, storeName: e.target.value }))} /></label>
          <label>شماره پشتیبانی<input inputMode="tel" maxLength="20" value={settings.supportPhone || ""} onChange={e => setSettings(v => ({ ...v, supportPhone: e.target.value }))} /></label>
          <label>هزینه ارسال (تومان)<input type="number" min="0" max="100000000" value={settings.shippingFeeToman ?? 0} onChange={e => setSettings(v => ({ ...v, shippingFeeToman: e.target.value }))} /></label>
          <label>نام بانک<input maxLength="100" value={settings.bankName || ""} onChange={e => setSettings(v => ({ ...v, bankName: e.target.value }))} /></label>
          <label>نام صاحب حساب<input maxLength="100" value={settings.bankOwner || ""} onChange={e => setSettings(v => ({ ...v, bankOwner: e.target.value }))} /></label>
          <label>شماره کارت<input inputMode="numeric" maxLength="30" value={settings.bankCard || ""} onChange={e => setSettings(v => ({ ...v, bankCard: e.target.value }))} /></label>
          <label>شماره حساب<input inputMode="numeric" maxLength="40" value={settings.bankAccount || ""} onChange={e => setSettings(v => ({ ...v, bankAccount: e.target.value }))} /></label>
          <label>شماره شبا<input maxLength="40" value={settings.bankIban || ""} onChange={e => setSettings(v => ({ ...v, bankIban: e.target.value }))} /></label>
          <label className="wide-field">توضیحات پرداخت و ارسال<textarea rows="3" maxLength="300" value={settings.deliveryNote || ""} onChange={e => setSettings(v => ({ ...v, deliveryNote: e.target.value }))} /></label>
          <button className="primary-button" type="submit">ذخیره تنظیمات</button>
        </form>
      </section>
      <section className="admin-panel">
        <h2>امنیت حساب مدیر</h2>
        <form className="product-form password-change-form" onSubmit={changePassword}>
          <label>رمز فعلی<input required type="password" autoComplete="current-password" value={passwordForm.currentPassword} onChange={e => setPasswordForm(v => ({ ...v, currentPassword: e.target.value }))} /></label>
          <label>رمز جدید (حداقل ۱۳ نویسه)<input required type="password" minLength="13" maxLength="1024" autoComplete="new-password" value={passwordForm.newPassword} onChange={e => setPasswordForm(v => ({ ...v, newPassword: e.target.value }))} /></label>
          <label>تکرار رمز جدید<input required type="password" minLength="13" maxLength="1024" autoComplete="new-password" value={passwordForm.repeatPassword} onChange={e => setPasswordForm(v => ({ ...v, repeatPassword: e.target.value }))} /></label>
          <button className="primary-button" disabled={passwordBusy}>{passwordBusy ? "در حال ذخیره..." : "تغییر رمز عبور"}</button>
        </form>
      </section>
      <section className="admin-panel">
        <div className="panel-title"><div><span className="eyebrow">BULK PRICE MANAGEMENT</span><h2>مدیریت گروهی قیمت‌ها</h2></div><button className="secondary-button" type="button" onClick={undoBulkPricing} disabled={bulkBusy}>بازگردانی آخرین تغییر گروهی</button></div>
        <p className="admin-footnote">ابتدا پیش‌نمایش می‌گیری؛ هیچ قیمتی تا زمان تأیید نهایی تغییر نمی‌کند. بازگردانی فقط وقتی انجام می‌شود که قیمت محصولات از زمان عملیات دست‌کاری نشده باشد.</p>
        <div className="product-form">
          <label>دامنه تغییر<select value={bulkConfig.scope} onChange={e=>setBulkConfig(v=>({...v,scope:e.target.value}))}><option value="all">تمام محصولات دارای قیمت</option><option value="category">یک دسته‌بندی</option><option value="selected">محصولات انتخاب‌شده در جدول</option></select></label>
          {bulkConfig.scope==="category" && <label>دسته‌بندی<select value={bulkConfig.category} onChange={e=>setBulkConfig(v=>({...v,category:e.target.value}))}><option value="">انتخاب دسته‌بندی</option>{categories.map(x=><option key={x} value={x}>{x}</option>)}</select></label>}
          <label>نوع تغییر<select value={bulkConfig.mode} onChange={e=>setBulkConfig(v=>({...v,mode:e.target.value}))}><option value="percent">درصدی</option><option value="fixed">مبلغ ثابت (تومان)</option></select></label>
          <label>جهت تغییر<select value={bulkConfig.direction} onChange={e=>setBulkConfig(v=>({...v,direction:e.target.value}))}><option value="increase">افزایش</option><option value="decrease">کاهش</option></select></label>
          <label>{bulkConfig.mode==="percent"?"درصد":"مبلغ به تومان"}<input type="number" min="1" max={bulkConfig.mode==="percent"?"100":"100000000000"} step="1" value={bulkConfig.amount} onChange={e=>setBulkConfig(v=>({...v,amount:e.target.value}))}/></label>
          <button className="primary-button" type="button" disabled={bulkBusy} onClick={previewBulkPricing}>{bulkBusy?"در حال بررسی...":"نمایش پیش‌نمایش قیمت‌ها"}</button>
        </div>
        {bulkConfig.scope==="selected" && <p className="admin-muted">{selectedProductIds.length.toLocaleString("fa-IR")} محصول انتخاب شده است. انتخاب محصولات از جدول پایین انجام می‌شود.</p>}
        {bulkPreview && <div className="bulk-price-preview">
          <div className="admin-stats-grid"><div className="admin-stat"><strong>{bulkPreview.count.toLocaleString("fa-IR")}</strong><span>محصول مشمول</span></div><div className="admin-stat"><strong>{money(bulkPreview.totalOldToman)}</strong><span>جمع قیمت قبلی</span></div><div className="admin-stat"><strong>{money(bulkPreview.totalNewToman)}</strong><span>جمع قیمت جدید</span></div></div>
          <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>محصول</th><th>دسته‌بندی</th><th>قیمت قبلی</th><th>قیمت جدید</th></tr></thead><tbody>{bulkPreview.rows.slice(0,100).map(row=><tr key={row.id}><td>{row.name}</td><td>{row.category}</td><td>{money(row.oldPrice)}</td><td>{money(row.newPrice)}</td></tr>)}</tbody></table></div>
          {bulkPreview.count>100 && <p className="admin-footnote">۱۰۰ ردیف اول نمایش داده شده؛ تغییر نهایی شامل همه {bulkPreview.count.toLocaleString("fa-IR")} محصول است.</p>}
          <button className="primary-button" type="button" disabled={bulkBusy || !bulkPreview.count} onClick={applyBulkPricing}>تأیید و اعمال تغییر قیمت‌ها</button>
        </div>}
      </section>
      <section className="admin-panel">
        <div className="panel-title products-panel-title"><div><h2>محصولات فروشگاه</h2><small className="admin-muted">{visibleProducts.length.toLocaleString("fa-IR")} از {products.length.toLocaleString("fa-IR")} محصول</small></div><div className="admin-tabs" role="tablist" aria-label="فیلتر موجودی محصولات"><button type="button" role="tab" aria-selected={productStockTab==="all"} className={productStockTab==="all"?"primary-button":"secondary-button"} onClick={()=>setProductStockTab("all")}>همه ({products.length.toLocaleString("fa-IR")})</button><button type="button" role="tab" aria-selected={productStockTab==="out"} className={productStockTab==="out"?"primary-button":"secondary-button"} onClick={()=>setProductStockTab("out")}>ناموجود ({products.filter(p=>Number(p.stock_quantity||0)<=0).length.toLocaleString("fa-IR")})</button><button type="button" role="tab" aria-selected={productStockTab==="in"} className={productStockTab==="in"?"primary-button":"secondary-button"} onClick={()=>setProductStockTab("in")}>موجود ({products.filter(p=>Number(p.stock_quantity||0)>0).length.toLocaleString("fa-IR")})</button></div><button className="secondary-button products-refresh" onClick={load}>به‌روزرسانی</button></div>
        {visibleProducts.length === 0 ? <p className="admin-empty">{productStockTab==="out"?"محصول ناموجودی ثبت نشده است.":productStockTab==="in"?"محصول موجودی ثبت نشده است.":"هنوز محصولی ثبت نشده است."}</p> : <div className="admin-table-wrap"><table className="admin-table admin-products-table"><thead><tr><th><input type="checkbox" aria-label="انتخاب همه محصولات قابل مشاهده" checked={visibleProducts.length>0 && visibleProducts.every(p=>selectedProductIds.includes(p.id))} onChange={e=>setSelectedProductIds(ids=>e.target.checked?[...new Set([...ids,...visibleProducts.map(p=>p.id)])]:ids.filter(id=>!visibleProducts.some(p=>p.id===id)))}/></th><th>محصول</th><th>دسته‌بندی</th><th>قیمت فروش</th><th>قیمت خرید</th><th>قبل از تخفیف</th><th>موجودی</th><th>حداقل خرید</th><th>تصویر</th><th>وضعیت</th><th>عملیات</th></tr></thead><tbody>
          {visibleProducts.map(product => <tr key={product.id}>
            <td><input type="checkbox" aria-label={`انتخاب ${product.name}`} checked={selectedProductIds.includes(product.id)} onChange={e=>setSelectedProductIds(ids=>e.target.checked?[...ids,product.id]:ids.filter(id=>id!==product.id))}/></td>
            <td><strong>{product.name}</strong><small>{product.brand || "—"}</small>{product.supplier_url && <small><a href={product.supplier_url} target="_blank" rel="noreferrer">مشاهده منبع تأمین</a></small>}</td>
            <td>{product.category}</td>
            <td><input aria-label={`قیمت فروش ${product.name}`} className="table-input" type="number" min="1" defaultValue={product.price_toman} onBlur={e => { if (Number(e.target.value) !== product.price_toman) updateProduct(product.id, { priceToman: Number(e.target.value) }); }} /></td>
            <td><input aria-label={`قیمت خرید ${product.name}`} className="table-input" type="number" min="0" defaultValue={product.cost_toman ?? ""} onBlur={e => { const value = e.target.value === "" ? null : Number(e.target.value); if (value !== product.cost_toman) updateProduct(product.id, { costToman: value }); }} /></td>
            <td><input aria-label={`قیمت قبل از تخفیف ${product.name}`} className="table-input" type="number" min="0" defaultValue={product.compare_at_price_toman ?? ""} onBlur={e => { const value = e.target.value === "" ? null : Number(e.target.value); if (value !== product.compare_at_price_toman) updateProduct(product.id, { compareAtPriceToman: value }); }} /></td>
            <td><input aria-label={`موجودی ${product.name}`} className="table-input" type="number" min="0" defaultValue={product.stock_quantity} onBlur={e => { if (Number(e.target.value) !== product.stock_quantity) updateProduct(product.id, { stockQuantity: Number(e.target.value) }); }} /></td>
            <td><input aria-label={`حداقل خرید ${product.name}`} className="table-input" type="number" min="1" max="20" defaultValue={product.min_order_quantity || 1} onBlur={e => { if (Number(e.target.value) !== Number(product.min_order_quantity || 1)) updateProduct(product.id, { minOrderQuantity: Number(e.target.value) }); }} /></td>
            <td><input aria-label={`لینک تصویر ${product.name}`} className="table-input" type="url" defaultValue={product.image_url || ""} placeholder="https://" onBlur={e => { if (e.target.value !== (product.image_url || "")) updateProduct(product.id, { imageUrl: e.target.value }); }} /></td>
            <td>{Number(product.price_toman) === 0 ? "مخفی · نیازمند قیمت‌گذاری" : product.is_active ? "فعال" : "مخفی"}</td>
            <td className="product-admin-actions">
              <button type="button" className="secondary-button" disabled={!product.is_active && Number(product.price_toman) < 1} onClick={() => updateProduct(product.id, { isActive: !product.is_active })}>{product.is_active ? "غیرفعال‌سازی" : "فعال‌سازی"}</button>
              <button type="button" className="danger-button" onClick={() => archiveProduct(product.id)}>آرشیو</button>
            </td>
          </tr>)}
        </tbody></table></div>}
      </section>
      <p className="admin-footnote">دسترسی این بخش از سمت سرور کنترل می‌شود؛ مخفی‌کردن صفحه به‌تنهایی مجوز مدیریت ایجاد نمی‌کند.</p>
    </div>
  </main>;
}

function applyVisualBuilder(config = {}) {
  const root = document.querySelector(".storefront");
  if (!root) return;
  const fontFamilies = { vazirmatn: '"Vazirmatn", sans-serif', system: 'system-ui, sans-serif', serif: 'Georgia, serif' };
  root.style.setProperty("--builder-accent", config.accent || "#b58a55");
  root.style.setProperty("--builder-background", config.background || "#fbf8f3");
  root.style.setProperty("--builder-font-family", fontFamilies[config.fontFamily] || fontFamilies.vazirmatn);
  root.style.setProperty("--builder-font-scale", String(Number(config.fontScale) || 1));
  root.style.setProperty("--builder-space-scale", String(Number(config.spacingScale) || 1));
  const setText = (selector, value) => { const node = root.querySelector(selector); if (node && typeof value === "string") node.textContent = value; };
  const hero = root.querySelector(".hero");
  if (hero) {
    const heading = hero.querySelector("h1"), body = hero.querySelector("p"), image = hero.querySelector(".hero-image img");
    if (heading && config.heading) heading.textContent = config.heading;
    if (body && typeof config.heroText === "string") body.textContent = config.heroText;
    if (image && typeof config.heroImageUrl === "string" && config.heroImageUrl.startsWith("https://")) {
      image.src = config.heroImageUrl; image.dataset.original = config.heroImageUrl; image.dataset.fallback = "1";
    }
  }
  setText(".announcement", config.announcement);
  const menu = root.querySelectorAll(".main-nav > a");
  [config.menuHome, config.menuShop, config.menuAbout, config.menuContact].forEach((value, index) => {
    if (menu[index] && typeof value === "string" && value) menu[index].textContent = value;
  });
  setText(".promo h2", config.promoHeading);
  setText(".promo p", config.promoText);
  setText("footer > div:first-child p", config.footerText);
  const selectors = { hero: ".hero", benefits: ".benefits", categories: ".categories-section", products: ".products-section", promo: ".promo", about: ".about-section" };
  Object.entries(selectors).forEach(([key, selector]) => { const node = root.querySelector(selector); if (node) node.hidden = (config.hidden || []).includes(key); });
  (config.sections || []).forEach(key => { const node = root.querySelector(selectors[key]); if (node && node.parentElement === root) root.insertBefore(node, root.querySelector("footer")); });
}

function Storefront() {
  const routePath = decodeURIComponent(window.location.pathname);
  const routeCategory = routePath.startsWith("/category/") ? routePath.slice("/category/".length) : "";
  const routeSearch = routePath === "/search" ? new URLSearchParams(window.location.search).get("q") || "" : "";
  const isHomePage = routePath === "/" || routePath === "";
  const isSearchPage = routePath === "/search";
  const isCategoryPage = Boolean(routeCategory);
  const productRouteId = routePath.startsWith("/product/") ? routePath.slice("/product/".length) : "";
  const isProductPage = Boolean(productRouteId);
  const categoryPath = value => "/category/" + encodeURIComponent(value);
  const [cart, setCart] = useState([]);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutStep, setCheckoutStep] = useState("cart");
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [receiptBusy, setReceiptBusy] = useState(false);
  const [receiptMessage, setReceiptMessage] = useState("");
  const [receiptError, setReceiptError] = useState("");
  const [checkoutError, setCheckoutError] = useState("");
  const [orderConfirmation, setOrderConfirmation] = useState(null);
  const [storeSettings, setStoreSettings] = useState({});
  const [checkoutForm, setCheckoutForm] = useState({ customerName: "", customerPhone: "", shippingAddress: "", postalCode: "" });
  const [search, setSearch] = useState(routeSearch);
  const [category, setCategory] = useState(routeCategory || "همه محصولات");
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [inquiry, setInquiry] = useState({productName:"",customerName:"",customerPhone:"",message:""});
  const [inquiryBusy, setInquiryBusy] = useState(false);
  const [inquiryResult, setInquiryResult] = useState("");

  useEffect(() => {
    const receive=e=>{if(e.origin===window.location.origin&&e.data?.type==="ndr-visual-builder-preview")applyVisualBuilder(e.data.settings||{});};
    window.addEventListener("message",receive); return ()=>window.removeEventListener("message",receive);
  }, []);

  useEffect(() => {
    Promise.all([request("/api/products"), request("/api/storefront/settings")])
      .then(([data, store]) => {
        setProducts(data.products || []);
        setStoreSettings(store.settings || {});
        if (store.settings?.visualBuilder) applyVisualBuilder(store.settings.visualBuilder);
      })
      .catch(e => setLoadError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const normalizedSearch = search.trim().toLocaleLowerCase("fa");
  const filteredProducts = useMemo(() => products.filter(product => {
    const matchesCategory = category === "همه محصولات" || product.category === category;
    const searchable = [product.name, product.category, product.brand, product.description, product.sku]
      .filter(Boolean).join(" ").toLocaleLowerCase("fa");
    return matchesCategory && (!normalizedSearch || searchable.includes(normalizedSearch));
  }), [category, normalizedSearch, products]);

  const cartItems = useMemo(() => {
    const grouped = new Map();
    for (const product of cart) {
      const current = grouped.get(product.id);
      if (current) current.quantity += 1;
      else grouped.set(product.id, { product, quantity: 1 });
    }
    return [...grouped.values()];
  }, [cart]);
  const selectedProduct = products.find(product => String(product.id) === productRouteId);
  const cartSubtotal = cartItems.reduce((sum, item) => sum + Number(item.product.price_toman || 0) * item.quantity, 0);
  const shippingFee = Number(storeSettings.shippingFeeToman || 0);
  const cartTotal = cartSubtotal + shippingFee;

  const addToCart = (product) => {
    const minimum = Math.max(1, Number(product.min_order_quantity || 1));
    setCart(current => {
      const currentQuantity = current.filter(item => item.id === product.id).length;
      if (product.stock_quantity < minimum || currentQuantity >= product.stock_quantity) return current;
      const amountToAdd = currentQuantity === 0 ? minimum : 1;
      if (currentQuantity + amountToAdd > product.stock_quantity) return current;
      return [...current, ...Array.from({ length: amountToAdd }, () => product)];
    });
    setOrderConfirmation(null);
  };
  const removeFromCart = (id) => setCart(current => {
    const item = current.find(product => product.id === id);
    if (!item) return current;
    const minimum = Math.max(1, Number(item.min_order_quantity || 1));
    const quantity = current.filter(product => product.id === id).length;
    return quantity <= minimum ? current.filter(product => product.id !== id) : current.filter((product, index) => product.id !== id || index !== current.findIndex(x => x.id === id));
  });
  async function uploadReceipt(event) {
    const file = event.target.files?.[0];
    if (!file || !orderConfirmation?.order?.id) return;
    setReceiptError(""); setReceiptMessage("");
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(file.type) || file.size > 700 * 1024) {
      setReceiptError("فقط تصویر JPG، PNG یا WebP تا حداکثر ۷۰۰ کیلوبایت پذیرفته می‌شود.");
      event.target.value = "";
      return;
    }
    setReceiptBusy(true);
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      const dataBase64 = btoa(binary);
      await request(`/api/orders/${encodeURIComponent(orderConfirmation.order.id)}/receipt`, {
        method: "POST",
        body: JSON.stringify({ contentType: file.type, dataBase64 })
      });
      setReceiptMessage("رسید ارسال شد و در انتظار بررسی مدیریت است.");
    } catch (e) { setReceiptError(e.message); }
    finally { setReceiptBusy(false); event.target.value = ""; }
  }

  async function sendInquiry(event) { event.preventDefault(); setInquiryBusy(true); setInquiryResult(""); try { await request("/api/stock-inquiries",{method:"POST",body:JSON.stringify(inquiry)}); setInquiryResult("درخواست ثبت شد؛ پس از بررسی با شما تماس می‌گیریم."); setInquiry({productName:"",customerName:"",customerPhone:"",message:""}); } catch(e) { setInquiryResult(e.message); } finally { setInquiryBusy(false); } }

  async function submitOrder(event) {
    event.preventDefault();
    setCheckoutError("");
    if (!cartItems.length) return;
    setCheckoutBusy(true);
    try {
      const result = await request("/api/orders", {
        method: "POST",
        body: JSON.stringify({
          ...checkoutForm,
          items: cartItems.map(item => ({ productId: item.product.id, quantity: item.quantity }))
        })
      });
      setOrderConfirmation(result);
      setCart([]);
    } catch (e) {
      if (e.message.includes("وارد حساب")) {
        window.location.assign("/login");
        return;
      }
      setCheckoutError(e.message);
    } finally { setCheckoutBusy(false); }
  }

  return <main className="app storefront">
    <div className="announcement">تجربه‌ای خاص از خرید محصولات زیبایی</div>
    <header className="site-header">
      <Brand />
      <nav className="main-nav" aria-label="منوی اصلی">
        <a href="/">خانه</a>
        <details className="nav-categories"><summary>دسته‌بندی محصولات <span>⌄</span></summary><div className="nav-category-menu">
          {categories.map(item => <a key={item} href={categoryPath(item)}>{item}<span>←</span></a>)}
        </div></details>
        <a href="/category/%D9%87%D9%85%D9%87%20%D9%85%D8%AD%D8%B5%D9%88%D9%84%D8%A7%D8%AA">فروشگاه</a><a href="/#about">درباره ما</a><a href="/#contact">تماس با ما</a>
      </nav>
      <div className="header-actions">
        <form className="header-search" action="/search" method="get"><span aria-hidden="true">⌕</span><input name="q" defaultValue={routeSearch} placeholder="نام، برند یا دسته محصول..." aria-label="جست‌وجوی نام، برند یا دسته محصولات" /><button type="submit" className="search-submit" aria-label="جست‌وجو">←</button></form>
        <a className="account-link" href="/account">حساب کاربری</a>
        <button className="cart-button" type="button" onClick={() => { setCheckoutError(""); setOrderConfirmation(null); setCheckoutStep("cart"); setCheckoutOpen(true); }}><span>سبد خرید</span><span className="cart-count">{cart.length}</span></button>
      </div>
    </header>
    <button className="floating-cart" type="button" aria-label="باز کردن سبد خرید" onClick={() => { setCheckoutError(""); setOrderConfirmation(null); setCheckoutStep("cart"); setCheckoutOpen(true); }}><span className="floating-cart-icon" aria-hidden="true">♧</span>{cart.length > 0 && <span className="floating-cart-count">{cart.length.toLocaleString("fa-IR")}</span>}</button>
    {checkoutOpen && <div className="checkout-overlay" role="presentation" onClick={event => { if (event.target === event.currentTarget) setCheckoutOpen(false); }}>
      <section className="checkout-modal" role="dialog" aria-modal="true" aria-labelledby="checkout-title">
        <div className="checkout-heading"><div><span className="eyebrow">NDR BEAUTY CHECKOUT</span><h2 id="checkout-title">{orderConfirmation ? "سفارش شما ثبت شد" : checkoutStep === "cart" ? "سبد خرید" : "اطلاعات ارسال سفارش"}</h2></div><button className="checkout-close" type="button" onClick={() => setCheckoutOpen(false)} aria-label="بستن">×</button></div>
        {orderConfirmation ? <div className="order-confirmation">
          <p>شماره سفارش: <strong>{orderConfirmation.order?.orderNumber}</strong></p>
          <p>مبلغ قابل پرداخت: <strong>{money(orderConfirmation.order?.totalToman)}</strong></p>
          <p>کد پیگیری خصوصی: <strong>{orderConfirmation.trackingToken}</strong></p>
          <p className="checkout-note">کد پیگیری را نگه دارید. برای نهایی‌شدن سفارش، مبلغ را به حساب زیر واریز کنید و رسید را به پشتیبانی فروشگاه اطلاع دهید.</p>
          <div className="receipt-upload">
            <label>بارگذاری تصویر رسید پرداخت (JPG / PNG / WebP، حداکثر ۷۰۰ کیلوبایت)
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadReceipt} disabled={receiptBusy} />
            </label>
            {receiptBusy && <p>در حال ارسال رسید...</p>}
            {receiptMessage && <p className="form-success" role="status">{receiptMessage}</p>}
            {receiptError && <p className="form-error" role="alert">{receiptError}</p>}
          </div>
          <div className="bank-details">
            {storeSettings.bankName && <p>بانک: <strong>{storeSettings.bankName}</strong></p>}
            {storeSettings.bankOwner && <p>صاحب حساب: <strong>{storeSettings.bankOwner}</strong></p>}
            {storeSettings.bankCard && <p>شماره کارت: <strong>{storeSettings.bankCard}</strong></p>}
            {storeSettings.bankAccount && <p>شماره حساب: <strong>{storeSettings.bankAccount}</strong></p>}
            {storeSettings.bankIban && <p>شماره شبا: <strong>{storeSettings.bankIban}</strong></p>}
            {storeSettings.supportPhone && <p>پشتیبانی: <strong>{storeSettings.supportPhone}</strong></p>}
            {storeSettings.deliveryNote && <p>{storeSettings.deliveryNote}</p>}
            {!storeSettings.bankCard && !storeSettings.bankAccount && !storeSettings.bankIban && <p>اطلاعات حساب پرداخت هنوز توسط مدیریت ثبت نشده است.</p>}
          </div>
          <button className="primary-button" type="button" onClick={() => setCheckoutOpen(false)}>بازگشت به فروشگاه</button>
        </div> : <>
          {checkoutStep === "cart" ? <>
            {cartItems.length === 0 ? <p className="admin-empty">سبد خرید خالی است.</p> : <div className="checkout-items">
              {cartItems.map(({ product, quantity }) => <div className="checkout-item" key={product.id}>
                <div className="cart-line-main">{product.image_url && <img src={optimizedImageUrl(product.image_url, 160)} alt={product.name} />}<div><a href={`/product/${product.id}`}><strong>{product.name}</strong></a><small>{money(product.price_toman)}{Number(product.min_order_quantity || 1) > 1 ? ` · حداقل ${Number(product.min_order_quantity).toLocaleString("fa-IR")} عدد` : ""}</small></div></div><div className="cart-quantity"><button type="button" aria-label="افزایش تعداد" disabled={quantity >= product.stock_quantity} onClick={() => addToCart(product)}>＋</button><strong>{quantity.toLocaleString("fa-IR")}</strong><button type="button" aria-label="کاهش تعداد" onClick={() => removeFromCart(product.id)}>−</button></div>
              </div>)}
              <div className="checkout-totals"><span>جمع محصولات</span><strong>{money(cartSubtotal)}</strong></div>
              <div className="checkout-totals"><span>هزینه ارسال</span><strong>{money(shippingFee)}</strong></div>
              <div className="checkout-totals checkout-grand-total"><span>مبلغ نهایی</span><strong>{money(cartTotal)}</strong></div>
              <button className="primary-button checkout-next" type="button" onClick={() => { setCheckoutError(""); setCheckoutStep("details"); }}>ادامه و ثبت اطلاعات گیرنده</button>
            </div>}
          </> : <form className="checkout-form" onSubmit={submitOrder}>
            <div className="checkout-review-total"><span>مبلغ قابل پرداخت</span><strong>{money(cartTotal)}</strong></div>
            <label>نام و نام خانوادگی گیرنده<input required minLength="2" maxLength="100" autoComplete="name" value={checkoutForm.customerName} onChange={e => setCheckoutForm(v => ({ ...v, customerName: e.target.value }))} /></label>
            <label>شماره موبایل گیرنده<input required inputMode="numeric" type="tel" autoComplete="tel" pattern="09[0-9]{9}" placeholder="09xxxxxxxxx" value={checkoutForm.customerPhone} onChange={e => setCheckoutForm(v => ({ ...v, customerPhone: e.target.value }))} /></label>
            <label>کد پستی (اختیاری)<input inputMode="numeric" autoComplete="postal-code" pattern="[0-9]{10}" maxLength="10" value={checkoutForm.postalCode} onChange={e => setCheckoutForm(v => ({ ...v, postalCode: e.target.value }))} /></label>
            <label className="wide-field">نشانی کامل ارسال<textarea required minLength="10" maxLength="500" autoComplete="street-address" rows="3" value={checkoutForm.shippingAddress} onChange={e => setCheckoutForm(v => ({ ...v, shippingAddress: e.target.value }))} /></label>
            {checkoutError && <p className="form-error" role="alert">{checkoutError}</p>}
            <div className="checkout-step-actions">
              <button className="secondary-button" type="button" onClick={() => setCheckoutStep("cart")}>بازگشت به سبد</button>
              <button className="primary-button" disabled={checkoutBusy || !cartItems.length}>{checkoutBusy ? "در حال ثبت سفارش..." : "ثبت سفارش"}</button>
            </div>
            <p className="checkout-hint">برای ثبت سفارش باید وارد حساب کاربری شده باشید.</p>
          </form>}
        </>}
      </section>
    </div>}
    {isHomePage && <section className="hero">
      <div className="hero-content"><span className="eyebrow">NDR BEAUTY COLLECTION</span><h1>زیبایی تو،<br />امضای انتخاب توست.</h1><p>دنیایی از محصولات آرایشی و مراقبتی را کشف کن و زیبایی را با انتخابی هوشمندانه تجربه کن.</p><a className="primary-button" href="#products">مشاهده محصولات <span>←</span></a></div>
      <div className="hero-visual"><div className="hero-image"><img src={optimizedImageUrl("https://images.unsplash.com/photo-1601049541289-9b1b7bbbfe19", 1280)} data-original="https://images.unsplash.com/photo-1601049541289-9b1b7bbbfe19" onError={e => { const image=e.currentTarget; if (image.dataset.fallback !== "1") { image.dataset.fallback="1"; image.src=image.dataset.original; } }} alt="محصولات زیبایی" fetchPriority="high" decoding="async" /></div><div className="hero-note"><span>BEAUTY</span><strong>زیبایی در جزئیات است.</strong></div></div>
    </section>}
    {isHomePage && <section className="benefits"><div><span>✧</span><strong>انتخاب هوشمندانه</strong><small>محصولات منتخب زیبایی</small></div><div><span>◇</span><strong>تجربه خرید آسان</strong><small>ساده و مطمئن</small></div><div><span>♡</span><strong>توجه به کیفیت</strong><small>زیبایی با اطمینان</small></div></section>}
    {isHomePage && <section className="categories-section" id="categories"><div className="section-heading"><div><span className="eyebrow">EXPLORE OUR WORLD</span><h2>دسته‌بندی محصولات</h2></div><p>آنچه برای زیبایی و مراقبت نیاز داری.</p></div><div className="category-list">{categories.map((item, index) => {
      const count = products.filter(product => product.category === item).length;
      return <a className="category-card" key={item} href={categoryPath(item)}><span className={`category-art category-art-${(index % 3) + 1}`}></span><strong>{item}</strong><span className="category-link">{count.toLocaleString("fa-IR")} محصول · مشاهده ←</span></a>;
    })}</div></section>}
    {isProductPage && <section className="product-detail-page">{loading ? <p>در حال دریافت محصول...</p> : !selectedProduct ? <p className="empty-products">این محصول پیدا نشد.</p> : <><a className="back-to-shop" href="/">← بازگشت به فروشگاه</a><article className="product-detail-card"><div className="product-detail-image">{selectedProduct.image_url && <img src={optimizedImageUrl(selectedProduct.image_url, 960)} data-original={selectedProduct.image_url} onError={e => { const image=e.currentTarget; if (image.dataset.fallback !== "1") { image.dataset.fallback="1"; image.src=image.dataset.original; } }} alt={selectedProduct.name} />}</div><div className="product-detail-info"><span className="product-category">{selectedProduct.category}</span><h1>{selectedProduct.name}</h1><strong className="detail-price">{money(selectedProduct.price_toman)}</strong><p>{selectedProduct.description || "انتخابی از محصولات NDR BEAUTY برای تجربه‌ای دلنشین از زیبایی."}</p><p className="detail-stock">{selectedProduct.stock_quantity > 0 ? "موجود" : "ناموجود"}{Number(selectedProduct.min_order_quantity || 1) > 1 ? ` · حداقل خرید ${Number(selectedProduct.min_order_quantity).toLocaleString("fa-IR")} عدد` : ""}</p><button className="primary-button detail-add" type="button" disabled={selectedProduct.stock_quantity < Math.max(1, Number(selectedProduct.min_order_quantity || 1))} onClick={() => addToCart(selectedProduct)}>{selectedProduct.stock_quantity < 1 ? "ناموجود" : selectedProduct.stock_quantity < Math.max(1, Number(selectedProduct.min_order_quantity || 1)) ? "موجودی کمتر از حداقل خرید" : "افزودن به سبد خرید"}</button></div></article></>}</section>}
    {!isProductPage && <section className="products-section route-products" id="products"><div className="section-heading"><div><span className="eyebrow">{isSearchPage ? "SEARCH RESULTS" : isCategoryPage ? "SHOP BY CATEGORY" : "OUR COLLECTION"}</span><h2>{isSearchPage ? "نتایج جست‌وجو" : isCategoryPage ? category : "محصولات منتخب"}</h2></div><p>{isSearchPage ? (search ? `نتایج جست‌وجو برای «${search}»` : "عبارت موردنظر را جست‌وجو کنید.") : isCategoryPage ? "محصولات این دسته‌بندی را بررسی کنید." : "انتخاب‌هایی برای درخشش بیشتر."}</p></div>
      <div className="product-toolbar"><div className="product-filters"><a className={category === "همه محصولات" ? "filter active" : "filter"} href="/">همه محصولات <small>{products.length.toLocaleString("fa-IR")}</small></a>{categories.map(item => <a key={item} className={category === item ? "filter active" : "filter"} href={categoryPath(item)}>{item}<small>{products.filter(product => product.category === item).length.toLocaleString("fa-IR")}</small></a>)}</div><p className="search-result-count">{filteredProducts.length.toLocaleString("fa-IR")} محصول{search ? ` برای «${search}»` : ""}</p></div>
      {loadError && <p className="form-error">{loadError}</p>}
      {loading ? <p className="empty-products">در حال دریافت محصولات...</p> : <div className="product-grid">{filteredProducts.map(product => <article className="product-card" key={product.id}><a className="product-image product-image-link" href={`/product/${product.id}`}>{product.image_url && <img src={optimizedImageUrl(product.image_url, 640)} data-original={product.image_url} onError={e => { const image=e.currentTarget; if (image.dataset.fallback !== "1" && image.dataset.original) { image.dataset.fallback="1"; image.src=image.dataset.original; } else { image.style.display="none"; } }} sizes="(max-width: 600px) 48vw, (max-width: 1000px) 31vw, 280px" alt={product.name} loading="lazy" decoding="async" />}{product.is_featured ? <span className="product-tag">منتخب</span> : null}<button className="quick-add" onClick={() => addToCart(product)} type="button" disabled={product.stock_quantity < Math.max(1, Number(product.min_order_quantity || 1))}>{product.stock_quantity < 1 ? "ناموجود" : product.stock_quantity < Math.max(1, Number(product.min_order_quantity || 1)) ? "موجودی کمتر از حداقل خرید" : "افزودن به سبد خرید +"}</button></a><div className="product-info"><span className="product-category">{product.category}</span><h3><a href={`/product/${product.id}`}>{product.name}</a></h3><div className="product-prices"><strong>{money(product.price_toman)}</strong>{product.compare_at_price_toman ? <del>{money(product.compare_at_price_toman)}</del> : null}</div><small>{product.stock_quantity > 0 ? "موجود" : "ناموجود"}{Number(product.min_order_quantity || 1) > 1 ? ` · حداقل خرید ${Number(product.min_order_quantity).toLocaleString("fa-IR")} عدد` : ""}</small></div></article>)}</div>}
      {!loading && filteredProducts.length === 0 && <p className="empty-products">هنوز محصولی در این دسته ثبت نشده است.</p>}
    </section>}
    {isHomePage && <section className="promo"><div><span className="eyebrow">A LITTLE MORE BEAUTY</span><h2>زیبایی، یک حس خوب روزانه است.</h2><p>مجموعه محصولات NDR BEAUTY را کشف کن.</p><a href="#products" className="primary-button">خرید و مشاهده محصولات</a></div></section>}
    <section className="admin-panel" id="stock-inquiry"><h2>استعلام موجودی محصول</h2><p>برای بررسی موجودی محصول ناموجود، درخواست خود را ارسال کنید.</p><form className="product-form" onSubmit={sendInquiry}><label>نام محصول<input required minLength="2" maxLength="180" value={inquiry.productName} onChange={e=>setInquiry(v=>({...v,productName:e.target.value}))}/></label><label>نام شما<input required minLength="2" maxLength="100" value={inquiry.customerName} onChange={e=>setInquiry(v=>({...v,customerName:e.target.value}))}/></label><label>شماره موبایل<input required type="tel" pattern="09[0-9]{9}" placeholder="09xxxxxxxxx" value={inquiry.customerPhone} onChange={e=>setInquiry(v=>({...v,customerPhone:e.target.value}))}/></label><label className="wide-field">توضیحات<textarea rows="2" maxLength="500" value={inquiry.message} onChange={e=>setInquiry(v=>({...v,message:e.target.value}))}/></label>{inquiryResult&&<p role="status">{inquiryResult}</p>}<button className="primary-button" disabled={inquiryBusy}>{inquiryBusy?"در حال ارسال...":"ارسال درخواست"}</button></form></section>
    <section className="about-section" id="about"><span className="eyebrow">ABOUT NDR BEAUTY</span><h2>زیبایی، با انتخابی هوشمندانه</h2><p>در NDR BEAUTY تلاش می‌کنیم تجربه‌ای ساده، دلنشین و متفاوت از انتخاب محصولات زیبایی ارائه دهیم.</p></section>
    <footer id="contact"><div><strong className="footer-brand">NDR BEAUTY</strong><p>زیبایی، با انتخابی هوشمندانه</p></div><div className="footer-links"><a href="#products">محصولات</a><a href="#about">درباره ما</a><a href="#contact">تماس با ما</a><a href="/ahoraxy">مدیریت</a></div><span>© تمامی حقوق محفوظ است.</span></footer>
  </main>;
}

export default function App() {
  const path = window.location.pathname.replace(/\/$/, "") || "/";
  if (path === "/ahoraxy/dashboard") return <AdminDashboard />;
  if (path === "/ahoraxy") return <LoginPage admin />;
  if (path === "/ahoraxy/setup") return <AdminSetupPage />;
  if (path === "/login") return <LoginPage />;
  if (path === "/register") return <RegisterPage />;
  if (path === "/account") return <CustomerAccount />;
  return <Storefront />;
}
