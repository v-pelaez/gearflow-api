import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DynamicModule, Module, NestModule } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import express from 'express';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import helmet from 'helmet';
import { AppConfigService } from '../../config/app-config.service';
import { isDemoModeEnabled } from '../../config/demo-mode';
import { DemoController } from './demo.controller';
import { DemoService } from './demo.service';

const UMAMI_ORIGIN = 'https://stats.vpelaez.com';

// An allowlist instead of serving the whole directory: express.static would also hand out the raw
// index.html through spellings such as /demo/%69ndex.html, without the analytics tag or its CSP.
const PAGE_PATHS = new Set(['/', '/index.html']);
const ASSET_PATHS = new Set(['/app.js', '/styles.css']);

@Module({})
export class DemoModule implements NestModule {
  constructor(
    private readonly adapterHost: HttpAdapterHost,
    private readonly config: AppConfigService,
  ) {}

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
    // helmet call in configureApp, so the default CSP is already set and only analytics replaces it.
    const app = this.adapterHost.httpAdapter.getInstance<express.Express>();
    const demoDir = join(__dirname, '..', '..', '..', 'public', 'demo');
    const page = this.pageHandler(join(demoDir, 'index.html'));
    const assets = express.static(demoDir, { redirect: false });
    // express.static does not answer a bare /demo without redirecting, so the page gets its own
    // handler and its HTML uses absolute /demo/... URLs.
    app.use('/demo', (req: Request, res: Response, next: NextFunction) => {
      if (PAGE_PATHS.has(req.path)) return page(req, res, next);
      if (ASSET_PATHS.has(req.path)) return assets(req, res, next);
      next();
    });
  }

  // The production check alone does not exclude local Compose runs: set the id only on the public server.
  private pageHandler(file: string): RequestHandler {
    const websiteId = this.config.get('UMAMI_WEBSITE_ID');
    if (this.config.get('NODE_ENV') !== 'production' || !websiteId) {
      return (_req, res) => res.sendFile(file);
    }

    const tag = `<script defer src="${UMAMI_ORIGIN}/script.js" data-website-id="${websiteId}"></script>`;
    const html = readFileSync(file, 'utf8').replace('</head>', `  ${tag}\n  </head>`);
    // connect-src is not among helmet's defaults (it falls back to default-src), so it has to repeat
    // 'self' or the playground could no longer call the API.
    const csp = helmet.contentSecurityPolicy({
      directives: {
        ...helmet.contentSecurityPolicy.getDefaultDirectives(),
        'script-src': ["'self'", UMAMI_ORIGIN],
        'connect-src': ["'self'", UMAMI_ORIGIN],
      },
    });
    return (req, res) => csp(req, res, () => res.type('html').send(html));
  }
}
