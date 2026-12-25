// src/catalog/menu.service.ts
import { Injectable } from '@nestjs/common';

export interface MenuItem { item: string; priceCents: number }
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

@Injectable()
export class MenuService {
    // pretend database: 30 dishes for each restaurant
    private readonly menus = new Map<number, MenuItem[]>(
        [1, 2, 3].map(rid => [rid, Array.from({ length: 30 }, (_, i) => ({ item: `dish-${i}`, priceCents: 300 + i * 50 }))]));

    async loadMenuFromDb(rid: number): Promise<MenuItem[]> {
        await sleep(200);                     // pretend this is a slow query
        return this.menus.get(rid) ?? [];
    }

    async updatePrice(rid: number, item: string, priceCents: number) {
        const dish = this.menus.get(rid)?.find(d => d.item === item);
        if (dish) dish.priceCents = priceCents;
    }
}
