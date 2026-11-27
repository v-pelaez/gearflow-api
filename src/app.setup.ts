import { INestApplication, ValidationPipe, VersioningType } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { AppConfigService } from './config/app-config.service';
import { setupSwagger } from './swagger';

/** Shared by main.ts and the e2e harness so tests exercise the production setup. */
export async function configureApp(app: NestExpressApplication): Promise<INestApplication> {
  const config = app.get(AppConfigService);

  // URI versioning lets a v2 controller coexist with v1 without touching every route prefix.
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  app.use(helmet());
  app.enableCors({ origin: config.get('CORS_ORIGIN') });
  app.set('trust proxy', config.get('TRUST_PROXY'));

  await setupSwagger(app);

  return app;
}
