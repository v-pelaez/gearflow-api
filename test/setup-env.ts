// Runs before each e2e file: point the app at the test database, never at a dev one.
process.env['NODE_ENV'] = 'test';
process.env['DATABASE_URL'] =
  process.env['TEST_DATABASE_URL'] ?? 'postgresql://gearflow:gearflow@localhost:5433/gearflow_test';
process.env['JWT_ACCESS_SECRET'] ??= 'test-access-secret-at-least-32-characters';
process.env['JWT_ACCESS_EXPIRES_IN'] ??= '15m';
process.env['JWT_REFRESH_SECRET'] ??= 'test-refresh-secret-at-least-32-characters';
process.env['JWT_REFRESH_EXPIRES_IN'] ??= '7d';
process.env['WEB_CHANNEL_API_KEY'] ??= 'test-web-channel-api-key-at-least-32-chars';
process.env['LOG_LEVEL'] ??= 'silent';
process.env['CORS_ORIGIN'] ??= 'http://localhost:5173';
process.env['GIT_COMMIT'] = 'test-commit';
