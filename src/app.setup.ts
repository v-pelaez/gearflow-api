import { INestApplication, ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { AppConfigService } from './config/app-config.service';

/** Shared by main.ts and the e2e harness so tests exercise the production setup. */
export function configureApp(app: NestExpressApplication): INestApplication {
  const config = app.get(AppConfigService);

  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  app.use(helmet());
  app.enableCors({
    origin: config
      .get('CORS_ORIGIN')
      .split(',')
      .map((o) => o.trim()),
  });
  app.set('trust proxy', config.get('TRUST_PROXY'));

  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder().setTitle('GearFlow API').setVersion('0.1.0').addBearerAuth().build(),
  );
  SwaggerModule.setup('api/docs', app, document);

  return app;
}
