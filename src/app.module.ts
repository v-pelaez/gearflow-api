import { Module } from '@nestjs/common';
import { AppConfigModule } from './config/config.module';
import { AuditModule } from './modules/audit/audit.module';
import { HealthModule } from './modules/health/health.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({ imports: [AppConfigModule, PrismaModule, HealthModule, AuditModule] })
export class AppModule {}
