/** Applies migrations to the test database once before the e2e run. */
const { execSync } = require('node:child_process');

module.exports = async () => {
  const url =
    process.env.TEST_DATABASE_URL ?? 'postgresql://gearflow:gearflow@localhost:5433/gearflow_test';
  execSync('npx prisma migrate deploy', {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: url },
  });
};
