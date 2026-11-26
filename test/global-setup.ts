/** Applies migrations to the test database once before the e2e run. */
import { execSync } from 'node:child_process';

export default function setup(): void {
  const url =
    process.env['TEST_DATABASE_URL'] ??
    'postgresql://gearflow:gearflow@localhost:5433/gearflow_test';
  execSync('npx prisma migrate deploy', {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: url },
  });
}
