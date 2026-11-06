import type { Response } from 'express';
export declare class CreateOrderDto {
    restaurantId: number;
    items: string[];
}
export declare class OrdersController {
    create(dto: CreateOrderDto, key: string | undefined, res: Response): import("./data.js").Order | undefined;
    get(id: string): import("./data.js").Order;
}
export declare class UpdateOrderDto {
    status: string;
}
