import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { CatalogService } from '../catalog/catalog.service.js';
import { EventsPublisher } from './events.publisher.js';
import { ORDER_REPOSITORY } from './order.repository.js';
import type { Order, OrderRepository } from './order.repository.js';

const ALLOWED: Record<string, string[]> = {
  PLACED: ['COOKING', 'CANCELLED'],
  COOKING: ['DELIVERING'],
  DELIVERING: ['DELIVERED'],
};

@Injectable()
export class OrdersService {
  private readonly idempotency = new Map<string, string>();

  constructor(
    @Inject(ORDER_REPOSITORY) private readonly orders: OrderRepository,
    private readonly catalog: CatalogService,
    private readonly events: EventsPublisher,
  ) {}

  /** Returns the order and whether it was already placed with the same Idempotency-Key. */
  async place(restaurantId: number, items: string[], key?: string): Promise<{ order: Order; replay: boolean }> {
    if (key && this.idempotency.has(key)) {
      return { order: await this.get(this.idempotency.get(key)!), replay: true };
    }
    if (!this.catalog.exists(restaurantId)) throw new NotFoundException('restaurant not found');
    const order: Order = { id: randomUUID(), restaurantId, items, status: 'PLACED' };
    await this.orders.save(order);
    if (key) this.idempotency.set(key, order.id);
    this.events.publish('OrderPlaced', { orderId: order.id, restaurantId, items });
    return { order, replay: false };
  }

  async get(id: string): Promise<Order> {
    const order = await this.orders.get(id);
    if (!order) throw new NotFoundException('order not found');
    return order;
  }

  async changeStatus(id: string, status: string): Promise<Order> {
    const order = await this.get(id);
    if (!(ALLOWED[order.status] ?? []).includes(status)) {
      throw new ConflictException(`cannot go from ${order.status} to ${status}`);
    }
    order.status = status;
    await this.orders.save(order);
    return order;
  }
}
