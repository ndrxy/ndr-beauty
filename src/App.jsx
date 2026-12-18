
export default function App() {
  return (
    <main className="app">
      <header className="site-header">
        <div className="brand">
          <span className="brand-name">NDR BEAUTY</span>
          <span className="brand-subtitle">زیبایی، با انتخابی هوشمندانه</span>
        </div>

        <nav className="main-nav" aria-label="منوی اصلی">
          <a href="/">خانه</a>
          <a href="#products">محصولات</a>
          <a href="#about">درباره ما</a>
          <a href="#contact">تماس با ما</a>
        </nav>

        <button className="cart-button" type="button">
          سبد خرید
          <span>۰</span>
        </button>
      </header>

      <section className="hero">
        <div className="hero-content">
          <span className="eyebrow">NDR BEAUTY COLLECTION</span>
          <h1>زیبایی، از انتخاب تو آغاز می‌شود.</h1>
          <p>
            مجموعه‌ای از محصولات آرایشی و مراقبتی برای
            تجربه‌ای متفاوت از زیبایی.
          </p>
          <a className="primary-button" href="#products">
            مشاهده محصولات
          </a>
        </div>
      </section>

      <section className="products-section" id="products">
        <span className="eyebrow">OUR COLLECTION</span>
        <h2>محصولات منتخب</h2>
        <p>به‌زودی مجموعه محصولات NDR BEAUTY اینجا قرار می‌گیرد.</p>
      </section>

      <footer id="contact">
        <strong>NDR BEAUTY</strong>
        <p>زیبایی، با انتخابی هوشمندانه</p>
        <span>© تمامی حقوق محفوظ است.</span>
      </footer>
    </main>
  );
}
