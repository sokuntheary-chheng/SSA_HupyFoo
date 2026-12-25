// src/catalog/menu.controller.ts (cache-aside)
import { Body, Controller, Get, Param, ParseIntPipe, Put } from '@nestjs/common';
import { Redis } from 'ioredis';
import { MenuService } from './menu.service.js';

const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379');
const TTL = Number(process.env.MENU_TTL ?? 60);           // seconds; 5 in the stampede test
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

@Controller('v1/restaurants/:rid/menu')
export class MenuController {
    constructor(private readonly menus: MenuService) {}

    @Get()
    async get(@Param('rid', ParseIntPipe) rid: number) {
        const key = `menu:${rid}`;
        const lock = `lock:${key}`;
        while (true) {
            const cached = await redis.get(key);
            if (cached) return JSON.parse(cached);             // cache hit
            // cache miss: only the first caller gets the lock ('OK') and rebuilds
            if ((await redis.set(lock, '1', 'EX', 5, 'NX')) !== 'OK') {
                await sleep(50);                               // someone else is rebuilding: wait, read again
                continue;
            }
            try {
                const again = await redis.get(key);            // filled between our miss and our lock?
                if (again) return JSON.parse(again);
                console.log('cache miss', rid);
                const menu = await this.menus.loadMenuFromDb(rid);     // go to the "database"
                await redis.set(key, JSON.stringify(menu), 'EX', TTL); // keep it for TTL seconds
                return menu;
            } finally {
                await redis.del(lock);
            }
        }
    }

    @Put()
    async update(@Param('rid', ParseIntPipe) rid: number, @Body() body: { item: string; priceCents: number }) {
        await this.menus.updatePrice(rid, body.item, body.priceCents);
        await redis.del(`menu:${rid}`);                        // invalidate: the next GET rebuilds it
        return { ok: true };
    }
}
