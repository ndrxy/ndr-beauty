import { mkdir, writeFile } from "node:fs/promises";

const base = "https://stararayeshi.com";
const endpoint = new URL("/wp-json/wc/store/v1/products", base);
const userAgent = "NDR-BEAUTY-CatalogImporter/1.0";
const maxProducts = 5000;
const perPage = 100;

async function get(url) {
  const options = {
    headers: { "User-Agent": userAgent, "Accept": "application/json, application/xml, */*" },
    redirect: "follow",
    signal: AbortSignal.timeout(25000)
  };
  let response = await fetch(url, options);
  if (!response.ok && response.status === 500 && url.pathname.endsWith("/products")) {
    const retryUrl = new URL(url);
    retryUrl.searchParams.set("exclude", "541");
    response = await fetch(retryUrl, options);
    if (response.ok) console.warn("Supplier API failed on product ID 541; retried this page excluding that single broken record.");
  }
  if (!response.ok) throw new Error(`Supplier request failed: HTTP ${response.status} at ${url}: ${(await response.text()).slice(0, 400)}`);
  return response;
}

const robotsResponse = await get(new URL("/robots.txt", base));
const robots = await robotsResponse.text();
let applies = false;
for (const line of robots.split(/\r?\n/)) {
  const match = line.split("#")[0].trim().match(/^([^:]+):\s*(.*)$/);
  if (!match) continue;
  const key = match[1].toLowerCase(), value = match[2].trim();
  if (key === "user-agent") applies = value === "*" || value.toLowerCase() === userAgent.toLowerCase();
  if (applies && key === "disallow" && value && ("/wp-json/".startsWith(value) || value.startsWith("/wp-json"))) {
    throw new Error("Supplier robots.txt disallows the public WordPress API; import stopped.");
  }
}

const products = [];
let page = 1, totalPages = null, reportedTotal = null;
while (products.length < maxProducts) {
  const url = new URL(endpoint);
  url.searchParams.set("per_page", String(perPage));
  url.searchParams.set("page", String(page));
  const response = await get(url);
  const batch = await response.json();
  if (!Array.isArray(batch)) throw new Error("Supplier API did not return a product array.");
  if (totalPages === null) {
    totalPages = Number(response.headers.get("X-WP-TotalPages") || 0) || null;
    reportedTotal = Number(response.headers.get("X-WP-Total") || 0) || null;
    console.log(`Supplier catalog: ${reportedTotal ?? "unknown"} products, ${totalPages ?? "unknown"} pages.`);
  }
  if (!batch.length) break;
  products.push(...batch);
  console.log(`Fetched page ${page}: ${batch.length} products.`);
  if (batch.length < perPage || (totalPages && page >= totalPages)) break;
  page++;
}
if (!products.length) throw new Error("No public supplier products were returned.");
if (totalPages && page < totalPages && products.length >= maxProducts) throw new Error("Catalog exceeds 5,000-product safety cap; partial import cancelled.");

const safeProducts = products.map(product => ({
  name: String(product.name || "").trim(),
  sku: String(product.sku || product.id || "").trim(),
  permalink: (() => {
    try {
      const url = new URL(String(product.permalink || ""));
      return url.protocol === "https:" && url.hostname === "stararayeshi.com" ? url.href : "";
    } catch { return ""; }
  })(),
  categories: Array.isArray(product.categories)
    ? product.categories.map(category => String(category?.name || "").trim()).filter(Boolean)
    : []
})).filter(product => product.name.length >= 2 && product.permalink);
const output = { source: base, fetchedAt: new Date().toISOString(), reportedTotal, reportedPages: totalPages, productCount: safeProducts.length, products: safeProducts };
await mkdir("catalog", { recursive: true });
await writeFile("catalog/supplier-products.json", JSON.stringify(output, null, 2) + "\n");
console.log(`Saved catalogue metadata snapshot: ${safeProducts.length} products.`);
console.log("Descriptions, images and prices were excluded from the snapshot.");
