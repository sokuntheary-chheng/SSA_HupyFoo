// A second ADAPTER for the same port: orders now survive restarts and are shared by all replicas.
import { Injectable, OnModuleDestroy } from '@nestjs/common';
import pg from 'pg';
import type { Order, OrderRepository } from './order.repository.js';

@Injectable()
export class PostgresOrderRepository implements OrderRepository, OnModuleDestroy {
  private readonly pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL ?? 'postgres://postgres:foodhub@localhost:5432/postgres',
    max: 10,                                   // connection pool size
  });

  async save(o: Order) {
    await this.pool.query(
      `INSERT INTO app_orders (id, restaurant_id, items, status) VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status`,
      [o.id, o.restaurantId, JSON.stringify(o.items), o.status]);
  }

  async get(id: string) {
    const { rows } = await this.pool.query('SELECT * FROM app_orders WHERE id = $1', [id]);
    if (!rows[0]) return undefined;
    return { id: rows[0].id, restaurantId: rows[0].restaurant_id, items: rows[0].items, status: rows[0].status };
  }

  async onModuleDestroy() { await this.pool.end(); }
}
