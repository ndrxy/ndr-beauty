
import { useMemo, useState } from "react";

const products = [
  {
    id: 1,
    name: "کرم آبرسان و مرطوب‌کننده",
    category: "مراقبت پوست",
    price: 485000,
    oldPrice: 590000,
    image: "https://images.unsplash.com/photo-1608248543803-ba4f8c70ae0b?w=700",
    tag: "پرفروش",
  },
  {
    id: 2,
    name: "ست محصولات مراقبت پوستی",
    category: "مراقبت پوست",
    price: 890000,
    oldPrice: null,
    image: "https://images.unsplash.com/photo-1556229010-6c3f2c9ca5f8?w=700",
    tag: "ویژه",
  },
  {
    id: 3,
    name: "ست براش آرایشی",
    category: "لوازم آرایشی",
    price: 620000,
    oldPrice: 750000,
    image: "https://images.unsplash.com/photo-1596462502278-27bfdc403348?w=700",
    tag: "تخفیف",
  },
  {
    id: 4,
    name: "محصولات زیبایی و مراقبت",
    category: "زیبایی",
    price: 540000,
    oldPrice: null,
    image: "https://images.unsplash.com/photo-1598440947619-2c35fc9aa908?w=700",
    tag: "",
  },
];

const categories = ["همه محصولات", "مراقبت پوست", "لوازم آرایشی", "زیبایی"];

const money = (value) =>
  new Intl.NumberFormat("fa-IR").format(value) + " تومان";

export default function App() {
  const [cart, setCart] = useState([]);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("همه محصولات");

  const filteredProducts = useMemo(() => {
    return products.filter((product) => {
      const matchesCategory =
        category === "همه محصولات" || product.category === category;
      const matchesSearch = product.name.includes(search.trim());
      return matchesCategory && matchesSearch;
    });
  }, [category, search]);

  const addToCart = (product) => {
    setCart((current) => [...current, product]);
  };

  return (
    <main className="app">
      <div className="announcement">
        تجربه‌ای خاص از خرید محصولات زیبایی
      </div>

      <header className="site-header">
        <a className="brand" href="#" aria-label="NDR BEAUTY">
          <span className="brand-name">NDR BEAUTY</span>
          <span className="brand-subtitle">زیبایی، با انتخابی هوشمندانه</span>
        </a>

        <nav className="main-nav" aria-label="منوی اصلی">
          <a href="#">خانه</a>
          <a href="#categories">دسته‌بندی‌ها</a>
          <a href="#products">فروشگاه</a>
          <a href="#about">درباره ما</a>
          <a href="#contact">تماس با ما</a>
        </nav>

        <div className="header-actions">
          <label className="header-search">
            <span>⌕</span>
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="جست‌وجوی محصولات..."
              aria-label="جست‌وجوی محصولات"
            />
          </label>

          <button
            className="cart-button"
            type="button"
            onClick={() =>
              document.getElementById("products")?.scrollIntoView({
                behavior: "smooth",
              })
            }
          >
            <span>سبد خرید</span>
            <span className="cart-count">{cart.length}</span>
          </button>
        </div>
      </header>

      <section className="hero">
        <div className="hero-content">
          <span className="eyebrow">NDR BEAUTY COLLECTION</span>
          <h1>
            زیبایی تو،
            <br />
            امضای انتخاب توست.
          </h1>
          <p>
            دنیایی از محصولات آرایشی و مراقبتی را کشف کن
            و زیبایی را با انتخابی هوشمندانه تجربه کن.
          </p>
          <a className="primary-button" href="#products">
            مشاهده محصولات <span>←</span>
          </a>
        </div>

        <div className="hero-visual">
          <div className="hero-image">
            <img
              src="https://images.unsplash.com/photo-1601049541289-9b1b7bbbfe19?w=1000"
              alt="محصولات زیبایی"
            />
          </div>
          <div className="hero-note">
            <span>BEAUTY</span>
            <strong>زیبایی در جزئیات است.</strong>
          </div>
        </div>
      </section>

      <section className="benefits">
        <div><span>✧</span><strong>انتخاب هوشمندانه</strong><small>محصولات منتخب زیبایی</small></div>
        <div><span>◇</span><strong>تجربه خرید آسان</strong><small>ساده و مطمئن</small></div>
        <div><span>♡</span><strong>توجه به کیفیت</strong><small>زیبایی با اطمینان</small></div>
      </section>

      <section className="categories-section" id="categories">
        <div className="section-heading">
          <div>
            <span className="eyebrow">EXPLORE OUR WORLD</span>
            <h2>دسته‌بندی محصولات</h2>
          </div>
          <p>آنچه برای زیبایی و مراقبت نیاز داری.</p>
        </div>

        <div className="category-list">
          {categories.slice(1).map((item, index) => (
            <button
              className="category-card"
              key={item}
              onClick={() => {
                setCategory(item);
                document.getElementById("products")?.scrollIntoView({
                  behavior: "smooth",
                });
              }}
            >
              <span className={`category-art category-art-${index + 1}`}>
                {["✧", "♡", "◇"][index]}
              </span>
              <strong>{item}</strong>
              <span className="category-link">مشاهده محصولات ←</span>
            </button>
          ))}
        </div>
      </section>

      <section className="products-section" id="products">
        <div className="section-heading">
          <div>
            <span className="eyebrow">OUR COLLECTION</span>
            <h2>محصولات منتخب</h2>
          </div>
          <p>انتخاب‌هایی برای درخشش بیشتر.</p>
        </div>

        <div className="product-filters">
          {categories.map((item) => (
            <button
              key={item}
              className={category === item ? "filter active" : "filter"}
              onClick={() => setCategory(item)}
            >
              {item}
            </button>
          ))}
        </div>

        <div className="product-grid">
          {filteredProducts.map((product) => (
            <article className="product-card" key={product.id}>
              <div className="product-image">
                <img src={product.image} alt={product.name} loading="lazy" />
                {product.tag && <span className="product-tag">{product.tag}</span>}
                <button
                  className="quick-add"
                  onClick={() => addToCart(product)}
                  type="button"
                >
                  افزودن به سبد خرید +
                </button>
              </div>

              <div className="product-info">
                <span className="product-category">{product.category}</span>
                <h3>{product.name}</h3>
                <div className="product-prices">
                  <strong>{money(product.price)}</strong>
                  {product.oldPrice && (
                    <del>{money(product.oldPrice)}</del>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>

        {filteredProducts.length === 0 && (
          <p className="empty-products">محصولی با این مشخصات پیدا نشد.</p>
        )}
      </section>

      <section className="promo">
        <div>
          <span className="eyebrow">A LITTLE MORE BEAUTY</span>
          <h2>زیبایی، یک حس خوب روزانه است.</h2>
          <p>مجموعه محصولات NDR BEAUTY را کشف کن.</p>
          <a href="#products" className="primary-button">خرید و مشاهده محصولات</a>
        </div>
      </section>

      <section className="about-section" id="about">
        <span className="eyebrow">ABOUT NDR BEAUTY</span>
        <h2>زیبایی، با انتخابی هوشمندانه</h2>
        <p>
          در NDR BEAUTY تلاش می‌کنیم تجربه‌ای ساده، دلنشین
          و متفاوت از انتخاب محصولات زیبایی ارائه دهیم.
        </p>
      </section>

      <footer id="contact">
        <div>
          <strong className="footer-brand">NDR BEAUTY</strong>
          <p>زیبایی، با انتخابی هوشمندانه</p>
        </div>
        <div className="footer-links">
          <a href="#products">محصولات</a>
          <a href="#about">درباره ما</a>
          <a href="#contact">تماس با ما</a>
        </div>
        <span>© تمامی حقوق محفوظ است.</span>
      </footer>
    </main>
  );
}
