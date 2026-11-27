// The Prisma 7 CLI does not load `.env` itself. A missing file is fine because
// CI and production inject real environment variables; any other error is a bug.
export function loadEnvFileIfPresent(): void {
  try {
    process.loadEnvFile();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
}
