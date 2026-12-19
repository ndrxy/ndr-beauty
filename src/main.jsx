import React from "react";
import ReactDOM from "react-dom/client";

import "@fontsource/vazirmatn/400.css";
import "@fontsource/vazirmatn/500.css";
import "@fontsource/vazirmatn/600.css";
import "@fontsource/vazirmatn/700.css";
import "@fontsource/vazirmatn/800.css";

import App from "./App.jsx";
import "./styles.css";

class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error("NDR BEAUTY render error:", error, info?.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <main dir="rtl" style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, background: "#F7F2EA", color: "#33251F", fontFamily: "Vazirmatn, sans-serif" }}>
          <section style={{ width: "min(100%, 520px)", padding: 24, border: "1px solid #D8C8B5", borderRadius: 18, background: "#fff", textAlign: "right" }}>
            <h1 style={{ marginTop: 0 }}>خطای نمایش پنل مدیریت</h1>
            <p>برنامه هنگام نمایش این صفحه با خطا روبه‌رو شد. اطلاعات زیر برای تشخیص مشکل است:</p>
            <pre dir="ltr" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", padding: 12, borderRadius: 10, background: "#F4EFE8", fontSize: 13 }}>{String(this.state.error?.message || this.state.error)}</pre>
            <button type="button" onClick={() => window.location.reload()} style={{ padding: "11px 18px", border: 0, borderRadius: 10, background: "#6E4D3B", color: "#fff", font: "inherit" }}>بارگذاری دوباره</button>
            <a href="/ahoraxy" style={{ display: "inline-block", marginRight: 14, color: "#6E4D3B" }}>بازگشت به ورود مدیریت</a>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>
);
