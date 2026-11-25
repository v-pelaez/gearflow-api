import { join } from 'node:path';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { AppConfigService } from './config/app-config.service';
import { isDemoModeEnabled } from './config/demo-mode';
import { setupSwagger } from './swagger';

/** Shared by main.ts and the e2e harness so tests exercise the production setup. */
export function configureApp(app: NestExpressApplication): INestApplication {
  const config = app.get(AppConfigService);

  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  app.use(helmet());
  if (isDemoModeEnabled()) {
    // After helmet so the page keeps the default strict CSP. Outside the api/v1 prefix. The static
    // middleware does not answer a bare /demo without redirecting, so the page gets its own route and
    // its HTML uses absolute /demo/... URLs.
    const demoDir = join(__dirname, '..', 'public', 'demo');
    app.use('/demo', (req: Request, res: Response, next: NextFunction) => {
      if (req.originalUrl.split('?')[0] !== '/demo') return next();
      res.sendFile(join(demoDir, 'index.html'));
    });
    app.useStaticAssets(demoDir, { prefix: '/demo', redirect: false });
  }
  app.enableCors({
    origin: config
      .get('CORS_ORIGIN')
      .split(',')
      .map((o) => o.trim()),
  });
  app.set('trust proxy', config.get('TRUST_PROXY'));

  setupSwagger(app);

  return app;
}
