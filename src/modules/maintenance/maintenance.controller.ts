import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiAuth, ApiInvalidPayload, ApiPaginated, RolesWithDocs } from '../../common/swagger';
import { CurrentUser, type AuthUser } from '../../common/decorators/current-user.decorator';
import { CompleteMaintenanceDto } from './dto/complete-maintenance.dto';
import { ListMaintenanceQueryDto } from './dto/list-maintenance-query.dto';
import { MaintenanceLogDto, MaintenancePageDto } from './dto/maintenance-response.dto';
import { MaintenanceService } from './maintenance.service';

@ApiTags('maintenance')
@ApiAuth()
@RolesWithDocs('ADMIN', 'TECHNICIAN', 'MANAGER')
@Controller('maintenance')
export class MaintenanceController {
  constructor(private readonly maintenance: MaintenanceService) {}

  @Get()
  @ApiOperation({
    summary:
      'List maintenance logs with unit and model, paginated (roles: ADMIN, MANAGER, TECHNICIAN)',
  })
  @ApiPaginated(MaintenancePageDto)
  list(@Query() query: ListMaintenanceQueryDto) {
    return this.maintenance.list(query);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Get a maintenance log with its unit and model (roles: ADMIN, MANAGER, TECHNICIAN)',
  })
  @ApiOkResponse({ type: MaintenanceLogDto })
  @ApiBadRequestResponse({ description: 'Invalid log id' })
  @ApiNotFoundResponse({ description: 'Maintenance log not found' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.maintenance.findOne(id);
  }

  @Patch(':id/complete')
  @RolesWithDocs('ADMIN', 'TECHNICIAN')
  @ApiOperation({
    summary: 'Complete an OPEN maintenance log (roles: ADMIN, TECHNICIAN)',
    description:
      'Sets the unit to the resulting status. When OPERATIONAL and the log came from a rental, ' +
      "the unit's block on that order is shortened to GREATEST(today, order endDate + 1) " +
      '(never extended). Writes audit entries in the same transaction.',
  })
  @ApiOkResponse({ type: MaintenanceLogDto })
  @ApiInvalidPayload()
  @ApiNotFoundResponse({ description: 'Maintenance log not found' })
  @ApiConflictResponse({ description: 'Maintenance log is not OPEN' })
  complete(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CompleteMaintenanceDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.maintenance.complete(id, dto, user.id);
  }
}
