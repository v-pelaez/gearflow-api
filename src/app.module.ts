import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { REQUEST_ID_HEADER, resolveRequestId } from './common/request-id';
import { ResettableThrottlerStorage } from './common/throttler-storage';
import { AppConfigService } from './config/app-config.service';
import { AppConfigModule } from './config/config.module';
import { isDemoModeEnabled } from './config/demo-mode';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { ClientsModule } from './modules/clients/clients.module';
import { DemoModule } from './modules/demo/demo.module';
import { HealthModule } from './modules/health/health.module';
import { WebOrdersModule } from './modules/web-orders/web-orders.module';
import { UnitsModule } from './modules/units/units.module';
import { ModelsModule } from './modules/models/models.module';
import { MaintenanceModule } from './modules/maintenance/maintenance.module';
import { RentalsModule } from './modules/rentals/rentals.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [
    AppConfigModule,
    PrismaModule,
    LoggerModule.forRootAsync({
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => ({
        pinoHttp: {
          level: config.get('LOG_LEVEL'),
          // Runs for every request, 404s and errors included, so the header is always set.
          genReqId: (req, res) => {
            const id = resolveRequestId(req.headers[REQUEST_ID_HEADER]);
            res.setHeader('X-Request-Id', id);
            return id;
          },
          redact: {
            paths: [
              'req.headers.authorization',
              'req.headers.cookie',
              'req.headers["x-demo-reset-token"]',
              'req.headers["x-api-key"]',
              'req.body.password',
              'req.body.refreshToken',
            ],
            censor: '[Redacted]',
          },
          // pino-pretty is a dev dependency: only resolved outside production.
          transport:
            config.get('NODE_ENV') === 'production'
              ? undefined
              : { target: 'pino-pretty', options: { singleLine: true } },
        },
      }),
    }),
    ThrottlerModule.forRoot({
      throttlers: [{ ttl: 60_000, limit: 60 }],
      storage: new ResettableThrottlerStorage(),
    }),
    AuditModule,
    AuthModule,
    HealthModule,
    UnitsModule,
    ModelsModule,
    ClientsModule,
    RentalsModule,
    WebOrdersModule,
    ...(isDemoModeEnabled() ? [DemoModule] : []),
    MaintenanceModule,
  ],
  // Order matters: throttle first, then authenticate, then authorize by role.
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
