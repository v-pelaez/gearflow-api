import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiAuth, ApiPaginated, RolesWithDocs } from '../../common/swagger';
import { AuditService } from './audit.service';
import { AuditLogPageDto } from './dto/audit-log-response.dto';
import { ListAuditLogsQueryDto } from './dto/list-audit-logs-query.dto';

@ApiTags('audit')
@ApiAuth()
@Controller('audit-logs')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @RolesWithDocs('ADMIN')
  @ApiOperation({ summary: 'Browse audit logs, newest first (roles: ADMIN)' })
  @ApiPaginated(AuditLogPageDto)
  list(@Query() query: ListAuditLogsQueryDto) {
    return this.audit.list(query);
  }
}
