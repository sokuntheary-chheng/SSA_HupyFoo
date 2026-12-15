\echo '===== Q1 BEFORE (no index) ====='
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders WHERE customer_id = 4242 ORDER BY created_at DESC LIMIT 20;
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders WHERE customer_id = 4242 ORDER BY created_at DESC LIMIT 20;
\echo '===== Q1 index (customer_id) ====='
CREATE INDEX idx_c ON orders (customer_id);
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders WHERE customer_id = 4242 ORDER BY created_at DESC LIMIT 20;
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders WHERE customer_id = 4242 ORDER BY created_at DESC LIMIT 20;
\echo '===== Q1 index (customer_id, created_at DESC) ====='
CREATE INDEX idx_c_created ON orders (customer_id, created_at DESC);
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders WHERE customer_id = 4242 ORDER BY created_at DESC LIMIT 20;
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders WHERE customer_id = 4242 ORDER BY created_at DESC LIMIT 20;
SELECT indexname, pg_size_pretty(pg_relation_size(indexname::regclass)) FROM pg_indexes WHERE tablename='orders';
DROP INDEX idx_c;

\echo '===== Q2 BEFORE ====='
EXPLAIN (ANALYZE, BUFFERS) SELECT id, status, created_at FROM orders WHERE restaurant_id = 77 AND status IN ('PLACED','COOKING') ORDER BY created_at;
EXPLAIN (ANALYZE, BUFFERS) SELECT id, status, created_at FROM orders WHERE restaurant_id = 77 AND status IN ('PLACED','COOKING') ORDER BY created_at;
\echo '===== Q2 index (restaurant_id, status, created_at) ====='
CREATE INDEX idx_r_s_created ON orders (restaurant_id, status, created_at);
EXPLAIN (ANALYZE, BUFFERS) SELECT id, status, created_at FROM orders WHERE restaurant_id = 77 AND status IN ('PLACED','COOKING') ORDER BY created_at;
EXPLAIN (ANALYZE, BUFFERS) SELECT id, status, created_at FROM orders WHERE restaurant_id = 77 AND status IN ('PLACED','COOKING') ORDER BY created_at;
\echo '===== Q2 alt: index (restaurant_id, created_at) ====='
DROP INDEX idx_r_s_created;
CREATE INDEX idx_r_created ON orders (restaurant_id, created_at);
EXPLAIN (ANALYZE, BUFFERS) SELECT id, status, created_at FROM orders WHERE restaurant_id = 77 AND status IN ('PLACED','COOKING') ORDER BY created_at;
EXPLAIN (ANALYZE, BUFFERS) SELECT id, status, created_at FROM orders WHERE restaurant_id = 77 AND status IN ('PLACED','COOKING') ORDER BY created_at;
DROP INDEX idx_r_created;
\echo '===== Q2 alt2: index (restaurant_id, status) INCLUDE (created_at) ====='
CREATE INDEX idx_r_s_inc ON orders (restaurant_id, status) INCLUDE (created_at);
VACUUM ANALYZE orders;
EXPLAIN (ANALYZE, BUFFERS) SELECT id, status, created_at FROM orders WHERE restaurant_id = 77 AND status IN ('PLACED','COOKING') ORDER BY created_at;
EXPLAIN (ANALYZE, BUFFERS) SELECT id, status, created_at FROM orders WHERE restaurant_id = 77 AND status IN ('PLACED','COOKING') ORDER BY created_at;
DROP INDEX idx_r_s_inc;
CREATE INDEX idx_r_s_created ON orders (restaurant_id, status, created_at);
ANALYZE orders;

\echo '===== Q3 OFFSET ====='
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders ORDER BY id DESC OFFSET 100000 LIMIT 20;
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders ORDER BY id DESC OFFSET 100000 LIMIT 20;
\echo '===== Q3 KEYSET ====='
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders WHERE id < 1899980 ORDER BY id DESC LIMIT 20;
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders WHERE id < 1899980 ORDER BY id DESC LIMIT 20;
\echo '===== Q3 OFFSET on created_at without index (shows full sort) ====='
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders ORDER BY created_at DESC OFFSET 100000 LIMIT 20;
