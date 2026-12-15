\echo '===== Q1 supplement: heavy key (restaurant 77 has ~1300 orders), ORDER BY created_at DESC LIMIT 20 ====='
DROP INDEX idx_r_s_created;
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders WHERE restaurant_id = 77 ORDER BY created_at DESC LIMIT 20;
CREATE INDEX t_r ON orders (restaurant_id);
ANALYZE orders;
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders WHERE restaurant_id = 77 ORDER BY created_at DESC LIMIT 20;
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders WHERE restaurant_id = 77 ORDER BY created_at DESC LIMIT 20;
CREATE INDEX t_r_c ON orders (restaurant_id, created_at DESC);
ANALYZE orders;
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders WHERE restaurant_id = 77 ORDER BY created_at DESC LIMIT 20;
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders WHERE restaurant_id = 77 ORDER BY created_at DESC LIMIT 20;
DROP INDEX t_r; DROP INDEX t_r_c; DROP INDEX idx_c_created; DROP INDEX idx_r_s_inc;
\echo '===== remaining indexes ====='
SELECT indexname FROM pg_indexes WHERE tablename='orders';
\echo '===== Q4 insert 100k, no extra indexes (3 runs) ====='
\timing on
INSERT INTO orders (customer_id, restaurant_id, status, total_cents, created_at) SELECT (random()*200000)::int,(random()*1500)::int,(ARRAY['PLACED','COOKING','DELIVERING','DELIVERED','CANCELLED'])[1 + floor(random()*5)::int],(500 + random()*5000)::int, now() - random() * interval '365 days' FROM generate_series(1, 100000);
INSERT INTO orders (customer_id, restaurant_id, status, total_cents, created_at) SELECT (random()*200000)::int,(random()*1500)::int,(ARRAY['PLACED','COOKING','DELIVERING','DELIVERED','CANCELLED'])[1 + floor(random()*5)::int],(500 + random()*5000)::int, now() - random() * interval '365 days' FROM generate_series(1, 100000);
INSERT INTO orders (customer_id, restaurant_id, status, total_cents, created_at) SELECT (random()*200000)::int,(random()*1500)::int,(ARRAY['PLACED','COOKING','DELIVERING','DELIVERED','CANCELLED'])[1 + floor(random()*5)::int],(500 + random()*5000)::int, now() - random() * interval '365 days' FROM generate_series(1, 100000);
\echo '===== add 3 indexes ====='
CREATE INDEX i1 ON orders (customer_id, created_at DESC);
CREATE INDEX i2 ON orders (restaurant_id, status, created_at);
CREATE INDEX i3 ON orders (created_at);
\echo '===== Q4 insert 100k, 3 indexes (3 runs) ====='
INSERT INTO orders (customer_id, restaurant_id, status, total_cents, created_at) SELECT (random()*200000)::int,(random()*1500)::int,(ARRAY['PLACED','COOKING','DELIVERING','DELIVERED','CANCELLED'])[1 + floor(random()*5)::int],(500 + random()*5000)::int, now() - random() * interval '365 days' FROM generate_series(1, 100000);
INSERT INTO orders (customer_id, restaurant_id, status, total_cents, created_at) SELECT (random()*200000)::int,(random()*1500)::int,(ARRAY['PLACED','COOKING','DELIVERING','DELIVERED','CANCELLED'])[1 + floor(random()*5)::int],(500 + random()*5000)::int, now() - random() * interval '365 days' FROM generate_series(1, 100000);
INSERT INTO orders (customer_id, restaurant_id, status, total_cents, created_at) SELECT (random()*200000)::int,(random()*1500)::int,(ARRAY['PLACED','COOKING','DELIVERING','DELIVERED','CANCELLED'])[1 + floor(random()*5)::int],(500 + random()*5000)::int, now() - random() * interval '365 days' FROM generate_series(1, 100000);
