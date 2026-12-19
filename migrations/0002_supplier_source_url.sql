ALTER TABLE products ADD COLUMN supplier_url TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_products_supplier_url ON products(supplier_url);
