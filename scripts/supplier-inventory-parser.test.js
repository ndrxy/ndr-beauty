import { describe, expect, it } from "vitest";
import { parseSupplierProductDetails } from "./supplier-inventory-parser.mjs";

describe("supplier product inventory parser", () => {
  it("reads feature minimum, quantity input bounds and Persian stock text", () => {
    const html = `
      <meta property="product:availability" content="instock" />
      <li>حداقل خرید ۴ عدد</li>
      <p class="stock in-stock">۷۲ در انبار</p>
      <input name="quantity" min="4" max="72" step="4" value="4" />
    `;
    expect(parseSupplierProductDetails(html)).toEqual({ minOrderQuantity: 4, stockQuantity: 72 });
  });

  it("supports Arabic digits and thousands separators", () => {
    const html = `
      <li>حداقل خرید: ٦ عدد</li>
      <p class="stock in-stock">۱٬۲۵۰ در انبار</p>
      <input name="quantity" min="6" max="1250" />
    `;
    expect(parseSupplierProductDetails(html)).toEqual({ minOrderQuantity: 6, stockQuantity: 1250 });
  });

  it("uses the quantity input minimum when the feature list is absent", () => {
    const html = `<p class="stock in-stock">96 در انبار</p><input name="quantity" min="6" max="96" step="6" />`;
    expect(parseSupplierProductDetails(html)).toEqual({ minOrderQuantity: 6, stockQuantity: 96 });
  });

  it("records an explicit out-of-stock product as zero", () => {
    const html = `<meta property="product:availability" content="outofstock" /><p class="stock out-of-stock">ناموجود</p>`;
    expect(parseSupplierProductDetails(html)).toEqual({ minOrderQuantity: null, stockQuantity: 0 });
  });

  it("does not invent stock or minimum quantities when the page exposes neither", () => {
    expect(parseSupplierProductDetails("<main>جزئیات محصول</main>")).toEqual({
      minOrderQuantity: null,
      stockQuantity: null
    });
  });
});
