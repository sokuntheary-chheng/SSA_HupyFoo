# Week 9 Practice: Scaling FoodHub with replicas and a load balancer

Student: Chheng Sokuntheary | p20240044 | Team HupyFoo

Code and config: `week4/foodhub-api/Dockerfile`, `week4/foodhub-api/.dockerignore`, `week4/docker-compose.yml`, `week4/nginx.conf`, `week4/foodhub-api/src/health.controller.ts`, and `week9/load.js`.
All results below come from real runs on my laptop with Docker Desktop (Windows 11): 3 copies of the NestJS API behind nginx 1.27, plus RabbitMQ 4.

## Part A: Containerise the API

- Added `GET /whoami` (`HealthController`, registered in `AppModule`). It returns `{ "instance": hostname() }`. Inside a container the hostname is the container ID, so it tells me which copy answered.
- Wrote a two-stage `Dockerfile`: the build stage runs `npm ci` with all packages and `npm run build`. The run stage runs `npm ci --omit=dev` and copies only `dist`, so the final image has no dev dependencies or source code.
- `.dockerignore` contains `node_modules` and `dist` so the host's folders are not copied into the build context.
- `docker compose up --build` builds the image and starts everything. In the logs the Nest app printed "successfully started" on all 3 replicas, and `GET /whoami` is mapped.

## Part B: Three replicas behind nginx

Setup: `docker-compose.yml` starts `rabbit`, `api` (`deploy.replicas: 3`) and `lb` (nginx, port 8080 on the host). nginx sends traffic to the name `api:3000`, and Docker's DNS returns the IPs of all 3 replicas. The API waits until RabbitMQ is healthy.

| Question | Answer |
|---|---|
| Instance names returned by 6 calls to `/whoami` | `12cb35d881a7`, `1247e9df1fe3`, `ee83054e3222`, `12cb35d881a7`, `1247e9df1fe3`, `ee83054e3222`. Three different instances in turn, repeating. This is **round robin**, the default in nginx. |
| After killing one instance: what did you see? | I ran `docker compose ps`, then `docker kill week4-api-2` (instance `12cb35d881a7`). I then sent 9 requests. All 9 returned **HTTP 200** with no errors, and only the two remaining instances (`1247e9df1fe3` and `ee83054e3222`) answered, alternating. nginx noticed the dead server and sent traffic to the healthy ones. Requests that would have gone to the dead instance were retried on another. Capacity fell from 3 instances to 2, but users saw no failure. After `docker compose up -d` the killed container came back and all 3 answered again. |
| When is least connections better than round robin? | Least connections (`least_conn;`) sends each new request to the server with the fewest active connections, so it adapts to load as it changes (a **dynamic** algorithm). Round robin ignores current load. Least connections is better when requests take **uneven amounts of time**, for example a mix of fast reads and slow reports, file uploads, long-lived connections such as WebSockets or GPS streams, or servers with different speeds. Without it, a server can get stuck with several slow requests and become overloaded while the others sit idle. When all requests are short and equal, round robin is just as good and simpler. In my test (`least_conn;` then `docker compose restart lb`) the 9 sequential requests still alternated across the 3 instances, because each request finished before the next began and all 3 servers always had 0 active connections. The difference only shows under concurrent load. |

Evidence (terminal screenshots):

![Round robin across 3 instances, then docker kill and 9 requests all HTTP 200](images/partB-kill-instance.png)

*Figure 1. First 6 `/whoami` calls show 3 instances in turn. After `docker kill week4-api-2`, 9 calls all return 200 from the 2 surviving instances.*

![docker compose up -d, restart lb with least_conn, and whoami again](images/partB-least-conn-and-first-order-attempt.png)

*Figure 2. The killed container is restarted, `least_conn;` is enabled and `lb` restarted, and `/whoami` still alternates across 3 instances (sequential requests). The lower part shows my first attempt at the order POST, which failed with 400 because I pasted a placeholder body; I corrected it in Figure 3.*

## Part C: The state problem

| Question | Answer |
|---|---|
| Why do some `GET /v1/orders/{id}` calls return 404? | I created an order with `POST /v1/orders` (id `ce513dae-...`) and then did 6 GETs through nginx. Only 2 of 6 returned 200 and 4 returned `404 order not found`. The API stores orders in **memory inside each container** (`InMemoryOrderRepository`). The POST was handled by one replica, so only that replica knows the order. Round robin sends the next GET to the other replicas, which have never seen it, so they say 404. In a pattern of 3, 1 request in 3 hits the right copy. The replicas are **stateful**, so they are not interchangeable. |
| Why does `/v1/me` sometimes say you are not logged in? | Same cause. `POST /v1/login?username=dara` creates a session in the `SESSIONS` Map **in one replica's memory** and sets the `sid` cookie. When I called `GET /v1/me` 6 times with `curl -b cookies.txt`, only 2 returned `{"username":"dara"}` and 4 returned `401 not logged in`. The cookie is valid, but the other 2 replicas have no session with that id. |
| Fix 1: sticky sessions (`ip_hash`). Advantage and disadvantage | I added `ip_hash;` to the `upstream` block and restarted nginx. nginx now picks the server from a hash of the client IP, so a client always reaches the same replica. Test result: all 6 order GETs returned 200, all 6 `/v1/me` calls returned `{"username":"dara"}`, and `/whoami` returned the same instance 6 times. **Advantage:** no code change, a one-line config fix, and the app works immediately. **Disadvantage:** the state still lives in one container. If that replica dies or is redeployed, the user's orders-in-memory and session are lost. Traffic is also spread unevenly: many users behind one office or mobile-carrier NAT share an IP and all land on one replica, so some replicas are overloaded while others are idle. Scaling in or out changes the hash and reshuffles users. |
| Fix 2: shared store. Advantage and disadvantage | Move orders into PostgreSQL and sessions into Redis (or a signed token such as a JWT), so every replica reads and writes the same data. **Advantage:** the API becomes **stateless**. Any replica can serve any request, nginx can use any algorithm, a replica can die or be replaced with no data loss, and autoscaling is safe. **Disadvantage:** more work (a code change in the repository classes), an extra component to run, secure and monitor, and an extra network hop on each request. The shared store can become the bottleneck or a single point of failure unless it is replicated. |
| Which fix is better, and why? | The **shared store** is better. `ip_hash` only hides the problem: the data is still on one machine, so a crash loses it, the load is uneven, and it breaks the main point of scaling out, which is that instances can come and go freely. A shared store removes the cause. `ip_hash` is acceptable as a quick temporary patch. |

Evidence (terminal screenshot):

![POST order then GET x6 gives 200/404 mix; login then /v1/me x6 gives 200/401 mix](images/partC-state-problem.png)

*Figure 3. Order created through nginx, then 6 GETs: 2 return 200 and 4 return 404. After login, 6 calls to `/v1/me`: 2 return the username and 4 return 401. The `ip_hash` re-test (all 6 succeed) is described in the table above.*

## Part D: Load test

Test: k6 with `load.js` from the handout (ramp to 50 virtual users in 30 s, hold for 1 minute, ramp down in 15 s) against `GET http://localhost:8080/v1/restaurants` through nginx. Threshold: p95 < 300 ms. nginx was on plain round robin (I removed `ip_hash` first, otherwise all traffic would go to one replica). I ran `docker compose up -d --scale api=N` and `docker compose restart lb` before each run.

| Replicas | Requests/s | p95 (ms) | Error rate |
|---|---|---|---|
| 1 | 1,017 req/s (106,802 requests) | 100.0 ms | 0.00% (0 of 106,802) |
| 3 | 1,103 req/s (115,843 requests) | 93.0 ms | 0.00% (0 of 115,843) |

Both runs passed the p95 < 300 ms threshold and all checks returned HTTP 200. Average latency was 38.4 ms (1 replica) and 35.3 ms (3 replicas).

**Why might 3 replicas not be faster on one laptop?**
All 3 replicas, nginx, RabbitMQ and k6 itself share the **same CPU cores, memory and network** of one laptop (inside the Docker Desktop VM). Adding replicas adds no hardware, so the machine was already close to its limit with 1 replica; the extra copies only split the same CPU between them. k6 generating 50 users of traffic uses CPU too, and every request passes through nginx, which adds a hop. A single Node.js process is single-threaded, so 3 processes can use more cores, which explains the small gain (about 8% more requests/s and about 7 ms lower p95), but the total capacity is capped by the laptop. This endpoint is also a cheap in-memory read, so it is limited by the proxy and network layers more than by the application. Real scaling needs replicas on **separate machines**, plus a shared database that can keep up.

## Part E: Scaling plan

Inputs: about 35 QPS peak today and about 350 QPS in two years (from my week 2 estimates: 20,000 orders/day x 30 calls = 600,000 calls/day = 7 QPS average, x 5 for the peak = 35 QPS, x 10 growth = 350 QPS). Capacity of one instance comes from my week 9 load test.

| Item | Your answer |
|---|---|
| Capacity of one instance (from your test), and the planning figure (60%) | One instance handled about **1,017 req/s** at p95 = 100 ms in the 1-replica run (the maximum I measured). Planning figure: 60% x 1,017 = about **610 req/s per instance**. I keep 40% free for bursts, for a failing neighbour whose traffic moves over, and because my test was a light read on a laptop. Real endpoints that use a database and RabbitMQ will be slower, so this figure is optimistic and should be re-measured on the real deployment. |
| Instances needed today (about 35 QPS peak), with N + 1 | 35 / 610 = 0.06, so **N = 1**. With N + 1 for failure tolerance: **2 instances**. One instance is enough for the load, and the second is there so the service stays up when one fails (shown in Part B). |
| Instances needed in two years (about 350 QPS peak), with N + 1 | 350 / 610 = 0.57, so **N = 1** (rounded up). With N + 1: **2 instances**. If real requests are about 5 times more expensive than the test (about 120 req/s per instance at the 60% figure), then 350 / 120 = 2.9, so N = 3 and **4 instances** with N + 1. So the answer for two years is 2 instances measured, up to 4 with a conservative cost. |
| Autoscaling metric and threshold | Scale on **average CPU of the API instances: add an instance when CPU is above 60% for 2 minutes, remove one when it is below 30%**. CPU is simple, reacts before users notice, and matches the 60% planning figure. I would also alert (not scale) on **p95 latency above 300 ms**, which is the user-facing symptom, and on request rate per instance above 600 req/s. Latency alone is a bad trigger because it rises too late and also rises when the database is slow, where adding API instances would not help. |
| Minimum and maximum instances, and why | **Minimum 2**, so one failure never takes the service down (N + 1) and deploys can roll one instance at a time. **Maximum 6**: about 1.5x the 4 instances needed in the conservative two-year case. The cap protects the budget from runaway scaling (for example a retry storm) and from overloading the database and RabbitMQ behind the API, which do not scale with the API. |
| Cool-down, and any scheduled rule | **Scale out after 2 minutes** above the threshold, then wait **3 minutes** before adding another (so new instances can start and warm up). **Scale in only after 10 minutes** below 30% and remove one instance at a time, because scaling in too fast makes the system flap. **Scheduled rule:** traffic peaks at lunch and dinner, so pre-scale to 3 instances at 10:45 and 17:45 (before the 11:00-13:30 and 18:00-21:00 peaks) and return to 2 afterwards. Scheduled scaling covers the predictable peaks, and the CPU rule covers surprises. |

## Checklist

- [x] 3 replicas behind nginx; failure of one instance observed (Part B, HTTP 200 on all requests after `docker kill`)
- [x] State problem explained with both fixes (Part C, `ip_hash` tested)
- [x] Load test numbers for 1 vs 3 replicas in a small table (Part D)
- [x] Scaling plan with numbers (Part E)
