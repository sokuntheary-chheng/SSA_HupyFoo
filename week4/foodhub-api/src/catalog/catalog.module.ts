// src/catalog/catalog.module.ts
import { Module } from '@nestjs/common';
import { CatalogController } from './catalog.controller.js';
import { CatalogRepository } from './catalog.repository.js';
import { CatalogService } from './catalog.service.js';
import { MenuController } from './menu.controller.js';
import { MenuService } from './menu.service.js';

@Module({
    controllers: [CatalogController, MenuController],
    providers: [CatalogService, CatalogRepository, MenuService],
    exports: [CatalogService],          // other modules may use the service, not the repository
})
export class CatalogModule { }
