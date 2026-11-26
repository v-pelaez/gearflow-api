import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// Vitest compiles with esbuild, which does not emit `emitDecoratorMetadata`; Nest dependency
// injection reads that metadata, so SWC does the TypeScript transform instead.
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
    include: ['src/**/*.spec.ts'],
  },
});
