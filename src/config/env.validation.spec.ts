import { validateEnv } from './env.validation';

const valid: Record<string, string> = {
  NODE_ENV: 'test',
  PORT: '3000',
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  JWT_ACCESS_SECRET: 'a'.repeat(32),
  JWT_ACCESS_EXPIRES_IN: '15m',
  JWT_REFRESH_SECRET: 'b'.repeat(32),
  JWT_REFRESH_EXPIRES_IN: '7d',
  CORS_ORIGIN: 'http://localhost:5173',
  WEB_CHANNEL_API_KEY: 'k'.repeat(32),
};

describe('validateEnv', () => {
  it('parses a valid environment and applies defaults', () => {
    const env = validateEnv(valid);
    expect(env.PORT).toBe(3000);
    expect(env.TRUST_PROXY).toBe(false);
    expect(env.DEMO_MODE).toBe(false);
    expect(env.LOG_LEVEL).toBe('info');
    expect(env.GIT_COMMIT).toBe('unknown');
  });

  it('defaults the JWT expiry times when they are missing', () => {
    const rest = { ...valid };
    delete rest['JWT_ACCESS_EXPIRES_IN'];
    delete rest['JWT_REFRESH_EXPIRES_IN'];
    const env = validateEnv(rest);
    expect(env.JWT_ACCESS_EXPIRES_IN).toBe('15m');
    expect(env.JWT_REFRESH_EXPIRES_IN).toBe('7d');
  });

  it('keeps explicit JWT expiry times', () => {
    const env = validateEnv({
      ...valid,
      JWT_ACCESS_EXPIRES_IN: '5m',
      JWT_REFRESH_EXPIRES_IN: '30d',
    });
    expect(env.JWT_ACCESS_EXPIRES_IN).toBe('5m');
    expect(env.JWT_REFRESH_EXPIRES_IN).toBe('30d');
  });

  it('trims GIT_COMMIT and falls back to unknown when it is blank', () => {
    expect(validateEnv({ ...valid, GIT_COMMIT: ' abc123 ' }).GIT_COMMIT).toBe('abc123');
    expect(validateEnv({ ...valid, GIT_COMMIT: '   ' }).GIT_COMMIT).toBe('unknown');
  });

  it('throws naming WEB_CHANNEL_API_KEY when it is missing', () => {
    const rest = { ...valid };
    delete rest['WEB_CHANNEL_API_KEY'];
    expect(() => validateEnv(rest)).toThrow('WEB_CHANNEL_API_KEY');
  });

  it('throws naming WEB_CHANNEL_API_KEY when it is shorter than 32 chars', () => {
    expect(() => validateEnv({ ...valid, WEB_CHANNEL_API_KEY: 'short' })).toThrow(
      'WEB_CHANNEL_API_KEY',
    );
  });

  it('accepts a valid LOG_LEVEL', () => {
    expect(validateEnv({ ...valid, LOG_LEVEL: 'silent' }).LOG_LEVEL).toBe('silent');
  });

  it('throws naming LOG_LEVEL when it is invalid', () => {
    expect(() => validateEnv({ ...valid, LOG_LEVEL: 'loud' })).toThrow('LOG_LEVEL');
  });

  const defaulted = ['NODE_ENV', 'PORT', 'JWT_ACCESS_EXPIRES_IN', 'JWT_REFRESH_EXPIRES_IN'];

  it.each(Object.keys(valid).filter((k) => !defaulted.includes(k)))(
    'throws naming %s when it is missing',
    (name) => {
      const { [name]: _removed, ...rest } = valid;
      void _removed;
      expect(() => validateEnv(rest)).toThrow(name);
    },
  );

  it('rejects secrets shorter than 32 chars', () => {
    expect(() => validateEnv({ ...valid, JWT_ACCESS_SECRET: 'short' })).toThrow(
      'JWT_ACCESS_SECRET',
    );
  });

  it('requires DEMO_RESET_TOKEN when DEMO_MODE=true', () => {
    expect(() => validateEnv({ ...valid, DEMO_MODE: 'true' })).toThrow('DEMO_RESET_TOKEN');
    expect(validateEnv({ ...valid, DEMO_MODE: 'true', DEMO_RESET_TOKEN: 'x' }).DEMO_MODE).toBe(
      true,
    );
  });

  describe('UMAMI_WEBSITE_ID', () => {
    const id = '00000000-0000-4000-8000-000000000000';

    it('accepts a UUID', () => {
      expect(validateEnv({ ...valid, UMAMI_WEBSITE_ID: id }).UMAMI_WEBSITE_ID).toBe(id);
    });

    it('is off when unset or empty', () => {
      expect(validateEnv(valid).UMAMI_WEBSITE_ID).toBeUndefined();
      expect(validateEnv({ ...valid, UMAMI_WEBSITE_ID: '' }).UMAMI_WEBSITE_ID).toBeUndefined();
    });

    it.each(['not-a-uuid', '   ', `${id}"><script>`])('rejects %j naming the variable', (value) => {
      expect(() => validateEnv({ ...valid, UMAMI_WEBSITE_ID: value })).toThrow('UMAMI_WEBSITE_ID');
    });
  });

  describe('CORS_ORIGIN', () => {
    const cors = (value: string) => validateEnv({ ...valid, CORS_ORIGIN: value }).CORS_ORIGIN;

    it('parses trimmed exact origins and anchored patterns', () => {
      const origins = cors(
        String.raw` http://localhost:5173 , /^https:\/\/pr-\d+\.app\.example\.com$/ `,
      );
      expect(origins[0]).toBe('http://localhost:5173');
      const pattern = origins[1] as RegExp;
      expect(pattern).toBeInstanceOf(RegExp);
      expect(pattern.test('https://pr-12.app.example.com')).toBe(true);
      expect(pattern.test('https://pr-12.app.example.com.attacker.io')).toBe(false);
    });

    it.each([String.raw`/example\.com/`, String.raw`/^example\.com/`, String.raw`/example\.com$/`])(
      'rejects the unanchored pattern %s naming CORS_ORIGIN',
      (value) => {
        expect(() => cors(value)).toThrow(/CORS_ORIGIN.*unanchored/);
      },
    );

    it('rejects a top-level alternation, which anchors each branch separately', () => {
      expect(() =>
        cors(String.raw`/^https:\/\/a\.example\.com|https:\/\/b\.example\.com$/`),
      ).toThrow(/CORS_ORIGIN.*top-level/);
    });

    it('accepts an alternation wrapped in a group and ignores | inside classes and escapes', () => {
      const [wrapped, classy, escaped] = cors(
        [
          String.raw`/^https:\/\/(?:a|b)\.example\.com$/`,
          String.raw`/^https:\/\/[|x]\.example\.com$/`,
          String.raw`/^https:\/\/a\|b\.example\.com$/`,
        ].join(','),
      );
      expect(wrapped).toBeInstanceOf(RegExp);
      expect(classy).toBeInstanceOf(RegExp);
      expect(escaped).toBeInstanceOf(RegExp);
    });

    it.each(['*', 'localhost:5173', 'not an origin'])('rejects the invalid origin %s', (value) => {
      expect(() => cors(value)).toThrow('CORS_ORIGIN');
    });
  });

  describe('TRUST_PROXY', () => {
    const proxy = (value: string) => validateEnv({ ...valid, TRUST_PROXY: value }).TRUST_PROXY;

    it('accepts false, a hop count and a list of addresses, subnets and presets', () => {
      expect(proxy('false')).toBe(false);
      expect(proxy('0')).toBe(0);
      expect(proxy('1')).toBe(1);
      expect(proxy('loopback, 10.0.0.0/8,::1,fd00::/8')).toEqual([
        'loopback',
        '10.0.0.0/8',
        '::1',
        'fd00::/8',
      ]);
    });

    it('rejects true with an explanation', () => {
      expect(() => proxy('true')).toThrow(/TRUST_PROXY.*bypass the rate limit.*hop count/);
    });

    it.each(['yes', '-1', '10.0.0.0/33', '10.0.0.1/8/8', 'loopback,nope'])(
      'rejects %s',
      (value) => {
        expect(() => proxy(value)).toThrow('TRUST_PROXY');
      },
    );
  });
});
