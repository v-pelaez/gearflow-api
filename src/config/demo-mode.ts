/**
 * Read at module-definition time, before Nest builds the config provider, because the demo module
 * is imported conditionally. Same truthy values as the DEMO_MODE entry in the env schema.
 */
export function isDemoModeEnabled(): boolean {
  const raw = process.env['DEMO_MODE'];
  return raw === 'true' || raw === '1';
}
