CREATE TABLE orders (
  id            bigserial PRIMARY KEY,
  customer_id   int  NOT NULL,
  restaurant_id int  NOT NULL,
  status        text NOT NULL,
  total_cents   int  NOT NULL,
  created_at    timestamptz NOT NULL
);
\timing on
INSERT INTO orders (customer_id, restaurant_id, status, total_cents, created_at)
SELECT (random()*200000)::int,
       (random()*1500)::int,
       (ARRAY['PLACED','COOKING','DELIVERING','DELIVERED','CANCELLED'])[1 + floor(random()*5)::int],
       (500 + random()*5000)::int,
       now() - random() * interval '365 days'
FROM generate_series(1, 2000000);
ANALYZE orders;
SELECT count(*) FROM orders;
SELECT pg_size_pretty(pg_total_relation_size('orders'));
