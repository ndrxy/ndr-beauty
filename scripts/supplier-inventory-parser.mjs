function normalizeDigits(value) {
  return String(value || "")
    .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 1632));
}

function integerValue(value) {
  const normalized = normalizeDigits(value).replace(/[٬،,\s]/g, "");
  const match = normalized.match(/\d+/);
  if (!match) return null;
  const number = Number(match[0]);
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
}

function decodeText(value) {
  return String(value || "")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&zwnj;/gi, "‌")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function attributes(tag) {
  const result = {};
  for (const match of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    result[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? "";
  }
  return result;
}

export function parseSupplierProductDetails(html, apiInStock = true) {
  const source = String(html || "");
  const quantityInput = [...source.matchAll(/<input\b[^>]*>/gi)]
    .map(match => ({ tag: match[0], attrs: attributes(match[0]) }))
    .find(item => item.attrs.name?.toLowerCase() === "quantity");
  const inputMin = quantityInput ? integerValue(quantityInput.attrs.min) : null;
  const inputMax = quantityInput ? integerValue(quantityInput.attrs.max) : null;

  const featureText = decodeText(source);
  const featureMatch = featureText.match(/حداقل\s*(?:تعداد\s*)?خرید\s*[:：]?\s*([0-9۰-۹٠-٩][0-9۰-۹٠-٩٬،,.\s]*)/i);
  const featureMin = featureMatch ? integerValue(featureMatch[1]) : null;
  const minOrderQuantity = featureMin ?? inputMin;

  const availability = source.match(/<meta\b[^>]*property=["']product:availability["'][^>]*content=["']([^"']+)["'][^>]*>/i)?.[1]?.toLowerCase();
  const stockParagraph = [...source.matchAll(/<p\b[^>]*class=["'][^"']*\bstock\b[^"']*["'][^>]*>[\s\S]*?<\/p>/gi)]
    .map(match => ({ html: match[0], text: decodeText(match[0]) }))[0];
  const outOfStock = /outofstock|out-of-stock/i.test(availability || "") ||
    /class=["'][^"']*out-of-stock/i.test(stockParagraph?.html || "") ||
    /ناموجود|اتمام\s*موجودی/i.test(stockParagraph?.text || "");

  let stockQuantity = null;
  if (outOfStock || apiInStock === false) {
    stockQuantity = 0;
  } else if (stockParagraph) {
    stockQuantity = integerValue(stockParagraph.text);
  }
  if (stockQuantity === null && inputMax !== null && apiInStock !== false) {
    stockQuantity = inputMax;
  }

  return { minOrderQuantity, stockQuantity };
}
