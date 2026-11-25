import { z } from 'zod';

// Env values are strings; "false"/"0" must not be truthy as with z.coerce.boolean().
const booleanString = z
  .enum(['true', 'false', '1', '0'])
  .default('false')
  .transform((v) => v === 'true' || v === '1');

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    DATABASE_URL: z.string().min(1),
    JWT_ACCESS_SECRET: z.string().min(32),
    JWT_ACCESS_EXPIRES_IN: z.string().min(1),
    JWT_REFRESH_SECRET: z.string().min(32),
    JWT_REFRESH_EXPIRES_IN: z.string().min(1),
    CORS_ORIGIN: z.string().min(1),
    TRUST_PROXY: booleanString,
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    // Shared secret of the simulated storefront (X-Api-Key).
    WEB_CHANNEL_API_KEY: z.string().min(32),
    DEMO_MODE: booleanString,
    DEMO_RESET_TOKEN: z.string().min(1).optional(),
  })
  .refine((env) => !env.DEMO_MODE || env.DEMO_RESET_TOKEN !== undefined, {
    path: ['DEMO_RESET_TOKEN'],
    message: 'DEMO_RESET_TOKEN is required when DEMO_MODE=true',
  });

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  // Blank values (e.g. "VAR=" in .env) count as missing.
  const cleaned = Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== ''));
  const result = envSchema.safeParse(cleaned);
  if (!result.success) {
    const lines = result.error.issues.map(
      (i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`,
    );
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  return result.data;
}
