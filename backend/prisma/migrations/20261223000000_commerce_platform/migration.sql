CREATE TABLE IF NOT EXISTS campuses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug VARCHAR(100) NOT NULL UNIQUE,
  name VARCHAR(160) NOT NULL,
  timezone VARCHAR(80) NOT NULL DEFAULT 'Asia/Kolkata',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO campuses (slug, name)
VALUES ('main-campus', 'Main Campus')
ON CONFLICT (slug) DO NOTHING;

UPDATE users SET email = lower(email);
ALTER TABLE users ADD COLUMN IF NOT EXISTS campus_id UUID;
UPDATE users
SET campus_id = (SELECT id FROM campuses WHERE slug = 'main-campus')
WHERE campus_id IS NULL;
ALTER TABLE users ALTER COLUMN campus_id SET NOT NULL;
DO $$ BEGIN
  ALTER TABLE users ADD CONSTRAINT users_campus_id_fkey
    FOREIGN KEY (campus_id) REFERENCES campuses(id) ON DELETE RESTRICT;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE canteens ADD COLUMN IF NOT EXISTS campus_id UUID;
UPDATE canteens
SET campus_id = (SELECT id FROM campuses WHERE slug = 'main-campus')
WHERE campus_id IS NULL;
ALTER TABLE canteens ALTER COLUMN campus_id SET NOT NULL;
DO $$ BEGIN
  ALTER TABLE canteens ADD CONSTRAINT canteens_campus_id_fkey
    FOREIGN KEY (campus_id) REFERENCES campuses(id) ON DELETE RESTRICT;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS canteens_campus_active_idx ON canteens (campus_id, is_active);

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS role VARCHAR(24) NOT NULL DEFAULT 'STUDENT',
  ADD COLUMN IF NOT EXISTS student_id VARCHAR(80),
  ADD COLUMN IF NOT EXISTS college_name VARCHAR(160),
  ADD COLUMN IF NOT EXISTS department VARCHAR(120),
  ADD COLUMN IF NOT EXISTS course VARCHAR(120),
  ADD COLUMN IF NOT EXISTS year INTEGER,
  ADD COLUMN IF NOT EXISTS phone VARCHAR(24),
  ADD COLUMN IF NOT EXISTS profile_image_url TEXT,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS users_role_active_idx ON users (role, is_active);
CREATE UNIQUE INDEX IF NOT EXISTS users_student_id_unique_idx
  ON users (student_id) WHERE student_id IS NOT NULL AND deleted_at IS NULL;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('STUDENT', 'CANTEEN_STAFF', 'ADMIN', 'SUPER_ADMIN'));

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS refresh_tokens_user_expiry_idx
  ON refresh_tokens (user_id, revoked_at, expires_at);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS password_reset_user_expiry_idx
  ON password_reset_tokens (user_id, expires_at);

CREATE TABLE IF NOT EXISTS canteen_staff (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  canteen_id UUID NOT NULL REFERENCES canteens(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, canteen_id)
);
CREATE INDEX IF NOT EXISTS canteen_staff_canteen_idx ON canteen_staff (canteen_id);

CREATE TABLE IF NOT EXISTS categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  canteen_id UUID NOT NULL REFERENCES canteens(id) ON DELETE CASCADE,
  name VARCHAR(60) NOT NULL,
  slug VARCHAR(80) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (canteen_id, slug)
);
CREATE INDEX IF NOT EXISTS categories_canteen_active_idx ON categories (canteen_id, is_active);
INSERT INTO categories (canteen_id, name, slug)
SELECT DISTINCT canteen_id, category, lower(regexp_replace(category, '[^a-zA-Z0-9]+', '-', 'g'))
FROM menu_items
ON CONFLICT (canteen_id, slug) DO NOTHING;

ALTER TABLE menu_items
  ADD COLUMN IF NOT EXISTS category_id UUID REFERENCES categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS image_url TEXT,
  ADD COLUMN IF NOT EXISTS prep_minutes INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS stock_quantity INTEGER,
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
UPDATE menu_items m SET category_id = c.id
FROM categories c
WHERE m.category_id IS NULL AND c.canteen_id = m.canteen_id AND c.name = m.category;
CREATE INDEX IF NOT EXISTS menu_items_canteen_available_idx
  ON menu_items (canteen_id, is_available, archived_at);
CREATE INDEX IF NOT EXISTS menu_items_category_available_idx
  ON menu_items (category_id, is_available);

CREATE TABLE IF NOT EXISTS carts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  canteen_id UUID REFERENCES canteens(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS cart_items (
  cart_id UUID NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  menu_item_id UUID NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 20),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (cart_id, menu_item_id)
);

CREATE TABLE IF NOT EXISTS pickup_slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  canteen_id UUID NOT NULL REFERENCES canteens(id) ON DELETE CASCADE,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  capacity INTEGER NOT NULL CHECK (capacity > 0),
  booked INTEGER NOT NULL DEFAULT 0 CHECK (booked >= 0 AND booked <= capacity),
  is_open BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS pickup_slots_canteen_open_start_idx
  ON pickup_slots (canteen_id, is_open, starts_at);

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS order_number VARCHAR(24),
  ADD COLUMN IF NOT EXISTS pickup_slot_id UUID REFERENCES pickup_slots(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128),
  ADD COLUMN IF NOT EXISTS idempotency_hash CHAR(64),
  ADD COLUMN IF NOT EXISTS rejection_reason VARCHAR(240),
  ADD COLUMN IF NOT EXISTS cancellation_reason VARCHAR(240);
UPDATE orders SET order_number = 'CB-' || upper(substr(replace(id::text, '-', ''), 1, 12))
WHERE order_number IS NULL;
ALTER TABLE orders ALTER COLUMN order_number SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS orders_order_number_unique_idx ON orders (order_number);
CREATE UNIQUE INDEX IF NOT EXISTS orders_user_idempotency_unique_idx
  ON orders (user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS orders_pickup_status_idx ON orders (pickup_slot_id, status);
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_status_check
  CHECK (status IN ('placed', 'pending', 'confirmed', 'accepted', 'preparing', 'ready', 'completed', 'cancelled', 'rejected'));

CREATE TABLE IF NOT EXISTS order_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  changed_by_id UUID REFERENCES users(id) ON DELETE SET NULL,
  from_status VARCHAR(24),
  to_status VARCHAR(24) NOT NULL,
  note VARCHAR(240),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS order_status_history_order_created_idx
  ON order_status_history (order_id, created_at);
INSERT INTO order_status_history (order_id, from_status, to_status, note)
SELECT id, NULL, status, 'Imported order status'
FROM orders
WHERE NOT EXISTS (SELECT 1 FROM order_status_history h WHERE h.order_id = orders.id);

CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL UNIQUE REFERENCES orders(id) ON DELETE RESTRICT,
  provider VARCHAR(24) NOT NULL,
  provider_order_id VARCHAR(120) UNIQUE,
  provider_payment_id VARCHAR(120) UNIQUE,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  status VARCHAR(24) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'success', 'failed', 'refunded', 'cancelled', 'refund_pending')),
  failure_reason VARCHAR(240),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payments_order_created_idx ON payments (order_id, created_at);

CREATE TABLE IF NOT EXISTS payment_webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider VARCHAR(24) NOT NULL,
  event_id VARCHAR(160) NOT NULL,
  event_type VARCHAR(100) NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, event_id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
  type VARCHAR(40) NOT NULL,
  title VARCHAR(160) NOT NULL,
  body VARCHAR(500) NOT NULL,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_user_created_idx
  ON notifications (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS device_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  platform VARCHAR(24) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS device_tokens_user_idx ON device_tokens (user_id);

CREATE TABLE IF NOT EXISTS admin_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
  action VARCHAR(100) NOT NULL,
  entity_type VARCHAR(80) NOT NULL,
  entity_id VARCHAR(80),
  metadata JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_logs_actor_created_idx ON admin_logs (actor_id, created_at DESC);

CREATE TABLE IF NOT EXISTS system_settings (
  key VARCHAR(100) PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
