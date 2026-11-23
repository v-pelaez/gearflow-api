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
import { CreateRentalDto } from './dto/create-rental.dto';
import { ListRentalsQueryDto } from './dto/list-rentals-query.dto';
import { PaginatedRentalsDto, RentalOrderDetailDto } from './dto/rental-response.dto';
import { RentalsService } from './rentals.service';

@ApiTags('rentals')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing or invalid access token' })
@Controller('rentals')
export class RentalsController {
  constructor(private readonly rentals: RentalsService) {}

  @Post()
  @Roles('ADMIN', 'MANAGER')
  @ApiOperation({
    summary: 'Create a DRAFT rental order',
    description:
      'Items are created inactive with their blocked range computed ' +
      '(startDate .. endDate + 1 + model maintenanceDays, upper bound exclusive). Nothing is reserved until confirmation.',
  })
  @ApiCreatedResponse({ type: RentalOrderDetailDto })
  @ApiBadRequestResponse({ description: 'Invalid payload or startDate after endDate' })
  @ApiForbiddenResponse({ description: 'Role not allowed' })
  @ApiNotFoundResponse({ description: 'Client or equipment unit not found' })
  @ApiConflictResponse({ description: 'Client inactive or a unit is RETIRED' })
  create(@Body() dto: CreateRentalDto, @CurrentUser() user: AuthUser) {
    return this.rentals.create(dto, user.id);
  }

  @Get()
  @ApiOperation({ summary: 'List rental orders (paginated, filterable)' })
  @ApiOkResponse({ type: PaginatedRentalsDto })
  list(@Query() query: ListRentalsQueryDto) {
    return this.rentals.list(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a rental order with its client, items and unit status' })
  @ApiOkResponse({ type: RentalOrderDetailDto })
  @ApiNotFoundResponse({ description: 'Rental order not found' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.rentals.findOne(id);
  }

  @Patch(':id/confirm')
  @Roles('ADMIN', 'MANAGER')
  @ApiOperation({
    summary: 'Confirm a DRAFT order and reserve its units',
    description:
      'Atomic: locks the order, recomputes ranges with the current maintenanceDays and activates the items. ' +
      'The database exclusion constraint rejects overlapping bookings of a unit.',
  })
  @ApiOkResponse({ type: RentalOrderDetailDto })
  @ApiForbiddenResponse({ description: 'Role not allowed' })
  @ApiNotFoundResponse({ description: 'Rental order not found' })
  @ApiConflictResponse({
    description:
      'Order is not DRAFT, a unit is retired or under maintenance, or its dates are already booked',
  })
  confirm(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.rentals.confirm(id, user.id);
  }

  @Patch(':id/cancel')
  @Roles('ADMIN', 'MANAGER')
  @ApiOperation({
    summary: 'Cancel a DRAFT or CONFIRMED order and release its dates',
  })
  @ApiOkResponse({ type: RentalOrderDetailDto })
  @ApiForbiddenResponse({ description: 'Role not allowed' })
  @ApiNotFoundResponse({ description: 'Rental order not found' })
  @ApiConflictResponse({ description: 'Order is past CONFIRMED or already cancelled' })
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.rentals.cancel(id, user.id);
  }
}
