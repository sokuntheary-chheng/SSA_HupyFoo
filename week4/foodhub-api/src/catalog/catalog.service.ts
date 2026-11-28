import { Injectable } from '@nestjs/common';
import { CatalogRepository } from './catalog.repository.js';

@Injectable()
export class CatalogService {
    constructor(private readonly repo: CatalogRepository) {}

    list(limit: number, offset: number) {
        const all = this.repo.all();
        return { data: all.slice(offset, offset + limit), limit, offset, total: all.length };
    }
    exists(id: number) { return this.repo.exists(id); }
}
