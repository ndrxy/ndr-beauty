-- Publish priced catalogue entries with a 35% markup over supplier cost.
-- Zero-stock products remain visible; customers can submit stock inquiries instead of ordering.
UPDATE products
SET price_toman = CAST(ROUND(cost_toman * 1.35) AS INTEGER),
    is_active = 1,
    updated_at = CAST(strftime('%s','now') AS INTEGER)
WHERE cost_toman IS NOT NULL AND cost_toman > 0;
