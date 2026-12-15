# Week 10 Practice: Schema, indexes and query plans

Student: Chheng Sokuntheary | p20240044 | Team HupyFoo

Files: `week10/er-diagram.mmd` (ER diagram source), SQL and raw outputs in `week10/` (`partA.sql`, `partC.sql`, `partC2.sql`, `partC_output.txt`, `partC2_output.txt`, `partD_output.txt`, `partD_retry_output.txt`, `stretch_output.txt`). Stretch code: `week4/foodhub-api/src/ordering/postgres-order.repository.ts` and `ordering.module.ts`.
All results come from real runs on my laptop: PostgreSQL 17 in Docker Desktop (Windows 11). Times are `EXPLAIN ANALYZE` "Execution Time" from the second (warm cache) run unless I say otherwise.

## Part A: PostgreSQL and data

I started `postgres:17`, created `orders` and loaded **2,000,000 rows** with the handout's `INSERT ... generate_series`, then ran `ANALYZE`. The load took 5.1 s and the table with its primary-key index is 173 MB. Customers are 0 to 200,000 (so about 10 orders each), restaurants 0 to 1,500 (about 1,300 orders each), 5 statuses (about 20% each).

## Part B: Data model

ER diagram (Mermaid source in `er-diagram.mmd`; PK = primary key, FK = foreign key, "filter" = column I expect in a `WHERE`):

```mermaid
erDiagram
    customers ||--o{ orders : places
    restaurants ||--o{ menu_items : offers
    restaurants ||--o{ orders : receives
    orders ||--|{ order_items : contains
    menu_items ||--o{ order_items : "ordered as"
    orders ||--o| deliveries : "delivered by"
    riders ||--o{ deliveries : performs

    customers {
        bigint id PK
        text name
        text phone "UNIQUE, filter: login lookup"
        timestamptz created_at
    }
    restaurants {
        int id PK
        text name "filter: search"
        text area "filter: browse by area"
        boolean is_open "filter"
    }
    menu_items {
        bigint id PK
        int restaurant_id FK "filter: list a menu"
        text name
        int price_cents
        boolean is_available "filter"
    }
    orders {
        bigint id PK
        int customer_id FK "filter: order history"
        int restaurant_id FK "filter: dashboard"
        text status "filter: active orders"
        int total_cents
        timestamptz created_at "filter and sort"
    }
    order_items {
        bigint id PK
        bigint order_id FK "filter: load an order"
        bigint menu_item_id FK
        text item_name "DENORMALISED copy of menu_items.name"
        int unit_price_cents "DENORMALISED copy of menu_items.price_cents"
        int quantity
    }
    riders {
        int id PK
        text name
        text phone
        text status "filter: free riders"
    }
    deliveries {
        bigint id PK
        bigint order_id FK "UNIQUE, one delivery per order"
        int rider_id FK "filter: rider's current job"
        text status
        timestamptz assigned_at
        timestamptz delivered_at
    }
```

Relations: a customer has many orders; a restaurant has many menu items and receives many orders; an order has one or more order items; each order item points to a menu item; an order has zero or one delivery (`order_id` is UNIQUE in `deliveries`); a rider has many deliveries. Foreign-key columns are also the columns I join and filter on, so each one needs an index (PostgreSQL does not create indexes for foreign keys by itself).

| Item | Your answer |
|---|---|
| Where you denormalise | `order_items.item_name` and `order_items.unit_price_cents`: a **copy** of the menu item's name and price made at the moment the order is placed. (`menu_item_id` is still kept as a foreign key.) |
| Why (which query it helps, or why the copy must not change) | The copy **must not change**. A restaurant can change a price or rename a dish tomorrow, but the customer was charged the old price, and the receipt, the refund and `orders.total_cents` must still match what was agreed. If I joined to `menu_items` for the price, old orders would silently change their total. It also helps the "order history" and "receipt" queries because they read `order_items` alone, with no join to `menu_items` (and a deleted menu item does not break old orders). The cost is a few more bytes per row and a copy that is never updated, which is correct for this case. |

## Part C: Make queries fast

Table of results (before = only the primary key index exists):

| Query | Plan before | Time before | Index added and plan after | Time after |
|---|---|---|---|---|
| 1. Customer history (`customer_id = 4242 ... ORDER BY created_at DESC LIMIT 20`) | **Parallel Seq Scan** on 2M rows (each of 3 workers removed about 666,663 rows), then Sort and Limit. Read about 16,700 buffers. | **37.4 ms** (41.1 ms on first run) | `CREATE INDEX ON orders (customer_id, created_at DESC)`: **Bitmap Index Scan** + Bitmap Heap Scan + small Sort (12 rows). About 15 buffers. | **0.045 ms** (about 800× faster) |
| 2. Restaurant active orders (`restaurant_id = 77 AND status IN ('PLACED','COOKING') ORDER BY created_at`) | **Parallel Seq Scan**, 472 rows returned, Sort. About 16,700 buffers. | **66.3 ms** (68.9 ms first run) | `CREATE INDEX ON orders (restaurant_id, status, created_at)`: **Bitmap Index Scan** on `restaurant_id` and `status` (472 rows), Bitmap Heap Scan, Sort. About 475 buffers. | **0.556 ms** (1.62 ms first run; about 120× faster) |
| 3. OFFSET vs keyset (`ORDER BY id DESC`, page 5,000) | `OFFSET 100000 LIMIT 20`: **Index Scan Backward** on the primary key, but it **walks 100,020 rows** and throws away 100,000. 1,383 buffers. | **17.1 ms** (18.2 ms first run) | Keyset: `WHERE id < 1899980 ORDER BY id DESC LIMIT 20`: Index Scan Backward with `Index Cond: (id < 1899980)`, reads **20 rows**. 5 buffers. No new index needed (primary key). | **0.018 ms** (0.042 ms first run; about 950× faster) |

More numbers for Query 2, all tried on the same data:

| Index tried | Execution time (warm) |
|---|---|
| none (Seq Scan) | 66.3 ms |
| `(restaurant_id, created_at)` | 3.1 ms (first run). It finds all 1,306 rows of the restaurant and then removes 834 with the wrong status. |
| `(restaurant_id, status) INCLUDE (created_at)` | 0.75 ms (1.0 ms first run) |
| **`(restaurant_id, status, created_at)`** (chosen) | **0.56 ms** |

There is still a Sort step in the chosen plan, because `status IN (two values)` reads two separate index ranges and PostgreSQL cannot merge them into one ordered stream for free. Sorting 472 rows costs almost nothing. I did not test a partial index (`WHERE status IN ('PLACED','COOKING')`), which should be even smaller because only active orders would be in it.

**Query 1: which index was better, `(customer_id)` or `(customer_id, created_at DESC)`, and why?**

On this data **they are almost the same**: 0.029 ms against 0.045 ms (both runs also used the same Bitmap Scan + Sort plan, which is a difference of noise). The reason is that each customer has only about 12 orders, so sorting 12 rows is free, and the planner does not need the index order. The composite index is also bigger (60 MB against 18 MB), so for this random data the simple index is enough.

The composite index is better when one key matches **many** rows. To show it I ran the same pattern on a restaurant with 1,306 orders (`WHERE restaurant_id = 77 ORDER BY created_at DESC LIMIT 20`, extra test in `partC2_output.txt`):

| Index | Plan | Time |
|---|---|---|
| none | Parallel Seq Scan + top-N sort | 48.8 ms |
| `(restaurant_id)` | Bitmap Scan, reads all 1,306 rows, then top-N sort | 1.16 ms |
| `(restaurant_id, created_at DESC)` | **Index Scan** that already returns rows in order, stops after **20 rows**, **no sort** | **0.064 ms** |

So `(customer_id, created_at DESC)` is the better design for a real "order history" screen. In production, a loyal customer may have hundreds of orders, and the composite index reads only 20 index entries no matter how big the history grows. The single-column index must read and sort all of them. The first column handles the `=` filter and the second column gives the order, so the `LIMIT 20` can stop early.

**Pagination note.** Both OFFSET and keyset use the same primary-key index, but OFFSET still has to walk past all skipped rows, so its cost grows with the page number (page 5,000 here, much worse on page 50,000). Keyset jumps straight to the last seen id, so the cost is the same on every page. The price is that keyset cannot jump to "page 37" and needs a stable sort key. As an extra test, `OFFSET 100000` on `created_at` without an index took **399 ms** with an external sort on disk (about 98 MB of temp files).

**Cost of an index (insert 100,000 rows, `INSERT ... SELECT generate_series`):**

Indexes added: `(customer_id, created_at DESC)`, `(restaurant_id, status, created_at)`, `(created_at)`. Each timing was run 3 times:

| Insert 100,000 rows | Time | Slowdown |
|---|---|---|
| Before adding indexes (primary key only) | 248 ms, 345 ms, 310 ms. **Average 301 ms** (median 310 ms) | 1× |
| After adding 3 indexes | 2,565 ms, 2,579 ms, 4,753 ms. **Average 3,299 ms** (median 2,579 ms) | **about 11× slower** on average (8× by median) |

The 4.7 s run is probably noise from the laptop (checkpoint or background work), so I give both average and median. Every insert now also has to update 3 more B-trees (and write them to the WAL log). Creating the 3 indexes on the 2.3M-row table also took 0.9 to 2 s each. So indexes are not free: they make reads fast and writes slower, and use disk (the composite `(customer_id, created_at)` index alone is 60 MB). Add only the indexes that serve real queries.

## Part D: Isolation levels

Setup: row `id = 1` was set to `total_cents = 1000`. Two `psql` sessions (S1, S2) were driven by a script, so every command and result is in the log files. Both sessions run `BEGIN` and `SELECT total_cents ... WHERE id = 1` (both read 1000). S1 then adds 100 and commits. S2 then writes the value it computed from its earlier read: 1000 + 50.

| Question | Answer |
|---|---|
| Read committed: final value, and which update was lost | **Final value 1050.** S2's `UPDATE ... SET total_cents = 1050` overwrote S1's committed result (1100). **S1's +100 was lost** (a *lost update*). The correct answer after both changes is 1150. READ COMMITTED allows this because S2's `UPDATE` just waits for no lock (S1 had already committed) and writes its own value. It does not check that the row changed since S2 read it. |
| Repeatable read: error in session 2, and what the app must do | S2 gets **`ERROR: could not serialize access due to concurrent update`** (SQLSTATE 40001) on its `UPDATE`, because the row was changed and committed by S1 after S2's snapshot started. The transaction is aborted, and the value stays at 1100 (S1's update is kept, nothing is lost). The app must **`ROLLBACK`, then retry the whole transaction** from the start: new `BEGIN`, read again (it now reads 1100), compute again (1100 + 50) and write. In my retry run the final value was **1150**, which is correct. The app needs a retry loop for error 40001 (with a limit and a small random delay). |
| `SELECT ... FOR UPDATE`: how did session 2 behave? | S1 ran `SELECT ... FOR UPDATE` and took a row lock. When S2 ran the same statement it **blocked and waited** (no result, no error). After S1 did `UPDATE +100` and `COMMIT`, the lock was released and S2's `SELECT` returned the **new value 1100**. S2 then wrote 1100 + 50 and the final value was **1150**, with no lost update and no error or retry. The price is waiting: concurrent writers on the same row are serialised, and long transactions would hold the lock for a long time (and two transactions locking rows in different orders can deadlock). |

Another simple fix for this particular case is to avoid read-modify-write in the app and let the database do it atomically: `UPDATE orders SET total_cents = total_cents + 50 WHERE id = 1`. This works at READ COMMITTED because the update re-reads the latest row.

Log notes: `partD_output.txt` has runs 1 (read committed) and 2 (repeatable read). Its runs 2b and 3 were not good tests (S2 reused 1000, and in run 3 the sessions started late), so the correct retry and `FOR UPDATE` runs are in `partD_retry_output.txt`.

## Stretch: PostgreSQL adapter for the Week 5 port

What I did in `week4/foodhub-api`:
- `npm install pg` and `npm install -D @types/pg`.
- Created table `app_orders (id uuid PRIMARY KEY, restaurant_id int, items jsonb, status text)`.
- Added `src/ordering/postgres-order.repository.ts` (the handout's code; I used the default import `import pg from 'pg'` because `pg` is a CommonJS module and the project uses ES modules).
- Changed **one line** in `ordering.module.ts`: `useClass: PostgresOrderRepository` (and its import).
- `npm run build` passed.

Test (see `stretch_output.txt`): started the API, `POST /v1/orders` returned the new order (`id 477782f2-...`) and `GET` returned it with HTTP 200. I then stopped the API (a request failed to connect), started a **new process**, and `GET /v1/orders/477782f2-...` still returned **HTTP 200** with the same order. `PATCH` to `COOKING` was also saved, and `SELECT * FROM app_orders` shows the row with status `COOKING`. With the in-memory adapter this order would have been gone after a restart.

I used port 5440 and `DATABASE_URL` for the stretch test: on my laptop the `pg` container did not publish port 5432 and the API got "password authentication failed" from something else on `localhost:5432`, so I started a second Postgres on 5440. On the default setup, with 5432 free, no `DATABASE_URL` is needed.

**Nothing in `OrdersService` changed. Why?** `OrdersService` depends only on the **port**, the `OrderRepository` interface with `save()` and `get()`, and asks Nest for it by the token `ORDER_REPOSITORY`. It never imports `InMemoryOrderRepository` or `pg`. The module is the only place that decides which **adapter** is behind the token, so changing `useClass` swaps the storage through dependency injection, and the business logic does not know. This is the ports-and-adapters (hexagonal) idea. It also fixes the Week 9 state problem, because all 3 replicas now read and write the same table, so any replica can answer `GET /v1/orders/{id}` and there is no more 404 from the wrong replica. (I did not re-run the 3-replica Docker test this week. The sessions in `SESSIONS` are still in memory and still need Redis or a token.)
