import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { ResettableThrottlerStorage } from './common/throttler-storage';
import { AppConfigModule } from './config/config.module';
import { isDemoModeEnabled } from './config/demo-mode';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { ClientsModule } from './modules/clients/clients.module';
import { DemoModule } from './modules/demo/demo.module';
import { HealthModule } from './modules/health/health.module';
import { UnitsModule } from './modules/units/units.module';
import { ModelsModule } from './modules/models/models.module';
import { MaintenanceModule } from './modules/maintenance/maintenance.module';
import { RentalsModule } from './modules/rentals/rentals.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [
    AppConfigModule,
    PrismaModule,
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
