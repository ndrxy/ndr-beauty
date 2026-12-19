import { mkdir, writeFile } from "node:fs/promises";

const base = "https://stararayeshi.com";
const endpoint = new URL("/wp-json/wc/store/v1/products", base);
const userAgent = "NDR-BEAUTY-CatalogImporter/1.0";
const perPage = 100;
const maxProducts = 5000;

async function request(url) {
  return fetch(url, {
    headers: { "User-Agent": userAgent, "Accept": "application/json, application/xml, */*" },
    redirect: "follow",
    signal: AbortSignal.timeout(25000)
  });
}
async function get(url) {
  let response = await request(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}: ${(await response.text()).slice(0, 250)}`);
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

let exceptionalProduct = null;
try {
  const response = await get(new URL("/wp-json/wc/store/v1/products/541", base));
  exceptionalProduct = await response.json();
} catch {
  try {
    const response = await get(new URL("/wp-json/wp/v2/product/541?_embed", base));
    const post = await response.json();
    const media = post?._embedded?.["wp:featuredmedia"]?.[0]?.source_url || "";
    exceptionalProduct = {
      id: post.id, name: post.title?.rendered || "", slug: post.slug || "",
      permalink: post.link || "", prices: null, categories: [], attributes: [],
      images: media ? [{ src: media }] : [], is_in_stock: true
    };
    console.log("Product 541 recovered from WordPress REST; supplier price is unavailable and it will remain hidden.");
  } catch {
    console.warn("Product 541 metadata could not be recovered; the source API will be retried through pagination.");
  }
}

const products = [];
let page = 1, totalPages = null, reportedTotal = null;
while (products.length < maxProducts) {
  const url = new URL(endpoint);
  url.searchParams.set("per_page", String(perPage));
  url.searchParams.set("page", String(page));
  url.searchParams.set("exclude", "541");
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
if (exceptionalProduct?.id) products.push(exceptionalProduct);
if (!products.length) throw new Error("No public supplier products were returned.");
if (totalPages && page < totalPages && products.length >= maxProducts) throw new Error("Catalog exceeds 5,000-product safety cap.");

const unique = new Map();
for (const product of products) {
  if (!product?.id || unique.has(String(product.id))) continue;
  unique.set(String(product.id), product);
}
const safeProducts = [...unique.values()].map(product => {
  const brandAttribute = Array.isArray(product.attributes)
    ? product.attributes.find(attribute => /brand|برند/i.test(String(attribute?.name || "")))
    : null;
  const image = Array.isArray(product.images) ? product.images.find(item => item?.src)?.src : "";
  let imageUrl = "";
  try {
    const parsed = new URL(String(image || ""));
    if (parsed.protocol === "https:") imageUrl = parsed.href;
  } catch {}
  const prices = product.prices || {};
  const permalink = (() => {
    try {
      const url = new URL(String(product.permalink || ""));
      return url.protocol === "https:" && url.hostname === "stararayeshi.com" ? url.href : "";
    } catch { return ""; }
  })();
  return {
    sourceId: String(product.id),
    name: String(product.name || "").trim(),
    sku: String(product.sku || product.id || "").trim(),
    permalink,
    categories: Array.isArray(product.categories)
      ? product.categories.map(category => String(category?.name || "").trim()).filter(Boolean)
      : [],
    brand: String(brandAttribute?.terms?.[0]?.name || ""),
    supplierPriceRaw: prices.price == null ? null : String(prices.price),
    currencyCode: String(prices.currency_code || ""),
    currencyMinorUnit: Number.isInteger(prices.currency_minor_unit) ? prices.currency_minor_unit : null,
    currencySymbol: String(prices.currency_symbol || ""),
    currencySuffix: String(prices.currency_suffix || ""),
    imageUrl,
    inStock: product.is_in_stock !== false && product.stock_status !== "outofstock"
  };
}).filter(product => product.name.length >= 2 && product.permalink);

if (!safeProducts.length) throw new Error("No usable supplier products were returned.");
const priced = safeProducts.filter(product => product.supplierPriceRaw !== null);
const output = {
  source: base,
  fetchedAt: new Date().toISOString(),
  reportedTotal,
  productCount: safeProducts.length,
  pricedCount: priced.length,
  missingPriceCount: safeProducts.length - priced.length,
  products: safeProducts
};
await mkdir("catalog", { recursive: true });
await writeFile("catalog/supplier-products.json", JSON.stringify(output, null, 2) + "\n");
console.log(`Saved ${safeProducts.length} products; ${priced.length} have supplier prices and ${safeProducts.length - priced.length} do not.`);
console.log("Supplier currency sample:", JSON.stringify(priced[0] && {
  price: priced[0].supplierPriceRaw,
  code: priced[0].currencyCode,
  minorUnit: priced[0].currencyMinorUnit,
  symbol: priced[0].currencySymbol,
  suffix: priced[0].currencySuffix
}));


const diagnosticSamples = [...safeProducts.filter(product => product.permalink === "https://stararayeshi.com/product/pink-in-sweet-night-blossom-body-mist/"), ...safeProducts.slice(0, 2)];
for (const sample of diagnosticSamples) {
  try {
    const pageResponse = await get(sample.permalink);
    const html = await pageResponse.text();
    const patterns = [
      /<input[^>]*(?:name=["']quantity["']|class=["'][^"']*qty[^"']*["'])[^>]*>/gi,
      /<[^>]+(?:stock|quantity|inventory)[^>]*>[^<]{0,180}/gi,
      /<[^>]+>[^<]*(?:حداقل\s*(?:تعداد\s*)?خرید|مانده\s*در\s*انبار|تعداد\s*(?:مانده|موجود)|موجودی\s*انبار)[^<]{0,180}/gi
    ];
    const matches = patterns.map(pattern => [...html.matchAll(pattern)].slice(0, 8).map(match => match[0].replace(/\\s+/g, " ").slice(0, 500)));
    console.log("Supplier product-page diagnostic:", JSON.stringify({ id: sample.sourceId, name: sample.name, status: pageResponse.status, htmlLength: html.length, matches }));
  } catch (diagnosticError) {
    console.warn("Supplier product-page diagnostic failed:", sample.sourceId, String(diagnosticError).slice(0, 200));
  }
}
