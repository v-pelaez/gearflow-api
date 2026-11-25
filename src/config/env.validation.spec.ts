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

  it.each(Object.keys(valid).filter((k) => k !== 'NODE_ENV' && k !== 'PORT'))(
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
});
