import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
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
import type { PaginatedResult } from '../../common/pagination';
import type { AvailableUnitRow } from './availability.query';
import { AvailabilityQueryDto } from './dto/availability-query.dto';
import { CreateUnitDto } from './dto/create-unit.dto';
import { ListUnitsQueryDto } from './dto/list-units-query.dto';
import { AvailableUnitDto, UnitDto, UnitPageDto } from './dto/unit-response.dto';
import { UnitsService, type UnitWithModel } from './units.service';

@ApiTags('units')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing or invalid access token' })
@Controller('units')
export class UnitsController {
  constructor(private readonly units: UnitsService) {}

  @Get()
  @ApiOperation({
    summary: 'List units with their model summary, paginated (any authenticated role)',
  })
  @ApiOkResponse({ type: UnitPageDto })
  @ApiBadRequestResponse({ description: 'Invalid query parameters' })
  list(@Query() query: ListUnitsQueryDto): Promise<PaginatedResult<UnitWithModel>> {
    return this.units.list(query);
  }

  // Declared before any `:id` route so the literal segment is never captured as an id.
  @Get('availability')
  @Roles('ADMIN', 'MANAGER')
  @ApiOperation({
    summary:
      'Units free for [from, to] including the model maintenance buffer after `to` (roles: ADMIN, MANAGER)',
  })
  @ApiOkResponse({ type: [AvailableUnitDto] })
  @ApiBadRequestResponse({ description: 'Malformed dates or from after to' })
  @ApiForbiddenResponse({ description: 'Role not allowed' })
  availability(@Query() query: AvailabilityQueryDto): Promise<AvailableUnitRow[]> {
    return this.units.availability(query);
  }

  @Post()
  @Roles('ADMIN', 'MANAGER')
  @ApiOperation({ summary: 'Register a new unit, starts OPERATIONAL (roles: ADMIN, MANAGER)' })
  @ApiCreatedResponse({ type: UnitDto })
  @ApiBadRequestResponse({ description: 'Invalid payload' })
  @ApiNotFoundResponse({ description: 'Equipment model not found' })
  @ApiConflictResponse({ description: 'Serial number already exists' })
  @ApiForbiddenResponse({ description: 'Role not allowed' })
  create(@Body() dto: CreateUnitDto): Promise<UnitWithModel> {
    return this.units.create(dto);
  }

  @Patch(':id/retire')
  @Roles('ADMIN', 'MANAGER')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Retire an OPERATIONAL unit; writes an audit log entry (roles: ADMIN, MANAGER)',
  })
  @ApiOkResponse({ type: UnitDto })
  @ApiBadRequestResponse({ description: 'Invalid unit id' })
  @ApiNotFoundResponse({ description: 'Unit not found' })
  @ApiConflictResponse({ description: 'Unit is not OPERATIONAL' })
  @ApiForbiddenResponse({ description: 'Role not allowed' })
  retire(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<UnitWithModel> {
    return this.units.retire(id, user.id);
  }
}
