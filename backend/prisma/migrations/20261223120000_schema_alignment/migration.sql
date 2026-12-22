ALTER TABLE canteens
  ADD COLUMN IF NOT EXISTS opens_at VARCHAR(5),
  ADD COLUMN IF NOT EXISTS closes_at VARCHAR(5);

ALTER TABLE admin_logs DROP CONSTRAINT admin_logs_actor_id_fkey;
ALTER TABLE canteen_staff DROP CONSTRAINT canteen_staff_canteen_id_fkey;
ALTER TABLE canteen_staff DROP CONSTRAINT canteen_staff_user_id_fkey;
ALTER TABLE canteens DROP CONSTRAINT canteens_campus_id_fkey;
ALTER TABLE cart_items DROP CONSTRAINT cart_items_cart_id_fkey;
ALTER TABLE cart_items DROP CONSTRAINT cart_items_menu_item_id_fkey;
ALTER TABLE carts DROP CONSTRAINT carts_canteen_id_fkey;
ALTER TABLE carts DROP CONSTRAINT carts_user_id_fkey;
ALTER TABLE categories DROP CONSTRAINT categories_canteen_id_fkey;
ALTER TABLE device_tokens DROP CONSTRAINT device_tokens_user_id_fkey;
ALTER TABLE menu_items DROP CONSTRAINT menu_items_canteen_id_fkey;
ALTER TABLE menu_items DROP CONSTRAINT menu_items_category_id_fkey;
ALTER TABLE notifications DROP CONSTRAINT notifications_order_id_fkey;
ALTER TABLE notifications DROP CONSTRAINT notifications_user_id_fkey;
ALTER TABLE order_items DROP CONSTRAINT order_items_menu_item_id_fkey;
ALTER TABLE order_items DROP CONSTRAINT order_items_order_id_fkey;
ALTER TABLE order_status_history DROP CONSTRAINT order_status_history_changed_by_id_fkey;
ALTER TABLE order_status_history DROP CONSTRAINT order_status_history_order_id_fkey;
ALTER TABLE orders DROP CONSTRAINT orders_canteen_id_fkey;
ALTER TABLE orders DROP CONSTRAINT orders_pickup_slot_id_fkey;
ALTER TABLE orders DROP CONSTRAINT orders_user_id_fkey;
ALTER TABLE password_reset_tokens DROP CONSTRAINT password_reset_tokens_user_id_fkey;
ALTER TABLE payments DROP CONSTRAINT payments_order_id_fkey;
ALTER TABLE pickup_slots DROP CONSTRAINT pickup_slots_canteen_id_fkey;
ALTER TABLE refresh_tokens DROP CONSTRAINT refresh_tokens_user_id_fkey;
ALTER TABLE users DROP CONSTRAINT users_campus_id_fkey;

ALTER TABLE admin_logs ADD CONSTRAINT admin_logs_actor_id_fkey
  FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE canteen_staff ADD CONSTRAINT canteen_staff_canteen_id_fkey
  FOREIGN KEY (canteen_id) REFERENCES canteens(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE canteen_staff ADD CONSTRAINT canteen_staff_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE canteens ADD CONSTRAINT canteens_campus_id_fkey
  FOREIGN KEY (campus_id) REFERENCES campuses(id) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE cart_items ADD CONSTRAINT cart_items_cart_id_fkey
  FOREIGN KEY (cart_id) REFERENCES carts(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE cart_items ADD CONSTRAINT cart_items_menu_item_id_fkey
  FOREIGN KEY (menu_item_id) REFERENCES menu_items(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE carts ADD CONSTRAINT carts_canteen_id_fkey
  FOREIGN KEY (canteen_id) REFERENCES canteens(id) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE carts ADD CONSTRAINT carts_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE categories ADD CONSTRAINT categories_canteen_id_fkey
  FOREIGN KEY (canteen_id) REFERENCES canteens(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE device_tokens ADD CONSTRAINT device_tokens_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE menu_items ADD CONSTRAINT menu_items_canteen_id_fkey
  FOREIGN KEY (canteen_id) REFERENCES canteens(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE menu_items ADD CONSTRAINT menu_items_category_id_fkey
  FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE notifications ADD CONSTRAINT notifications_order_id_fkey
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE notifications ADD CONSTRAINT notifications_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE order_items ADD CONSTRAINT order_items_menu_item_id_fkey
  FOREIGN KEY (menu_item_id) REFERENCES menu_items(id) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE order_items ADD CONSTRAINT order_items_order_id_fkey
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE order_status_history ADD CONSTRAINT order_status_history_changed_by_id_fkey
  FOREIGN KEY (changed_by_id) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE order_status_history ADD CONSTRAINT order_status_history_order_id_fkey
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE orders ADD CONSTRAINT orders_canteen_id_fkey
  FOREIGN KEY (canteen_id) REFERENCES canteens(id) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE orders ADD CONSTRAINT orders_pickup_slot_id_fkey
  FOREIGN KEY (pickup_slot_id) REFERENCES pickup_slots(id) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE orders ADD CONSTRAINT orders_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE password_reset_tokens ADD CONSTRAINT password_reset_tokens_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE payments ADD CONSTRAINT payments_order_id_fkey
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE pickup_slots ADD CONSTRAINT pickup_slots_canteen_id_fkey
  FOREIGN KEY (canteen_id) REFERENCES canteens(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE refresh_tokens ADD CONSTRAINT refresh_tokens_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE users ADD CONSTRAINT users_campus_id_fkey
  FOREIGN KEY (campus_id) REFERENCES campuses(id) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER INDEX admin_logs_actor_created_idx RENAME TO admin_logs_actor_id_created_at_idx;
ALTER INDEX canteen_staff_canteen_idx RENAME TO canteen_staff_canteen_id_idx;
ALTER INDEX canteens_campus_active_idx RENAME TO canteens_campus_id_is_active_idx;
ALTER INDEX categories_canteen_active_idx RENAME TO categories_canteen_id_is_active_idx;
ALTER INDEX device_tokens_user_idx RENAME TO device_tokens_user_id_idx;
ALTER INDEX menu_items_canteen_available_idx RENAME TO menu_items_canteen_id_is_available_archived_at_idx;
ALTER INDEX menu_items_category_available_idx RENAME TO menu_items_category_id_is_available_idx;
ALTER INDEX notifications_user_created_idx RENAME TO notifications_user_id_created_at_idx;
ALTER INDEX order_status_history_order_created_idx RENAME TO order_status_history_order_id_created_at_idx;
ALTER INDEX orders_pickup_status_idx RENAME TO orders_pickup_slot_id_status_idx;
ALTER INDEX password_reset_user_expiry_idx RENAME TO password_reset_tokens_user_id_expires_at_idx;
ALTER INDEX payments_order_created_idx RENAME TO payments_order_id_created_at_idx;
ALTER INDEX pickup_slots_canteen_open_start_idx RENAME TO pickup_slots_canteen_id_is_open_starts_at_idx;
ALTER INDEX refresh_tokens_user_expiry_idx RENAME TO refresh_tokens_user_id_revoked_at_expires_at_idx;
ALTER INDEX users_role_active_idx RENAME TO users_role_is_active_idx;
