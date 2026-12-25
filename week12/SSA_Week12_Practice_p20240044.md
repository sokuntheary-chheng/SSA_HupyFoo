# Week 12 Practice: Add a cache and measure p95 latency

Student: Chheng Sokuntheary | p20240044 | Team HupyFoo

Files:
- Code: `week4/foodhub-api/src/catalog/menu.service.ts`, `menu.controller.ts`, `catalog.module.ts`
- Load script: `week12/load.js`
- Raw outputs: `k6_*.txt`, `partB_*.txt`, `partC_output.txt`, `stampede_*_miss.log`

Setup: the API ran on my laptop with Node 24 (one instance, port 4712 because port 3000 was busy), Redis 7 in Docker, and k6 in Docker (`grafana/k6`). The script has the same shape as week 9 (30 s ramp up, 1 min hold, 15 s ramp down). Each scenario was run once.

To run it again (from `week4/foodhub-api`, with RabbitMQ running):

```bash
docker run -d --name cache -p 6379:6379 redis:7
npm install && npm run build && npm run start:prod
# in week12/ (MENU_TTL=5 on the API and -e VUS=100 for the stampede test)
docker run --rm -i -e URL=http://host.docker.internal:3000/v1/restaurants/1/menu grafana/k6 run - < load.js
```

## Parts A and B: before and after the cache

`GET /v1/restaurants/1/menu`, 30 virtual users, TTL 60 s.

| Run | p50 (ms) | p95 (ms) | p99 (ms) | Requests/s | Errors |
|---|---|---|---|---|---|
| Baseline (no cache) | 215.32 | 226.43 | 242.04 | 109.8 | 0 of 11,531 |
| Cache-aside (Redis) | 6.18 | 18.22 | 29.07 | 2,978.4 | 0 of 312,735 |

p95 is about 12 times lower and throughput about 27 times higher. With curl, the first call (miss) took 0.217 s and the second (hit) 0.003 s.

| Question | Answer |
|---|---|
| Why does p99 matter more than the average for FoodHub customers? | The average hides the slow requests. p99 is the time that 1 request in 100 exceeds, and one customer makes many requests: with about 30 API calls per order (week 2 estimate), the chance of hitting at least one of the slowest 1% is about 1 − 0.99³⁰ = 26%, if requests are independent. So about 1 order in 4 feels the p99. Slow requests also cluster at lunch and dinner peaks, when most customers are ordering. In my cached run the average was 7.69 ms but the slowest request was 221.53 ms (a miss). |
| keyspace_hits, keyspace_misses, and hit ratio | hits = 312,704, misses = 31. Hit ratio = 312,704 / (312,704 + 31) = **99.99%**. |

## Part C: Invalidation

| Question | Answer |
|---|---|
| Without the fix, how long can customers see the old price? | Up to the TTL, **60 s**. In my test the PUT returned `{"ok":true}`, the next GET still showed 300, and 999 appeared about 61 s later. |
| Why delete the key instead of updating the cached value? | Deleting is simple and safe: the next GET rebuilds the value from the source of truth. If two updates run at the same time and each writes the cache, the writes can arrive in the wrong order and leave the older price cached until the TTL. Deleting twice is harmless. The cache format also stays in one place (the GET), and we do not build values that nobody may read. |

After adding `redis.del`, the GET right after the PUT showed 999.

One limit remains: a rebuild that read the old data just before the update can write it back just after the delete. The TTL bounds this to 60 s. Checkout must therefore read the price from the database, not from the cache.

## Part D: Stampede

TTL 5 s, 100 virtual users.

| | Before the fix | After the fix (lock) |
|---|---|---|
| "cache miss" log lines per expiry | up to 100 (average 77 over 20 expiries) | 1 (all 21 expiries) |
| p99 (ms) | 210.87 | 93.97 |
| Database calls (misses) in the whole run | 1,544 | 21 |
| p95 (ms) | 93.81 | 55.39 |
| Requests/s | 2,226.2 | 2,990.7 |
| Errors | 0 | 0 |

**Which fix did you use, and why does it work?**

A lock: `SET lock:menu:1 1 EX 5 NX`. Redis runs this as one atomic step, so only the first request that misses gets `OK`. It loads the menu, writes the cache and deletes the lock. The others wait 50 ms and read the cache again, so the database gets one query per expiry instead of one per waiting user. After taking the lock, the request checks the cache once more, in case another request filled it in between. `EX 5` frees the lock if the process dies during a rebuild.

The lock protects the database, but the waiting requests still wait about as long as the rebuild takes. My fake database also does not slow down under load; a real one would, so the stampede would hurt more than these numbers show.

Jitter (`60 + random(0..30)`) would help when many different keys expire together. It does not help much here, because the problem is many requests for the same key.

## Part E: Caching design

Only the menu cache in Redis is implemented. The other rows are the proposed design.

| Layer | What to cache | TTL | How it is invalidated | Never cache? |
|---|---|---|---|---|
| CDN | Restaurant and dish photos, web app JS/CSS | 1 year (file name contains a version or hash) | A new photo or build gets a new URL. Purge by URL to remove a photo urgently. | Any personalised or authenticated response |
| API gateway | Public `GET /v1/restaurants` (list and search), keyed by the full query string | 30 s | Expires by TTL; purge when a restaurant is added or closed | `/v1/me`, `/v1/login`, orders, payments, any response with `Set-Cookie` or one that depends on `Authorization` |
| Application (Redis) | Menu per restaurant (`menu:{rid}`) | 60 s, plus a lock on rebuild | `DEL menu:{rid}` after a price or item update; TTL as a safety net | **Payment status**, order status used to make decisions, card data and payment tokens |
| Application (Redis) | Restaurant details and opening hours | 5 min | Delete the key when the restaurant edits them | "Is the restaurant open right now" at checkout: check the database |
| Database | PostgreSQL buffer cache (hot pages and indexes); materialized view of popular dishes | Buffer cache: managed by PostgreSQL. View: refreshed every 5 min | Buffer cache is kept consistent by PostgreSQL. View by `REFRESH MATERIALIZED VIEW CONCURRENTLY` | The view must not be used for money: order totals and payment state come from the base tables |

**Never cache:** payment status, wallet or refund amounts, the final price and item availability at checkout, one-time passwords, and one user's data in a shared cache (CDN or gateway).

## Check

- [x] Before/after table with p50/p95/p99 and requests/s
- [x] Hit ratio computed (99.99%)
- [x] Invalidation on update works
- [x] Stampede observed and one fix measured
- [x] Caching design table in the portfolio
