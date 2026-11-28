// Run one consumer: npx tsx scripts/consumer.ts kitchen   (or: notification)
import amqp from 'amqplib';

const queue = process.argv[2] ?? 'kitchen';
const conn = await amqp.connect('amqp://localhost');
const ch = await conn.createChannel();
await ch.assertExchange('orders', 'fanout', { durable: true });
await ch.assertExchange('orders.dlx', 'fanout', { durable: true });
await ch.assertQueue(`${queue}.dlq`, { durable: true });
await ch.bindQueue(`${queue}.dlq`, 'orders.dlx', '');
await ch.assertQueue(queue, { durable: true, deadLetterExchange: 'orders.dlx' });
await ch.bindQueue(queue, 'orders', '');
await ch.prefetch(1);

// Part C: idempotency. In memory only, so it is lost on restart.
// In production this is a DB table with a UNIQUE key on eventId.
const processed = new Set<string>();

await ch.consume(queue, (msg) => {
  if (!msg) return;
  const event = JSON.parse(msg.content.toString());
  console.log(`[${queue}] got ${event.type} ${event.eventId}`);

  // Part D: poison message. An order with no items can never succeed, so reject it
  // WITHOUT requeue; the queue's dead-letter exchange routes it to <queue>.dlq.
  if (!Array.isArray(event.items) || event.items.length === 0) {
    console.log(`[${queue}] bad message ${event.eventId}, sent to ${queue}.dlq`);
    ch.nack(msg, false, false);
    return;
  }

  // Part C: duplicate delivery. Ack it without doing the work again.
  if (processed.has(event.eventId)) {
    console.log(`[${queue}] skip duplicate ${event.eventId}`);
    ch.ack(msg);
    return;
  }

  console.log(`[${queue}] cooking order ${event.orderId}`);   // the "work"
  processed.add(event.eventId);
  ch.ack(msg);
});
console.log(`[${queue}] waiting for events...`);
