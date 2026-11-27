import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { apiReference } from '@scalar/nestjs-api-reference';
import type { Request, Response } from 'express';
import helmet from 'helmet';
import metadata from './metadata';

export const SWAGGER_DESCRIPTION = `
B2B equipment-rental API with PostgreSQL-enforced anti double-booking.
Every endpoint lists the roles allowed to call it; authenticate in the **Authentication** panel (Bearer access token, preselected).

## Demo credentials

Password for every user: \`GearFlowDemo2026!\`

| Role | Email | Can do |
| --- | --- | --- |
| ADMIN | \`admin@gearflow.demo\` | Everything, including audit logs |
| MANAGER | \`manager@gearflow.demo\` | Clients, catalog, units, create/confirm/cancel orders |
| WAREHOUSE | \`warehouse@gearflow.demo\` | Prepare, dispatch and return orders |
| TECHNICIAN | \`technician@gearflow.demo\` | Maintenance logs |

## Try the full flow in 5 steps

1. **Log in** as the manager with \`POST /auth/login\`, copy \`accessToken\` and click **Authorize**.
2. **Find units**: \`GET /units/availability?from=...&to=...\` and \`GET /clients\` to pick a client id and unit ids.
3. **Create and confirm an order** as the manager: \`POST /rentals\`, then \`PATCH /rentals/{id}/confirm\`.
4. **Warehouse flow**: log in as the warehouse user and call \`PATCH /rentals/{id}/prepare\`, \`/dispatch\`, then \`/return\` with a condition per unit.
   A returned unit that needs maintenance goes to \`IN_MAINTENANCE\`.
5. **Maintenance**: log in as the technician, \`GET /maintenance\`, then \`PATCH /maintenance/{id}/complete\`. The admin can review everything in \`GET /audit-logs\`.

### How to trigger a 409 (double booking)

Create two DRAFT orders with the **same unit** and overlapping dates, then confirm both.
The first confirmation succeeds; the second returns **409 Conflict** because the database exclusion constraint rejects the overlap.

### Swap a unit and try it live

- If a unit will not be ready (e.g. overrun maintenance), \`PATCH /rentals/{id}/items/{itemId}/swap\` with a \`unitId\` replaces it on a CONFIRMED order (same model, OPERATIONAL, free for the dates; MANAGER or ADMIN).
- The **/demo** playground (only when the server runs with \`DEMO_MODE=true\`) fires N parallel confirms at one unit so you can watch exactly one win.
`;

const DOCS_PATH = '/api/docs';
const BUNDLE_PATH = `${DOCS_PATH}/scalar.js`;

export async function setupSwagger(app: INestApplication): Promise<void> {
  // The plugin is a tsc transformer and never runs under Vitest + SWC, so its output is generated
  // (scripts/generate-swagger-metadata.ts) and loaded here: build, tests and production share one document.
  await SwaggerModule.loadPluginMetadata(metadata);
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('GearFlow API')
      .setDescription(SWAGGER_DESCRIPTION)
      .setVersion('0.1.0')
      .addBearerAuth()
      .addApiKey({ type: 'apiKey', in: 'header', name: 'X-Api-Key' }, 'api-key')
      .build(),
  );
  // Swagger UI is replaced by Scalar; only the raw JSON/YAML endpoints are kept from SwaggerModule.
  SwaggerModule.setup('api/docs', app, document, { ui: false, jsonDocumentUrl: 'api/docs-json' });

  // Self-hosted so the page needs no CDN and script-src can stay 'self'.
  const bundle = join(
    dirname(require.resolve('@scalar/api-reference')),
    'browser',
    'standalone.js',
  );

  // Scalar boots from an inline script, so this one route gets a per-request nonce on top of
  // helmet's default CSP; every other route keeps the unmodified global policy.
  const docsCsp = helmet.contentSecurityPolicy({
    directives: {
      ...helmet.contentSecurityPolicy.getDefaultDirectives(),
      'script-src': ["'self'", (_req, res) => `'nonce-${(res as Response).locals['nonce']}'`],
    },
  });

  const http = app.getHttpAdapter();
  http.get(BUNDLE_PATH, (_req: Request, res: Response) => {
    res.type('application/javascript').sendFile(bundle);
  });
  http.get(DOCS_PATH, (req: Request, res: Response) => {
    res.locals['nonce'] = randomBytes(16).toString('base64');
    docsCsp(req, res, () =>
      apiReference({
        content: document,
        cdn: BUNDLE_PATH,
        nonce: res.locals['nonce'] as string,
        pageTitle: 'GearFlow API',
        withDefaultFonts: false,
        authentication: { preferredSecurityScheme: 'bearer' },
      })(req, res),
    );
  });
}
