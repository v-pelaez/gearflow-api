import 'dotenv/config';
import { defineConfig } from 'prisma/config';

// Not routed through AppConfigService: the Prisma CLI runs outside Nest.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env['DATABASE_URL'] ?? '' },
});
