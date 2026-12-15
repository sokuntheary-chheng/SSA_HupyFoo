# Week 11 Practice: Replication, sharding and consistency design

Student: Chheng Sokuntheary | p20240044 | Team HupyFoo

Files: `week11/docker-compose.yml` (Part A), `week4/foodhub-api/scripts/hashing.ts` (Part B), raw outputs in `week11/partA_output.txt` and `week11/hashing_output.txt`.
Parts A and B come from real runs on my laptop (Docker Desktop, Redis 7, Node 24 with `tsx`). Parts C and D are paper design.

## Part A: Primary/replica with Redis

I ran `docker compose up -d`, waited about 10 seconds, then ran the steps in the handout.

| Question | Answer |
|---|---|
| Value read from the replica after writing to the primary | `SET menu:1 "amok"` on the primary returned `OK`. `GET menu:1` on the replica returned **`amok`**. Replication is working. |
| Error when writing to the replica, and why | `SET menu:2 "lok lak"` on the replica returned **`READONLY You can't write against a read only replica.`** A replica has `slave_read_only:1` (the default `replica-read-only yes`). Only the primary accepts writes. This way there is one source of truth, and the replica can only copy the primary's changes. Two nodes accepting writes would create conflicts. |
| Role and replication offset from `INFO replication` | On the replica: `role:slave` (Redis 7 still prints the old word for a replica), `master_host:primary`, `master_link_status:up`, `slave_repl_offset:72`, `master_repl_offset:72`. On the primary: `role:master`, `connected_slaves:1`, `slave0:...state=online,offset=72,lag=0`. Both offsets are 72, so the replica has every byte the primary sent (lag 0). |
| Primary stopped: could you read? write? | **Read: yes.** `GET menu:1` on the replica still returned `amok`. **Write: no.** It still returned `READONLY`. `INFO replication` showed `master_link_status:down`. The replica keeps serving old data but nothing accepts writes, so the system is read-only until someone acts. |
| Risk of manual failover if the old primary returns | After `REPLICAOF NO ONE` the replica became a master and accepted `SET menu:1 "num pang"`. Then I started the old primary again. It came back as **`role:master`** with `connected_slaves:0`, and it still held the old value (`menu:1 = amok`). Nobody told it that it was no longer the primary. Now there are **two primaries** (**split-brain**). I wrote `written-on-old-primary` to the old primary. It stayed there, and the new primary still said `num pang`. The two copies now disagree, and they will not fix themselves. Clients that still point at the old address write to the wrong node. When we later make one node a replica of the other, the data on the loser is **thrown away**, so those writes are lost. Writes that the old primary had not yet sent to the replica before it stopped are also lost, because replication is asynchronous. Safe failover needs an automatic coordinator (Redis Sentinel or Cluster) that elects one leader, tells the old primary to become a replica (fencing), and updates the clients. |

## Part B: Consistent hashing

Command: `npx tsx scripts/hashing.ts` (100,000 keys `customer:0` ... `customer:99999`, MD5 hash).

| Output | Number |
|---|---|
| Keys moved, modulo 4 → 5 | **80,178** of 100,000 (80.2%) |
| Keys moved, ring 4 → 5 | **17,011** of 100,000 (17.0%) |
| Keys per shard, 100 virtual nodes | s1 = 25,086, s2 = 23,793, s3 = 26,544, s4 = 24,577 (ideal 25,000 each; range 23,793 to 26,544, within about 6%) |
| Keys per shard, 1 virtual node | s1 = 29,433, s2 = 26,985, s3 = 26,305, s4 = 17,277 (range 17,277 to 29,433; s4 has 31% less than the ideal and s1 has 18% more) |

**Why does modulo hashing move about 80% of keys, but the ring only about 20%? What do virtual nodes fix?**

With modulo, the shard is `hash % n`. When n changes from 4 to 5, `hash % 4` and `hash % 5` are equal only when the hash falls in the same position in both cycles, which is about 1 key in 5. So about 4 in 5 keys (80%) get a new shard, and the measured 80,178 matches. In a real system this means most of the data must be copied between servers, and caches miss all at once. On the ring, keys and shards sit on the same circle, and a key belongs to the next shard clockwise. A new shard s5 only takes the small ranges just before its own points. Keys that are not in those ranges keep their owner. The ideal is 1/5 = 20% and I measured 17,011 (17%). Keys only move **to the new shard**, never between old shards.

With 1 point per shard, the four points land randomly on the ring, so the arcs have different lengths. Here s4 got only 17,277 keys and s1 got 29,433: one shard is hot and another is under-used. With 100 virtual nodes per shard, each shard owns 100 small arcs spread around the ring, and the random differences average out. The result is almost even (23.8k to 26.5k). Virtual nodes fix **uneven load**. They also make a new or removed shard take a little data from every other shard instead of a lot from a single neighbour. They can also be weighted, giving a bigger server more virtual nodes.

## Part C: Design for 10× FoodHub

Base numbers from the course outline: 20,000 orders/day now, so about 200,000 orders/day at 10× (average about 2.3 orders/s, peak at dinner maybe 20 to 30 orders/s). 800 riders now, so about 8,000 riders at 10×, sending a GPS point every 5 s (about 1,600 writes/s).

| Data | Read/write pattern | Replication | Shard key (or none) | Consistency needed | Reason |
|---|---|---|---|---|---|
| Orders | Write on every order, many reads of status by customer, restaurant and rider. About 70% reads and 30% writes. Mostly recent rows. History grows forever. | Yes. 1 primary + 2 replicas per shard, replicas for reads. | `customer_id` (hash, with consistent hashing and vnodes). Orders for the restaurant and rider views are served from a separate read model/index by `restaurant_id`. | Strong for the write and for the owner's own reads (read-your-writes). Eventual for dashboards and reports. | One customer's orders are on one shard, so "My orders" is a single-shard query. The order is a core record that must not be lost or duplicated. 200k/day is easy for one primary, so sharding is for growth and history size, not for today. |
| Menus | Very read-heavy (about 99% reads), written rarely by the restaurant owner. Same data read by thousands of customers. | Yes. Many read replicas + Redis/CDN cache in front. | `restaurant_id`, or none until the data is too big (1,500 to 15,000 restaurants is small). | Eventual (a few seconds to a minute stale is fine). | Reads are the load, so more replicas and caches scale this directly. A price that is 10 s old does not hurt. Price is checked again when the order is placed. |
| Rider GPS | Extreme write rate (about 1,600 points/s) and reads only of the latest point. Old points are only useful for history. | Light. Latest position in Redis with 1 replica. History in a time-series store with async replication. | `rider_id` (hash). | Eventual, "latest value wins". Losing a few points is fine. | Data is overwritten within seconds, so strong consistency adds cost and no value. Sharding by rider spreads the writes evenly. Only the latest point for the customer map matters. |
| Payments | Few writes but each one is critical, reads for receipt and refunds. About 1 payment per order. | Yes. Synchronous replica (or quorum) so no committed payment is lost, plus cross-zone standby. | `order_id` or `customer_id` (hash). Keeping payments with the order's customer lets a local transaction cover both, if possible. If not, use an idempotency key per payment. | Strong (linearizable) and ACID transactions. | Money. No duplicate charge, no lost payment, no stale balance. We accept higher latency and lower availability during a failure. Volume is small, so a single strongly consistent shard group is enough for a long time. |
| Restaurant photos | Write once, read many times, large files. | Object storage replicates automatically (3 copies, multi-zone). CDN in front. | Not applicable (object storage). Key = `restaurants/{restaurant_id}/{photo_id}`; the store spreads objects itself. | Eventual is fine. New photo may take a short time to appear. | Do not put large binary files in the database. Object storage + CDN is cheap, scalable and fast. The DB stores only the URL. |

**1. A customer places an order and immediately opens "My orders", but the read goes to a lagging replica. How do you guarantee read-your-writes?**

Options, from simplest:
- **Read from the primary for a short time after a write.** After the customer's POST, mark the session for about 5 to 10 s (a cookie or a timestamp in Redis). During this time, "My orders" is read from the primary. After that, it goes to the replicas.
- **Write position token.** Return the primary's replication position (LSN/offset) or the order version with the POST response. The client sends it with the next read. A replica serves the request only if it has reached this position. If not, it waits briefly or the request is redirected to the primary.
- **Return the new order from the POST** and let the app add it to the list on the screen. This hides the problem for the customer.
- Sending the customer to the same replica every time (sticky) does not solve it by itself, because that replica can still lag.

I prefer the first or second option. Other customers can still read from replicas.

**2. Using PACELC: for menus and for payments, which do you prefer when there is no partition, latency or consistency?**

PACELC says: if there is a Partition choose A or C, **E**lse (normal operation) choose **L**atency or **C**onsistency.
- **Menus: Latency (PA/EL).** Customers browse all the time, and a menu that is a few seconds old is harmless. We serve from caches and replicas for speed.
- **Payments: Consistency (PC/EC).** We accept extra latency (waiting for a synchronous replica or quorum) so that no payment is lost or double charged. During a partition we also prefer to reject a payment instead of risking a wrong one.

**3. With N = 3 replicas, give R and W values that guarantee a read sees the latest write, and values that favour fast writes.**

Rule: `R + W > N` makes the read set and write set overlap in at least one node.
- **Latest read guaranteed:** **W = 2, R = 2** (2 + 2 = 4 > 3). Balanced, and it tolerates 1 node down for both reads and writes. (Also valid: W = 3, R = 1 for fast reads, but a write fails if any node is down.)
- **Fast writes:** **W = 1, R = 1** (or W = 1, R = 3). The write returns after one node accepts it. With W = 1 and R = 1, 1 + 1 = 2 is not more than 3, so a read can return old data (eventual consistency). With W = 1, R = 3 the read is still correct (1 + 3 = 4 > 3), but reads are slow and fail if one node is down.

## Part D: ADR-005

| ADR-005 | Your text |
|---|---|
| Title | ADR-005: Data distribution for FoodHub at 10× scale |
| Context | FoodHub today has 200,000 users and 20,000 orders/day on one PostgreSQL database. We expect 10× growth: about 200,000 orders/day, 8,000 riders sending a GPS point every 5 s (about 1,600 writes/s), and 15,000 restaurants. One database server is a single point of failure, and it will also run out of write capacity, storage and connections. The datasets are very different: orders and payments need correctness, menus are read-heavy and can be a little stale, GPS is high-volume and short-lived, and photos are large files. In Week 11 I saw that an asynchronous Redis replica serves old data, rejects writes, and that a manual failover gives two primaries (split-brain). I also measured that `hash % n` moves 80% of keys when we add a shard (80,178 of 100,000), and a hash ring with 100 virtual nodes moves 17% (17,011) and keeps shards within about 6% of equal. |
| Decision | (1) **Replicate everything that matters.** PostgreSQL with 1 primary and 2 replicas. Reads that can be a little stale (menus, order lists for dashboards) go to replicas. Failover is automatic (managed service or Patroni with a leader election and fencing), not manual. (2) **Do not shard yet; design for it.** Orders and payments will be sharded by `customer_id` using a consistent hash ring with 100+ virtual nodes when one primary is no longer enough (for example, sustained write CPU above 60% or data above about 1 TB). The shard key is chosen now so the schema and code do not change later. Payments are kept strongly consistent and are never read from a lagging replica. (3) **Read-your-writes:** after a write, the customer's reads go to the primary for 10 s (or use a replication-position token). (4) **Menus:** read replicas plus Redis/CDN cache with a short TTL, eventual consistency. (5) **Rider GPS:** latest position in Redis (sharded by `rider_id`), history in a time-series store, eventual consistency. (6) **Photos:** object storage with a CDN, only the URL in the database. (7) Choose consistency per dataset: strong for orders and payments (PC/EC), eventual for menus, GPS and photos (PA/EL). For quorum stores, use N = 3, W = 2, R = 2. |
| Consequences | **Good:** no single point of failure for reads; reads scale with replicas; adding a shard moves only about 1/(n+1) of the keys; hot and cold data are handled by the right tool; payments stay correct. **Bad:** more systems to run and monitor (replicas, Redis, object store, later shards). Replica lag means some pages show old data, and the code needs the read-your-writes rule. Cross-shard queries (all orders of one restaurant, reports) are harder and need a separate read model or search index. Cross-shard transactions are avoided, which means order and payment of one customer should stay on the same shard, and rebalancing needs a data migration process. Automatic failover needs testing (game days) because wrong settings can still cause split-brain. **Revisit** this ADR when one primary reaches the limits above, or when the order volume passes 10×. |
