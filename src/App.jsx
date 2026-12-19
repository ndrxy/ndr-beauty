import { useEffect, useMemo, useState } from "react";

const categories = ["مراقبت پوست", "آرایش صورت", "آرایش چشم", "آرایش لب", "ابزار و اکسسوری", "عطر و بهداشت"];
const money = (value) => new Intl.NumberFormat("fa-IR").format(Number(value || 0)) + " تومان";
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
        window.location.assign(admin ? "/ahoraxy/dashboard" : "/");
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
    footer={admin ? <a href="/">بازگشت به فروشگاه</a> : <>حساب ندارید؟ <a href="/register">ثبت‌نام کنید</a></>}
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
      window.location.assign("/");
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  return <AuthLayout title="ساخت حساب کاربری" subtitle="برای ثبت سفارش و پیگیری خرید، حساب خود را بسازید." footer={<>قبلاً ثبت‌نام کرده‌اید؟ <a href="/login">ورود به حساب</a></>}>
    <form className="auth-form" onSubmit={submit}>
      <label>نام و نام خانوادگی<input required minLength="2" maxLength="100" value={form.fullName} onChange={e => change("fullName", e.target.value)} /></label>
      <label>شماره موبایل<input required inputMode="numeric" pattern="09[0-9]{9}" placeholder="09xxxxxxxxx" value={form.phone} onChange={e => change("phone", e.target.value)} /></label>
      <label>رمز عبور<input required type="password" minLength="10" maxLength="128" autoComplete="new-password" value={form.password} onChange={e => change("password", e.target.value)} /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="primary-button auth-submit" disabled={busy}>{busy ? "در حال ثبت..." : "ثبت‌نام"}</button>
    </form>
  </AuthLayout>;
}

function AdminDashboard() {
  const [user, setUser] = useState(null);
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [stats, setStats] = useState({ activeProducts: 0, customers: 0, orders: 0, confirmedRevenueToman: 0, lowStockProducts: 0 });
  const [settings, setSettings] = useState({ storeName: "NDR BEAUTY", supportPhone: "", shippingFeeToman: 0, bankName: "", bankOwner: "", bankCard: "", bankAccount: "", bankIban: "", deliveryNote: "" });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [passwordForm, setPasswordForm] = useState({ currentPassword: "", newPassword: "", repeatPassword: "" });
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [form, setForm] = useState({ name: "", category: categories[0], priceToman: "", stockQuantity: "0", imageUrl: "", description: "", brand: "" });

  async function load() {
    setLoading(true);
    setError("");
    try {
      const me = await request("/api/auth/me");
      if (me.user.role !== "admin") throw new Error("دسترسی مدیر لازم است.");
      setUser(me.user);
      const [data, dashboard, orderData, customerData, settingsData] = await Promise.all([
        request("/api/admin/products"),
        request("/api/admin/dashboard"),
        request("/api/admin/orders"),
        request("/api/admin/customers"),
        request("/api/admin/settings")
      ]);
      setProducts(data.products || []);
      setStats(dashboard.stats || {});
      setOrders(orderData.orders || []);
      setCustomers(customerData.customers || []);
      setSettings(current => ({ ...current, ...(settingsData.settings || {}) }));
    } catch (e) {
      if (/وارد حساب|دسترسی مدیر/.test(e.message)) window.location.assign("/ahoraxy");
      else setError(e.message);
    } finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  function change(key, value) { setForm(current => ({ ...current, [key]: value })); }

  async function addProduct(event) {
    event.preventDefault();
    setError(""); setNotice("");
    try {
      await request("/api/admin/products", {
        method: "POST",
        body: JSON.stringify({ ...form, priceToman: Number(form.priceToman), stockQuantity: Number(form.stockQuantity) })
      });
      setForm({ name: "", category: categories[0], priceToman: "", stockQuantity: "0", imageUrl: "", description: "", brand: "" });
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
      <section className="admin-stats-grid" aria-label="آمار فروشگاه">
        <div className="admin-stat"><strong>{Number(stats.activeProducts || 0).toLocaleString("fa-IR")}</strong><span>محصول فعال</span></div>
        <div className="admin-stat"><strong>{Number(stats.orders || 0).toLocaleString("fa-IR")}</strong><span>کل سفارش‌ها</span></div>
        <div className="admin-stat"><strong>{Number(stats.customers || 0).toLocaleString("fa-IR")}</strong><span>مشتری‌ها</span></div>
        <div className="admin-stat"><strong>{money(stats.confirmedRevenueToman)}</strong><span>فروش تأییدشده</span></div>
        <div className="admin-stat"><strong>{Number(stats.lowStockProducts || 0).toLocaleString("fa-IR")}</strong><span>محصول کم‌موجود</span></div>
      </section>
      <section className="admin-panel">
        <div className="panel-title"><h2>آخرین سفارش‌ها</h2><button className="secondary-button" onClick={load}>به‌روزرسانی</button></div>
        {orders.length === 0 ? <p className="admin-empty">هنوز سفارشی ثبت نشده است.</p> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>شماره سفارش</th><th>مشتری</th><th>تلفن</th><th>مبلغ</th><th>وضعیت</th><th>تعداد اقلام</th></tr></thead><tbody>
          {orders.map(order => <tr key={order.id}><td>{order.order_number}</td><td>{order.customer_name}</td><td>{order.customer_phone}</td><td>{money(order.total_toman)}</td><td><select className="order-status-select" aria-label={`وضعیت سفارش ${order.order_number}`} value={order.status} onChange={e => updateOrderStatus(order.id, e.target.value)}>{[["payment_review","در انتظار بررسی پرداخت"],["processing","در حال آماده‌سازی"],["shipped","ارسال‌شده"],["delivered","تحویل‌شده"],["cancelled","لغوشده"],["refunded","مرجوع‌شده"]].map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></td><td>{Number(order.item_count || 0).toLocaleString("fa-IR")}</td></tr>)}
        </tbody></table></div>}
      </section>
      <section className="admin-panel">
        <div className="panel-title"><h2>مشتری‌ها</h2><span className="admin-muted">{customers.length.toLocaleString("fa-IR")} حساب</span></div>
        {customers.length === 0 ? <p className="admin-empty">هنوز مشتری ثبت‌نام نکرده است.</p> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>نام مشتری</th><th>شماره موبایل</th><th>تعداد سفارش</th><th>خرید تأییدشده</th></tr></thead><tbody>
          {customers.map(customer => <tr key={customer.id}><td>{customer.full_name}</td><td>{customer.phone || "—"}</td><td>{Number(customer.order_count || 0).toLocaleString("fa-IR")}</td><td>{money(customer.confirmed_spend_toman)}</td></tr>)}
        </tbody></table></div>}
      </section>
      <section className="admin-panel">
        <h2>افزودن محصول</h2>
        <form className="product-form" onSubmit={addProduct}>
          <label>نام محصول<input required minLength="2" maxLength="180" value={form.name} onChange={e => change("name", e.target.value)} /></label>
          <label>دسته‌بندی<select value={form.category} onChange={e => change("category", e.target.value)}>{categories.map(x => <option key={x}>{x}</option>)}</select></label>
          <label>قیمت فروش (تومان)<input required type="number" min="0" step="1" value={form.priceToman} onChange={e => change("priceToman", e.target.value)} /></label>
          <label>موجودی<input type="number" min="0" step="1" value={form.stockQuantity} onChange={e => change("stockQuantity", e.target.value)} /></label>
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
          <label>رمز جدید (حداقل ۱۲ نویسه)<input required type="password" minLength="12" maxLength="128" autoComplete="new-password" value={passwordForm.newPassword} onChange={e => setPasswordForm(v => ({ ...v, newPassword: e.target.value }))} /></label>
          <label>تکرار رمز جدید<input required type="password" minLength="12" maxLength="128" autoComplete="new-password" value={passwordForm.repeatPassword} onChange={e => setPasswordForm(v => ({ ...v, repeatPassword: e.target.value }))} /></label>
          <button className="primary-button" disabled={passwordBusy}>{passwordBusy ? "در حال ذخیره..." : "تغییر رمز عبور"}</button>
        </form>
      </section>
      <section className="admin-panel">
        <div className="panel-title"><h2>محصولات فروشگاه</h2><button className="secondary-button" onClick={load}>به‌روزرسانی</button></div>
        {products.length === 0 ? <p className="admin-empty">هنوز محصولی ثبت نشده است.</p> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>محصول</th><th>دسته‌بندی</th><th>قیمت (تومان)</th><th>موجودی</th><th>وضعیت</th><th>عملیات</th></tr></thead><tbody>
          {products.map(product => <tr key={product.id}>
            <td><strong>{product.name}</strong><small>{product.brand || "—"}</small></td>
            <td>{product.category}</td>
            <td><input aria-label={`قیمت ${product.name}`} className="table-input" type="number" min="0" defaultValue={product.price_toman} onBlur={e => { if (Number(e.target.value) !== product.price_toman) updateProduct(product.id, { priceToman: Number(e.target.value) }); }} /></td>
            <td><input aria-label={`موجودی ${product.name}`} className="table-input" type="number" min="0" defaultValue={product.stock_quantity} onBlur={e => { if (Number(e.target.value) !== product.stock_quantity) updateProduct(product.id, { stockQuantity: Number(e.target.value) }); }} /></td>
            <td>{product.is_active ? "فعال" : "مخفی"}</td>
            <td><button className="danger-button" onClick={() => archiveProduct(product.id)}>مخفی‌کردن</button></td>
          </tr>)}
        </tbody></table></div>}
      </section>
      <p className="admin-footnote">دسترسی این بخش از سمت سرور کنترل می‌شود؛ مخفی‌کردن صفحه به‌تنهایی مجوز مدیریت ایجاد نمی‌کند.</p>
    </div>
  </main>;
}

function Storefront() {
  const [cart, setCart] = useState([]);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("همه محصولات");
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    request("/api/products")
      .then(data => setProducts(data.products || []))
      .catch(e => setLoadError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const filteredProducts = useMemo(() => products.filter(product => {
    const matchesCategory = category === "همه محصولات" || product.category === category;
    return matchesCategory && product.name.includes(search.trim());
  }), [category, search, products]);

  const addToCart = (product) => setCart(current => [...current, product]);

  return <main className="app">
    <div className="announcement">تجربه‌ای خاص از خرید محصولات زیبایی</div>
    <header className="site-header">
      <Brand />
      <nav className="main-nav" aria-label="منوی اصلی">
        <a href="/">خانه</a><a href="#categories">دسته‌بندی‌ها</a><a href="#products">فروشگاه</a><a href="#about">درباره ما</a><a href="#contact">تماس با ما</a>
      </nav>
      <div className="header-actions">
        <label className="header-search"><span>⌕</span><input value={search} onChange={e => setSearch(e.target.value)} placeholder="جست‌وجوی محصولات..." aria-label="جست‌وجوی محصولات" /></label>
        <a className="account-link" href="/login">حساب کاربری</a>
        <button className="cart-button" type="button" onClick={() => document.getElementById("products")?.scrollIntoView({ behavior: "smooth" })}><span>سبد خرید</span><span className="cart-count">{cart.length}</span></button>
      </div>
    </header>
    <section className="hero">
      <div className="hero-content"><span className="eyebrow">NDR BEAUTY COLLECTION</span><h1>زیبایی تو،<br />امضای انتخاب توست.</h1><p>دنیایی از محصولات آرایشی و مراقبتی را کشف کن و زیبایی را با انتخابی هوشمندانه تجربه کن.</p><a className="primary-button" href="#products">مشاهده محصولات <span>←</span></a></div>
      <div className="hero-visual"><div className="hero-image"><img src="https://images.unsplash.com/photo-1601049541289-9b1b7bbbfe19?w=1000" alt="محصولات زیبایی" /></div><div className="hero-note"><span>BEAUTY</span><strong>زیبایی در جزئیات است.</strong></div></div>
    </section>
    <section className="benefits"><div><span>✧</span><strong>انتخاب هوشمندانه</strong><small>محصولات منتخب زیبایی</small></div><div><span>◇</span><strong>تجربه خرید آسان</strong><small>ساده و مطمئن</small></div><div><span>♡</span><strong>توجه به کیفیت</strong><small>زیبایی با اطمینان</small></div></section>
    <section className="categories-section" id="categories"><div className="section-heading"><div><span className="eyebrow">EXPLORE OUR WORLD</span><h2>دسته‌بندی محصولات</h2></div><p>آنچه برای زیبایی و مراقبت نیاز داری.</p></div><div className="category-list">{categories.slice(0, 3).map((item, index) => <button className="category-card" key={item} onClick={() => { setCategory(item); document.getElementById("products")?.scrollIntoView({ behavior: "smooth" }); }}><span className={`category-art category-art-${index + 1}`}></span><strong>{item}</strong><span className="category-link">مشاهده محصولات ←</span></button>)}</div></section>
    <section className="products-section" id="products"><div className="section-heading"><div><span className="eyebrow">OUR COLLECTION</span><h2>محصولات منتخب</h2></div><p>انتخاب‌هایی برای درخشش بیشتر.</p></div>
      <div className="product-filters"><button className={category === "همه محصولات" ? "filter active" : "filter"} onClick={() => setCategory("همه محصولات")}>همه محصولات</button>{categories.map(item => <button key={item} className={category === item ? "filter active" : "filter"} onClick={() => setCategory(item)}>{item}</button>)}</div>
      {loadError && <p className="form-error">{loadError}</p>}
      {loading ? <p className="empty-products">در حال دریافت محصولات...</p> : <div className="product-grid">{filteredProducts.map(product => <article className="product-card" key={product.id}><div className="product-image">{product.image_url && <img src={product.image_url} alt={product.name} loading="lazy" />}{product.is_featured ? <span className="product-tag">منتخب</span> : null}<button className="quick-add" onClick={() => addToCart(product)} type="button">افزودن به سبد خرید +</button></div><div className="product-info"><span className="product-category">{product.category}</span><h3>{product.name}</h3><div className="product-prices"><strong>{money(product.price_toman)}</strong>{product.compare_at_price_toman ? <del>{money(product.compare_at_price_toman)}</del> : null}</div><small>{product.stock_quantity > 0 ? "موجود" : "ناموجود"}</small></div></article>)}</div>}
      {!loading && filteredProducts.length === 0 && <p className="empty-products">هنوز محصولی در این دسته ثبت نشده است.</p>}
    </section>
    <section className="promo"><div><span className="eyebrow">A LITTLE MORE BEAUTY</span><h2>زیبایی، یک حس خوب روزانه است.</h2><p>مجموعه محصولات NDR BEAUTY را کشف کن.</p><a href="#products" className="primary-button">خرید و مشاهده محصولات</a></div></section>
    <section className="about-section" id="about"><span className="eyebrow">ABOUT NDR BEAUTY</span><h2>زیبایی، با انتخابی هوشمندانه</h2><p>در NDR BEAUTY تلاش می‌کنیم تجربه‌ای ساده، دلنشین و متفاوت از انتخاب محصولات زیبایی ارائه دهیم.</p></section>
    <footer id="contact"><div><strong className="footer-brand">NDR BEAUTY</strong><p>زیبایی، با انتخابی هوشمندانه</p></div><div className="footer-links"><a href="#products">محصولات</a><a href="#about">درباره ما</a><a href="#contact">تماس با ما</a><a href="/ahoraxy">مدیریت</a></div><span>© تمامی حقوق محفوظ است.</span></footer>
  </main>;
}

export default function App() {
  const path = window.location.pathname.replace(/\/$/, "") || "/";
  if (path === "/ahoraxy/dashboard") return <AdminDashboard />;
  if (path === "/ahoraxy") return <LoginPage admin />;
  if (path === "/login") return <LoginPage />;
  if (path === "/register") return <RegisterPage />;
  return <Storefront />;
}
