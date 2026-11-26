import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiSecurity,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, type AuthUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { ApiKeyGuard } from '../../common/guards/api-key.guard';
import { Idempotent } from '../../common/idempotency';
import { RentalOrderDetailDto } from '../rentals/dto/rental-response.dto';
import { RentalsService } from '../rentals/rentals.service';
import { CreateWebOrderDto } from './dto/create-web-order.dto';

// Public for the JWT guard; the API key guard is the only authentication on this controller.
@Public()
@UseGuards(ApiKeyGuard)
@ApiTags('web-orders')
@ApiSecurity('api-key')
@ApiUnauthorizedResponse({ description: 'Missing or invalid X-Api-Key' })
@Controller('web-orders')
export class WebOrdersController {
  constructor(private readonly rentals: RentalsService) {}

  @Post()
  @HttpCode(201)
  // The API key is checked by a controller-level guard, which runs after the global throttlers, so this
  // limit is counted per IP rather than per user.
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Idempotent({ required: true })
  @ApiOperation({
    summary: 'Place a confirmed web order (API key)',
    description:
      'Simulated storefront channel. The client is resolved by tax ID, units are allocated (best fit, ' +
      'all-or-nothing) and the order is created already CONFIRMED with `source: WEB` and its units blocked.',
  })
  @ApiBody({
    type: CreateWebOrderDto,
    examples: {
      basic: {
        summary: 'Two units of one model',
        value: {
          taxId: 'DEMO-TAX-001',
          startDate: '2026-03-01',
          endDate: '2026-03-03',
          items: [{ modelId: '3f2b8c1e-5d4a-4e6b-9a7c-1b2d3e4f5a6b', quantity: 2 }],
          notes: 'Deliver to the loading dock',
        },
      },
    },
  })
  @ApiCreatedResponse({ type: RentalOrderDetailDto })
  @ApiBadRequestResponse({ description: 'Invalid payload or startDate after endDate' })
  @ApiNotFoundResponse({ description: 'Unknown tax ID or equipment model' })
  @ApiConflictResponse({
    description:
      'Client inactive, not enough free units of a model (body lists shortages), or a request with the same Idempotency-Key is still in progress',
  })
  create(@Body() dto: CreateWebOrderDto, @CurrentUser() user: AuthUser) {
    return this.rentals.createConfirmedWebOrder(dto, user.id);
  }
}
