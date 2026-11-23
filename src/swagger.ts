import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

export const SWAGGER_DESCRIPTION = `
B2B equipment-rental API with PostgreSQL-enforced anti double-booking.
Every endpoint lists the roles allowed to call it; authenticate with the **Authorize** button (Bearer access token).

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
`;

export function setupSwagger(app: INestApplication): void {
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('GearFlow API')
      .setDescription(SWAGGER_DESCRIPTION)
      .setVersion('0.1.0')
      .addBearerAuth()
      .build(),
  );
  SwaggerModule.setup('api/docs', app, document);
}
