import { mkdir, writeFile } from "node:fs/promises";

const base = "https://stararayeshi.com";
const endpoint = new URL("/wp-json/wc/store/v1/products", base);
const userAgent = "NDR-BEAUTY-CatalogImporter/1.0";
const perChunk = 100;
const maxProducts = 5000;
const unavailableOffsets = [];

async function request(url) {
  return fetch(url, {
    headers: { "User-Agent": userAgent, "Accept": "application/json, application/xml, */*" },
    redirect: "follow",
    signal: AbortSignal.timeout(25000)
  });
}

const robotsResponse = await request(new URL("/robots.txt", base));
if (!robotsResponse.ok) throw new Error(`Cannot verify supplier robots.txt: HTTP ${robotsResponse.status}`);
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

async function fetchRange(offset, limit) {
  const url = new URL(endpoint);
  url.searchParams.set("per_page", String(limit));
  url.searchParams.set("offset", String(offset));
  const response = await request(url);
  if (response.ok) {
    const data = await response.json();
    if (!Array.isArray(data)) throw new Error(`Unexpected supplier response at offset ${offset}.`);
    return { data, total: Number(response.headers.get("X-WP-Total") || 0) || null };
  }
  if (response.status === 500 && limit > 1) {
    const leftSize = Math.floor(limit / 2);
    console.warn(`Supplier API error for offset ${offset}, size ${limit}; splitting range to isolate the broken record.`);
    const left = await fetchRange(offset, leftSize);
    const right = await fetchRange(offset + leftSize, limit - leftSize);
    return { data: [...left.data, ...right.data], total: left.total || right.total };
  }
  if (response.status === 500 && limit === 1) {
    unavailableOffsets.push(offset);
    console.warn(`One supplier record at offset ${offset} cannot be read; continuing without corrupting the remaining catalogue.`);
    return { data: [], total: null };
  }
  throw new Error(`Supplier request failed: HTTP ${response.status} at offset ${offset}: ${(await response.text()).slice(0, 300)}`);
}

const first = await fetchRange(0, perChunk);
const reportedTotal = first.total;
if (!reportedTotal) throw new Error("Supplier API did not report a product total.");
if (reportedTotal > maxProducts) throw new Error(`Supplier catalog has ${reportedTotal} products, above the ${maxProducts} safety cap.`);
const products = [...first.data];
console.log(`Supplier catalog reports ${reportedTotal} products.`);
for (let offset = perChunk; offset < reportedTotal; offset += perChunk) {
  const result = await fetchRange(offset, Math.min(perChunk, reportedTotal - offset));
  products.push(...result.data);
  console.log(`Fetched through offset ${Math.min(offset + perChunk, reportedTotal)} / ${reportedTotal}.`);
}

let recovered541 = false;
if (unavailableOffsets.length) {
  try {
    const response = await request(new URL("/wp-json/wc/store/v1/products/541", base));
    if (response.ok) {
      const item = await response.json();
      if (item?.id) { products.push(item); recovered541 = true; }
    }
  } catch {}
  if (!recovered541) {
    try {
      const response = await request(new URL("/wp-json/wp/v2/product/541?_embed", base));
      if (response.ok) {
        const post = await response.json();
        if (post?.id) {
          products.push({
            id: post.id, name: post.title?.rendered || "", slug: post.slug || "",
            permalink: post.link || "", prices: null, categories: [], images: []
          });
          recovered541 = true;
        }
      }
    } catch {}
  }
}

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
  return {
    sourceId: String(product.id),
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
const output = {
  source: base,
  fetchedAt: new Date().toISOString(),
  reportedTotal,
  fetchedUniqueCount: safeProducts.length,
  unavailableOffsets,
  recoveredProduct541: recovered541,
  products: safeProducts
};
await mkdir("catalog", { recursive: true });
await writeFile("catalog/supplier-products.json", JSON.stringify(output, null, 2) + "\n");
console.log(`Saved ${safeProducts.length} of ${reportedTotal} supplier products; unavailable offsets: ${unavailableOffsets.join(",") || "none"}.`);
console.log("Supplier currency sample:", JSON.stringify(safeProducts[0] && {
  price: safeProducts[0].supplierPriceRaw,
  code: safeProducts[0].currencyCode,
  minorUnit: safeProducts[0].currencyMinorUnit,
  symbol: safeProducts[0].currencySymbol,
  suffix: safeProducts[0].currencySuffix
}));
