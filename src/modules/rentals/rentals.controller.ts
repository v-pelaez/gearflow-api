import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser, type AuthUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { Idempotent } from '../../common/idempotency';
import { CreateRentalDto } from './dto/create-rental.dto';
import { ListRentalsQueryDto } from './dto/list-rentals-query.dto';
import { PaginatedRentalsDto, RentalOrderDetailDto } from './dto/rental-response.dto';
import { ReturnRentalDto } from './dto/return-rental.dto';
import { SwapUnitDto } from './dto/swap-unit.dto';
import { RentalsService } from './rentals.service';

@ApiTags('rentals')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing or invalid access token' })
@Controller('rentals')
export class RentalsController {
  constructor(private readonly rentals: RentalsService) {}

  @Post()
  @Roles('ADMIN', 'MANAGER')
  @Idempotent()
  @ApiOperation({
    summary: 'Create a DRAFT rental order (roles: ADMIN, MANAGER)',
    description:
      'Send model + quantity lines; the API picks free units of each model (best fit, all-or-nothing). ' +
      'Items are created inactive with their blocked range computed ' +
      '(startDate .. endDate + 1 + model maintenanceDays, upper bound exclusive). Nothing is reserved until confirmation.',
  })
  @ApiCreatedResponse({ type: RentalOrderDetailDto })
  @ApiBadRequestResponse({
    description: 'Invalid payload, repeated model or startDate after endDate',
  })
  @ApiForbiddenResponse({ description: 'Role not allowed' })
  @ApiNotFoundResponse({ description: 'Client or equipment model not found' })
  @ApiConflictResponse({
    description:
      'Client inactive, not enough free units of a model (body lists shortages), or a request with the same Idempotency-Key is still in progress',
  })
  create(@Body() dto: CreateRentalDto, @CurrentUser() user: AuthUser) {
    return this.rentals.create(dto, user.id);
  }

  @Get()
  @ApiOperation({
    summary: 'List rental orders, paginated and filterable (any authenticated role)',
  })
  @ApiOkResponse({ type: PaginatedRentalsDto })
  @ApiBadRequestResponse({ description: 'Invalid query parameters' })
  list(@Query() query: ListRentalsQueryDto) {
    return this.rentals.list(query);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Get a rental order with its client, items and unit status (any authenticated role)',
  })
  @ApiOkResponse({ type: RentalOrderDetailDto })
  @ApiBadRequestResponse({ description: 'Invalid order id' })
  @ApiNotFoundResponse({ description: 'Rental order not found' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.rentals.findOne(id);
  }

  @Patch(':id/confirm')
  @Roles('ADMIN', 'MANAGER')
  @ApiOperation({
    summary: 'Confirm a DRAFT order and reserve its units (roles: ADMIN, MANAGER)',
    description:
      'Atomic: locks the order, re-allocates units that are no longer free (retired, under maintenance or booked) ' +
      'to other free units of the same model, recomputes ranges and activates the items. Reallocations are recorded in the audit metadata. ' +
      'The database exclusion constraint rejects overlapping bookings of a unit.',
  })
  @ApiOkResponse({ type: RentalOrderDetailDto })
  @ApiForbiddenResponse({ description: 'Role not allowed' })
  @ApiNotFoundResponse({ description: 'Rental order not found' })
  @ApiConflictResponse({
    description:
      'Order is not DRAFT, or no free unit of a model remains for re-allocation (body lists shortages)',
  })
  confirm(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.rentals.confirm(id, user.id);
  }

  @Patch(':id/cancel')
  @Roles('ADMIN', 'MANAGER')
  @ApiOperation({
    summary: 'Cancel a DRAFT or CONFIRMED order and release its dates (roles: ADMIN, MANAGER)',
  })
  @ApiOkResponse({ type: RentalOrderDetailDto })
  @ApiForbiddenResponse({ description: 'Role not allowed' })
  @ApiNotFoundResponse({ description: 'Rental order not found' })
  @ApiConflictResponse({ description: 'Order is past CONFIRMED or already cancelled' })
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.rentals.cancel(id, user.id);
  }

  @Patch(':id/prepare')
  @Roles('ADMIN', 'WAREHOUSE')
  @ApiOperation({
    summary: 'Start preparing a CONFIRMED order (roles: ADMIN, WAREHOUSE)',
    description: 'Every unit must be OPERATIONAL; otherwise 409 naming the serial numbers.',
  })
  @ApiOkResponse({ type: RentalOrderDetailDto })
  @ApiForbiddenResponse({ description: 'Role not allowed' })
  @ApiNotFoundResponse({ description: 'Rental order not found' })
  @ApiConflictResponse({
    description: 'Order is not CONFIRMED, or a unit is not operational (cancel the order)',
  })
  prepare(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.rentals.prepare(id, user.id);
  }

  @Patch(':id/dispatch')
  @Roles('ADMIN', 'WAREHOUSE')
  @ApiOperation({
    summary: 'Dispatch a PREPARING order and stamp checkedOutAt (roles: ADMIN, WAREHOUSE)',
  })
  @ApiOkResponse({ type: RentalOrderDetailDto })
  @ApiForbiddenResponse({ description: 'Role not allowed' })
  @ApiNotFoundResponse({ description: 'Rental order not found' })
  @ApiConflictResponse({ description: 'Order is not PREPARING' })
  dispatch(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.rentals.dispatch(id, user.id);
  }

  @Patch(':id/return')
  @Roles('ADMIN', 'WAREHOUSE')
  @ApiOperation({
    summary: 'Return a DISPATCHED order with the condition of every unit (roles: ADMIN, WAREHOUSE)',
    description:
      'Stamps checkedInAt and stores each condition. Units needing maintenance (DAMAGED, or a model ' +
      'with maintenanceDays > 0) move to IN_MAINTENANCE and get an OPEN maintenance log. Atomic.',
  })
  @ApiOkResponse({ type: RentalOrderDetailDto })
  @ApiBadRequestResponse({ description: 'items do not cover exactly the units of the order' })
  @ApiForbiddenResponse({ description: 'Role not allowed' })
  @ApiNotFoundResponse({ description: 'Rental order not found' })
  @ApiConflictResponse({ description: 'Order is not DISPATCHED' })
  returnOrder(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReturnRentalDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.rentals.returnOrder(id, dto, user.id);
  }

  @Patch(':id/items/:itemId/swap')
  @Roles('ADMIN', 'MANAGER')
  @ApiOperation({
    summary: 'Replace the unit of one item on a DRAFT or CONFIRMED order (roles: ADMIN, MANAGER)',
    description:
      'Remedy for a unit that will not be ready (e.g. overrun maintenance). The replacement must be of the same model ' +
      'and not RETIRED. On a DRAFT order availability is checked at confirmation; on a CONFIRMED order the unit must also be ' +
      'OPERATIONAL and free for the item dates. Atomic; writes an ITEM_SWAPPED audit entry.',
  })
  @ApiOkResponse({ type: RentalOrderDetailDto })
  @ApiBadRequestResponse({ description: 'Different model, or the item already uses that unit' })
  @ApiForbiddenResponse({ description: 'Role not allowed' })
  @ApiNotFoundResponse({ description: 'Order, item or replacement unit not found' })
  @ApiConflictResponse({
    description:
      'Order is not DRAFT or CONFIRMED, the unit is retired or not operational, already in the order, or booked for overlapping dates',
  })
  swapUnit(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() dto: SwapUnitDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.rentals.swapUnit(id, itemId, dto, user.id);
  }
}
