import { isIP } from 'node:net';
import { z } from 'zod';

// Env values are strings; "false"/"0" must not be truthy as with z.coerce.boolean().
const booleanString = z
  .enum(['true', 'false', '1', '0'])
  .default('false')
  .transform((v) => v === 'true' || v === '1');

const ORIGIN_PATTERN = /^[a-z][a-z0-9+.-]*:\/\/[^\s/?#]+$/i;

// ^a|b$ means (^a)|(b$): each branch has only one anchor, so it still accepts look-alikes such as
// https://a.example.com.attacker.io. A top-level alternation must be wrapped in a group: ^(?:a|b)$.
function hasTopLevelAlternation(source: string): boolean {
  let depth = 0;
  let inClass = false;
  for (let i = 0; i < source.length; i++) {
    const c = source.charAt(i);
    if (c === '\\') i++;
    else if (inClass) inClass = c !== ']';
    else if (c === '[') inClass = true;
    else if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === '|' && depth === 0) return true;
  }
  return false;
}

// An unanchored regex such as /example\.com/ also matches https://example.com.attacker.io.
const corsOrigin = z.string().transform((raw, ctx): (string | RegExp)[] => {
  const entries = raw.split(',').map((e) => e.trim());
  const origins: (string | RegExp)[] = [];
  for (const entry of entries) {
    if (entry.length > 2 && entry.startsWith('/') && entry.endsWith('/')) {
      const source = entry.slice(1, -1);
      if (!source.startsWith('^') || !source.endsWith('$')) {
        ctx.addIssue({
          code: 'custom',
          message: `unanchored pattern ${entry}: it must start with ^ and end with $, otherwise it also accepts look-alike origins such as https://example.com.attacker.io`,
        });
        continue;
      }
      if (hasTopLevelAlternation(source)) {
        ctx.addIssue({
          code: 'custom',
          message: `pattern ${entry} has a top-level "|": ^a|b$ anchors each branch separately and still accepts look-alike origins; wrap the alternatives in a group, e.g. /^(?:a|b)$/`,
        });
        continue;
      }
      try {
        origins.push(new RegExp(source));
      } catch {
        ctx.addIssue({ code: 'custom', message: `invalid regular expression ${entry}` });
      }
    } else if (ORIGIN_PATTERN.test(entry)) {
      origins.push(entry);
    } else {
      ctx.addIssue({
        code: 'custom',
        message: `"${entry}" is not a valid origin (expected scheme://host[:port] or a /^...$/ pattern)`,
      });
    }
  }
  return origins;
});

const TRUST_PROXY_PRESETS = new Set(['loopback', 'linklocal', 'uniquelocal']);

function isTrustProxyEntry(entry: string): boolean {
  if (TRUST_PROXY_PRESETS.has(entry)) return true;
  const [address = '', prefix, ...extra] = entry.split('/');
  const version = isIP(address);
  if (version === 0 || extra.length > 0) return false;
  if (prefix === undefined) return true;
  return /^\d+$/.test(prefix) && Number(prefix) <= (version === 4 ? 32 : 128);
}

const trustProxy = z
  .string()
  .default('false')
  .transform((raw, ctx): false | number | string[] => {
    const value = raw.trim();
    if (value === 'false') return false;
    if (value === 'true') {
      ctx.addIssue({
        code: 'custom',
        message:
          'true trusts any client-supplied X-Forwarded-For and lets clients bypass the rate limit; use a hop count such as 1, or a list of proxy addresses/subnets',
      });
      return z.NEVER;
    }
    if (/^\d+$/.test(value)) return Number(value);
    const entries = value.split(',').map((e) => e.trim());
    const invalid = entries.find((e) => !isTrustProxyEntry(e));
    if (invalid !== undefined) {
      ctx.addIssue({
        code: 'custom',
        message: `"${invalid}" is not valid: use false, a hop count, or a comma list of IPs, CIDR subnets, loopback, linklocal or uniquelocal`,
      });
      return z.NEVER;
    }
    return entries;
  });

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    DATABASE_URL: z.string().min(1),
    JWT_ACCESS_SECRET: z.string().min(32),
    JWT_ACCESS_EXPIRES_IN: z.string().min(1).default('15m'),
    JWT_REFRESH_SECRET: z.string().min(32),
    JWT_REFRESH_EXPIRES_IN: z.string().min(1).default('7d'),
    CORS_ORIGIN: corsOrigin,
    TRUST_PROXY: trustProxy,
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    // Shared secret of the simulated storefront (X-Api-Key).
    WEB_CHANNEL_API_KEY: z.string().min(32),
    // Set by the image build (build arg). Optional so local runs and tests work without it, and never empty
    // so the health body always carries a value.
    GIT_COMMIT: z
      .string()
      .trim()
      .default('unknown')
      .transform((v) => (v === '' ? 'unknown' : v)),
    DEMO_MODE: booleanString,
    DEMO_RESET_TOKEN: z.string().min(1).optional(),
    // Optional: analytics stays off until the site has been registered in Umami.
    UMAMI_WEBSITE_ID: z.uuid().optional(),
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
