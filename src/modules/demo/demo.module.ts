import { join } from 'node:path';
import { DynamicModule, Module, NestModule } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { isDemoModeEnabled } from '../../config/demo-mode';
import { DemoController } from './demo.controller';
import { DemoService } from './demo.service';

@Module({})
export class DemoModule implements NestModule {
  constructor(private readonly adapterHost: HttpAdapterHost) {}

  /** The only place the demo is switched on or off: AppModule imports this unconditionally. */
  static register(): DynamicModule {
    if (!isDemoModeEnabled()) return { module: DemoModule };
    return {
      module: DemoModule,
      controllers: [DemoController],
      providers: [DemoService],
    };
  }

  configure(): void {
    if (!isDemoModeEnabled()) return;
    // Mounted on the Express instance instead of MiddlewareConsumer because the consumer would prepend
    // the global prefix and version, and the page lives at /demo. Module middleware runs after the
    // helmet call in configureApp, so the page keeps the strict default CSP.
    const app = this.adapterHost.httpAdapter.getInstance<express.Express>();
    const demoDir = join(__dirname, '..', '..', '..', 'public', 'demo');
    // express.static does not answer a bare /demo without redirecting, so the page gets its own
    // handler and its HTML uses absolute /demo/... URLs.
    app.use('/demo', (req: Request, res: Response, next: NextFunction) => {
      if (req.originalUrl.split('?')[0] !== '/demo') return next();
      res.sendFile(join(demoDir, 'index.html'));
    });
    app.use('/demo', express.static(demoDir, { redirect: false }));
  }
}
