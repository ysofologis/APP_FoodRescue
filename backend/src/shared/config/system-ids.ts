/**
 * Stable identifier for the platform verifier used by the seeded
 * administrator account.
 *
 * The verifier and auth account live in different bounded contexts, so
 * both bootstraps agree on this ID without importing one another.
 */
export const SYSTEM_VERIFIER_ID = '00000000-0000-4000-8000-000000000001';

/**
 * Stable identifier for the demo driver account seeded by AuthBootstrap.
 * Distribution runs reference drivers by free UUIDs; the seeded account
 * links to this id so the two-sided confirmation flow can be exercised
 * with a legitimate DRIVER token in dev/E2E.
 */
export const SYSTEM_DEMO_DRIVER_ID = '00000000-0000-4000-8000-000000000002';
