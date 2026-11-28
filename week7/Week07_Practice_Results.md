# Week 7 Practice: Queue-based order pipeline with RabbitMQ

Code: `week4/foodhub-api` (`src/ordering/events.publisher.ts`, `scripts/consumer.ts`, `scripts/publish.ts`).
All results below come from real runs against `rabbitmq:4-management` in Docker.

## Part B: Pub/sub and competing consumers

| Question | Answer |
|---|---|
| Do both consumers receive every order? What is this pattern called? | Yes. I placed 3 orders and both `kitchen` and `notification` logged the same 3 `eventId`s. The API publishes to a **fanout exchange** (`orders`), and each consumer has its own queue bound to it, so every queue gets a copy. This is **publish/subscribe**. |
| Kitchen consumer stopped, 5 orders placed, then restarted: what happened? | The API still returned `201` for all 5 orders. The events stayed in the durable `kitchen` queue (the queue and messages are persistent). When I restarted the kitchen consumer it received all 5 straight away, so nothing was lost. |
| How would this differ if the API called the kitchen directly over HTTP? | With a direct HTTP call, a stopped kitchen means the call fails (connection refused or timeout). Either the order request fails too, or the API needs its own retry logic and storage, otherwise the order never reaches the kitchen. The API would also be **temporally coupled** to the kitchen (it must be up at the same moment) and would have to know every receiver (kitchen, notification, and so on). With the queue the broker buffers the event, the API doesn't know who consumes it, and a new consumer needs no API change. |
| Two kitchen consumers, 10 orders: how were they shared? | Split evenly: 5 to consumer #1 and 5 to consumer #2. Both read from the same `kitchen` queue, and RabbitMQ delivers each message to only one of them, round-robin (with `prefetch(1)` it hands the next message to whichever consumer is free). This is the **competing consumers** pattern, used to scale out a worker. |

## Part C: Duplicates and idempotency

| Question | Answer |
|---|---|
| Output when `same-id-1` is published twice (before the fix) | `[kitchen] got OrderPlaced same-id-1` and `[kitchen] got OrderPlaced same-id-1`. The consumer handles both, so the same order is cooked twice. |
| Output after the fix | `got ... same-id-1`, then `cooking order 1968e657-...`, then `got ... same-id-1`, then `skip duplicate same-id-1`. The second copy is acked without doing the work. |
| Where should `processed` live in production, and why? | In a **database table with a UNIQUE constraint on `eventId`** (a `processed_events` table). The in-memory `Set` is lost on restart and is not shared between several consumer instances, so duplicates would slip through. With a unique key the database enforces "only once" even when two instances race: insert the `eventId` in the same transaction as the work, and a unique-violation means "already done". This matters because RabbitMQ gives **at-least-once** delivery, so duplicates are normal (redelivery after a crash before ack, publisher retries) and the consumer must be idempotent. |

## Part D: Dead-letter queue

| Question | Answer |
|---|---|
| Did the bad message reach `kitchen.dlq`? | Yes. `publish.ts --bad` sent an event with `items: []`. The consumer logged `bad message ... sent to kitchen.dlq` and called `ch.nack(msg, false, false)`. The message appeared in `kitchen.dlq` (checked through the management API, the same data as the UI) with `x-death` reason `rejected`. The `kitchen` queue stayed empty. |
| Why is requeueing a message that always fails dangerous? | `nack(msg, false, true)` puts it straight back at the head of the queue. The consumer fails again, requeues again, and so on forever: a **poison message loop**. It burns CPU and logs, and with `prefetch(1)` it blocks every good message behind it, so the whole kitchen stops. Rejecting without requeue sends it to the DLQ, where it can be inspected, fixed or replayed while the queue keeps flowing. |

## Part E: Event flow

Rendered diagram: [event-flow-diagram.pdf](event-flow-diagram.pdf) (source: [event-flow.mmd](event-flow.mmd))

```mermaid
flowchart LR
    Ordering[Ordering module]
    Payment[Payment module]
    Kitchen[Kitchen / Restaurant module]
    Delivery[Delivery module]
    Notif[Notification module]

    Ordering -- OrderPlaced --> X1((orders exchange))
    X1 -- OrderPlaced --> Payment
    X1 -- OrderPlaced --> Notif

    Payment -- PaymentAuthorised --> X2((payments exchange))
    X2 -- PaymentAuthorised --> Kitchen
    X2 -- PaymentAuthorised --> Ordering

    Kitchen -- OrderAccepted --> X3((kitchen exchange))
    X3 -- OrderAccepted --> Delivery
    X3 -- OrderAccepted --> Ordering
    X3 -- OrderAccepted --> Notif

    Delivery -- RiderAssigned --> X4((delivery exchange))
    X4 -- RiderAssigned --> Ordering
    X4 -- RiderAssigned --> Notif

    Delivery -- OrderDelivered --> X4
    X4 -- OrderDelivered --> Ordering
    X4 -- OrderDelivered --> Notif
```

| Event | Published by | Consumed by |
|---|---|---|
| `OrderPlaced` | Ordering | Payment (authorise the card), Notification (order received). The Kitchen consumer in the lab also reads it directly. |
| `PaymentAuthorised` | Payment | Kitchen (start accepting the order), Ordering (mark paid) |
| `OrderAccepted` | Kitchen | Delivery (find a rider), Ordering (status `COOKING`), Notification (tell the customer) |
| `RiderAssigned` | Delivery | Ordering (status `DELIVERING`), Notification (rider details) |
| `OrderDelivered` | Delivery | Ordering (status `DELIVERED`), Notification (receipt) |

Only `OrderPlaced` is implemented in the code today (published by `OrdersService.place()`, consumed by the kitchen and notification workers). The rest is the target design.

---

# ADR-004: Messaging for FoodHub

**Status:** Accepted (Week 7)

## Context

Placing an order currently has to trigger several things: the kitchen must cook, the customer must be notified, later payment and rider assignment must run. Calling each one synchronously over HTTP from the order API makes order placement slow and fragile: if the kitchen or notification service is down, the order fails or the event is lost. In the lab we saw that a stopped consumer loses nothing when a durable queue is used, that duplicates happen (and cooked the same order twice), and that a bad message can block a queue.

FoodHub's traffic has two different shapes:
- **Orders and order status events** (`OrderPlaced`, `PaymentAuthorised`, `OrderAccepted`, `RiderAssigned`, `OrderDelivered`): low volume (orders per second), each one important, needs reliable delivery, needs routing to several different consumers, and **ordering only matters per order** (an order cannot be delivered before it is accepted).
- **Rider GPS pings** (future): very high volume, tiny, and only the **latest position per rider** matters. Order must be preserved per rider, old values are worthless, and losing one ping is harmless. It would also be useful to replay and keep the stream for analytics.

## Decision

Use **RabbitMQ** for the order pipeline now.
- The Ordering module publishes events to a durable **fanout** exchange (`orders`). Each consumer (kitchen, notification, later payment and delivery) owns its own durable queue, so a consumer can be added without changing the API.
- **Delivery guarantee: at-least-once.** Messages are persistent, queues are durable, consumers use manual `ack`. Because duplicates are possible, every consumer must be **idempotent**, de-duplicating on `eventId` (a DB table with a unique key in production, not the in-memory `Set` of the lab).
- **Poison messages** are rejected with `nack(requeue=false)` into a per-queue **dead-letter queue** (`<queue>.dlq`) for inspection and replay. We never requeue a message that always fails.
- **Ordering:** RabbitMQ keeps order within a single queue with a single consumer, but not with competing consumers or after a requeue. That is acceptable for order events because each event carries its own state and consumers check the order's current status (status transitions are validated in `OrdersService`). We do not rely on global ordering.
- **Retention:** RabbitMQ deletes a message once it is acked. Events are not a long-term history; the order's state lives in the database.
- **Kafka is not adopted yet.** If rider GPS tracking is built, revisit: a log such as Kafka, partitioned by `riderId`, gives per-rider ordering, high throughput and retention/replay. We decide that in a later ADR when the need is real.

## Consequences

- (+) Order placement is decoupled from the kitchen and notifications: the API still answers if a worker is down, and events wait in the queue (verified in the lab).
- (+) Easy to add consumers (pub/sub) and to scale one (competing consumers: 10 orders split 5/5).
- (+) Bad messages are isolated in the DLQ instead of blocking the queue.
- (-) New infrastructure to run and monitor (broker, queues, DLQ alerts).
- (-) At-least-once delivery means duplicates: every consumer needs idempotency, and the processed-id store needs a DB table.
- (-) The system becomes **eventually consistent**: an order is `PLACED` before the kitchen has seen it, and the UI has to cope with that.
- (-) The publisher is not transactional with the database save: if the API crashes between `save` and `publish`, the event is lost. A **transactional outbox** can fix it later.
- (-) No replay of old events and weak support for very high-volume streams, which is why GPS tracking may need Kafka later.
