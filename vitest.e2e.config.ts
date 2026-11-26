import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// Same SWC transform as the unit config (see there for why); only the test selection differs.
// E2E files share one real PostgreSQL database, so they must run one at a time.
export default defineConfig({
  plugins: [
    swc.vite({
      jsc: {
        target: 'es2024',
        parser: { syntax: 'typescript', decorators: true },
        transform: { legacyDecorator: true, decoratorMetadata: true },
      },
    }),
  ],
  test: {
    globals: true,
    environment: 'node',
    include: ['test/**/*.e2e-spec.ts'],
    globalSetup: ['./test/global-setup.ts'],
    setupFiles: ['./test/setup-env.ts'],
    fileParallelism: false,
    // Hooks boot a whole Nest app against the database.
    hookTimeout: 30_000,
    testTimeout: 30_000,
  },
});
