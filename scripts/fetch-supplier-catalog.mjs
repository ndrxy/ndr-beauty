import { mkdir, readFile, writeFile } from "node:fs/promises";
import { parseSupplierProductDetails } from "./supplier-inventory-parser.mjs";

const base = "https://stararayeshi.com";
const endpoint = new URL("/wp-json/wc/store/v1/products", base);
const userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const perPage = 100;
const maxProducts = 5000;

async function request(url) {
  return fetch(url, {
    headers: { "User-Agent": userAgent, "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.7", "Accept-Language": "fa-IR,fa;q=0.9,en-US;q=0.8,en;q=0.7", "Referer": "https://stararayeshi.com/" },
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

async function mapLimit(items, limit, mapper) {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      await mapper(items[index], index);
    }
  });
  await Promise.all(workers);
}

let previousCatalog = null;
try { previousCatalog = JSON.parse(await readFile("catalog/supplier-products.json", "utf8")); } catch {}
const previousByUrl = new Map((previousCatalog?.products || []).map(product => [product.permalink, product]));
const previousFetchedAt = Date.parse(previousCatalog?.fetchedAt || "");
const cacheFresh = Number.isFinite(previousFetchedAt) && Date.now() - previousFetchedAt < 12 * 60 * 60 * 1000;
if (cacheFresh) {
  for (const product of safeProducts) {
    const previous = previousByUrl.get(product.permalink);
    if (previous?.inventoryStatus === "parsed") {
      product.minOrderQuantity = Number.isInteger(previous.minOrderQuantity) ? previous.minOrderQuantity : null;
      product.stockQuantity = Number.isInteger(previous.stockQuantity) ? previous.stockQuantity : null;
      product.inventoryStatus = "parsed";
      product.inventoryFetchedAt = previous.inventoryFetchedAt || previousCatalog.fetchedAt;
    }
  }
}

const pendingDetails = safeProducts.filter(product => product.inventoryStatus !== "parsed");
let detailSuccess = safeProducts.length - pendingDetails.length, detailFailed = 0, rateLimited = false;
await mapLimit(pendingDetails, 2, async (product, index) => {
  if (rateLimited) {
    product.minOrderQuantity = null;
    product.stockQuantity = null;
    product.inventoryStatus = "rate-limited";
    detailFailed++;
    return;
  }
  try {
    const pageResponse = await get(product.permalink);
    const html = await pageResponse.text();
    const details = parseSupplierProductDetails(html, product.inStock);
    product.minOrderQuantity = details.minOrderQuantity;
    product.stockQuantity = details.stockQuantity;
    product.inventoryStatus = details.minOrderQuantity !== null || details.stockQuantity !== null ? "parsed" : "not-exposed";
    product.inventoryFetchedAt = new Date().toISOString();
    if (product.inventoryStatus === "parsed") detailSuccess++;
  } catch (detailError) {
    product.minOrderQuantity = null;
    product.stockQuantity = null;
    product.inventoryStatus = "fetch-failed";
    detailFailed++;
    if (/HTTP (?:418|429)/.test(String(detailError))) {
      rateLimited = true;
      console.warn("Supplier rate limit detected; remaining detail requests are paused to avoid hammering the source.");
    } else {
      console.warn("Supplier detail fetch failed:", product.sourceId, String(detailError).slice(0, 180));
    }
  }
  await new Promise(resolve => setTimeout(resolve, 350));
  if ((index + 1) % 50 === 0 || index + 1 === pendingDetails.length) {
    console.log(`Read product details: ${index + 1}/${pendingDetails.length} pending; parsed ${detailSuccess}; failed ${detailFailed}; rateLimited ${rateLimited}.`);
  }
});

const inventoryMinCount = safeProducts.filter(product => Number.isInteger(product.minOrderQuantity)).length;
const inventoryStockCount = safeProducts.filter(product => Number.isInteger(product.stockQuantity)).length;
console.log("Supplier inventory extraction:", JSON.stringify({
  products: safeProducts.length,
  detailSuccess,
  detailFailed,
  minOrderQuantityFound: inventoryMinCount,
  stockQuantityFound: inventoryStockCount
}));

if (!safeProducts.length) throw new Error("No usable supplier products were returned.");
const priced = safeProducts.filter(product => product.supplierPriceRaw !== null);
const output = {
  source: base,
  fetchedAt: new Date().toISOString(),
  reportedTotal,
  productCount: safeProducts.length,
  pricedCount: priced.length,
  missingPriceCount: safeProducts.length - priced.length,
  inventoryMinCount,
  inventoryStockCount,
  detailFailed,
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


async function syncInventoryToStaging(products) {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!token) throw new Error("CLOUDFLARE_API_TOKEN is required; staging inventory sync was not attempted.");
  const updates = products.filter(product =>
    Number.isInteger(product.stockQuantity) || Number.isInteger(product.minOrderQuantity)
  );
  const endpoint = "https://api.cloudflare.com/client/v4/accounts/311d81d304c49f46af4701db66950696/d1/database/8537fd8f-f74b-4890-9a20-54b94fea0af7/query";
  let matchedChanges = 0;
  for (let offset = 0; offset < updates.length; offset += 100) {
    const batch = updates.slice(offset, offset + 100).map(product => {
      const assignments = [];
      const params = [];
      if (Number.isInteger(product.stockQuantity)) {
        assignments.push("stock_quantity = ?");
        params.push(String(product.stockQuantity));
      }
      if (Number.isInteger(product.minOrderQuantity)) {
        assignments.push("min_order_quantity = ?");
        params.push(String(product.minOrderQuantity));
      }
      assignments.push("updated_at = ?");
      params.push(String(Math.floor(Date.now() / 1000)));
      params.push(product.permalink);
      return {
        sql: `UPDATE products SET ${assignments.join(", ")} WHERE supplier_url = ?`,
        params
      };
    });
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ batch })
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.success) {
      throw new Error(`Staging D1 inventory batch failed (HTTP ${response.status}): ${JSON.stringify(payload?.errors || payload).slice(0, 600)}`);
    }
    matchedChanges += (payload.result || []).reduce((sum, item) => sum + Number(item.meta?.changes || 0), 0);
    console.log(`Applied staging inventory batch ${Math.floor(offset / 100) + 1}: ${batch.length} exact source URLs.`);
  }
  console.log("Staging D1 inventory sync:", JSON.stringify({
    parsedProducts: updates.length,
    matchedRowsChanged: matchedChanges,
    unmatchedOrUnchanged: updates.length - matchedChanges
  }));
}

await syncInventoryToStaging(safeProducts);
