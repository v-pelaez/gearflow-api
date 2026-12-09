import { Controller, Get } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator';
import { HealthCheck, HealthCheckService, PrismaHealthIndicator } from '@nestjs/terminus';
import { AppConfigService } from '../../config/app-config.service';
import { PrismaService } from '../../prisma/prisma.service';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly prismaIndicator: PrismaHealthIndicator,
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
  ) {}

  // Must stay free of I/O: restarting the API cannot fix a database outage, so liveness never depends on it.
  @Public()
  @Get('live')
  @ApiOperation({ summary: 'Liveness: the process answers (public, no database)' })
  @ApiOkResponse({ description: 'The process is alive' })
  live(): { status: 'ok' } {
    return { status: 'ok' };
  }

  @Public()
  @Get()
  @HealthCheck()
  @ApiOperation({ summary: 'Readiness: service and database connectivity (public)' })
  @ApiOkResponse({
    description:
      'Service and database are up. `commit` is the git commit the running image was built from, or `unknown`',
  })
  @ApiServiceUnavailableResponse({ description: 'Database unreachable' })
  // The commit lets anyone compare the running build with the signed release tag; liveness stays untouched.
  async check() {
    const result = await this.health.check([
      () => this.prismaIndicator.pingCheck('database', this.prisma),
    ]);
    return { ...result, commit: this.config.get('GIT_COMMIT') };
  }
}
