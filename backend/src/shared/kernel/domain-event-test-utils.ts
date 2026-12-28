/**
 * DomainEventTestUtils — small assertion helper for the §7.1 testing rule
 * ("Use DomainEventTestUtils or similar to assert emitted events").
 *
 * The persisted aggregates in this codebase do NOT extend the shared
 * AggregateRoot; each rich behaviour method returns a tuple of
 * (aggregate, emittedEvent), e.g. `const [listing, event] =
 * listing.claim(id)`. Tests therefore assert on those returned events
 * rather than mocking the NestJS EventBus.
 */

/** Assert `event` is an instance of the domain event class; return it typed. */
export function expectEvent<T>(
  event: unknown,
  EventType: new (...args: never[]) => T,
): T {
  expect(event).toBeInstanceOf(EventType);
  return event as T;
}

/**
 * Asserts a placeholder object-event of the legacy shape (type tag +
 * payload). Step 4 removed the last in-repo placeholders
 * (verifier.created / impact.recorded are now real event classes);
 * retained for regression tests should a factory ever regress to a
 * literal.
 */
export function expectObjectEvent<T extends Record<string, unknown>>(
  event: unknown,
  type: string,
): T {
  expect(typeof event).toBe('object');
  expect(event).not.toBeNull();
  expect((event as T).type).toBe(type);
  return event as T;
}

/**
 * Assert a void behaviour method emitted nothing (transitions that are
 * event-less by decision — see docs/STEP4-DOMAIN-GAPS-REPORT.md §5:
 * Donor.verify/suspend and DistributionRun.cancel remain event-less in
 * the demo scope; all FoodListing transitions now emit).
 */
export function expectNoEventEmitted(result: unknown): void {
  expect(result).toBeUndefined();
}
