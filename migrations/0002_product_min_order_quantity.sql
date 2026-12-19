ALTER TABLE products ADD COLUMN min_order_quantity INTEGER NOT NULL DEFAULT 1 CHECK (min_order_quantity >= 1 AND min_order_quantity <= 20);
