/**
 * Stable identifier for the platform verifier used by the seeded
 * administrator account.
 *
 * The verifier and auth account live in different bounded contexts, so
 * both bootstraps agree on this ID without importing one another.
 */
export const SYSTEM_VERIFIER_ID = '00000000-0000-4000-8000-000000000001';
