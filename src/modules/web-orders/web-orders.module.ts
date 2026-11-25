import { Module } from '@nestjs/common';
import { RentalsModule } from '../rentals/rentals.module';
import { WebOrdersController } from './web-orders.controller';

@Module({ imports: [RentalsModule], controllers: [WebOrdersController] })
export class WebOrdersModule {}
