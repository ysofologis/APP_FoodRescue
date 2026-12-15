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
 * For placeholder object-events some factories still return
 * (e.g. `{ type: 'verifier.created' }` — Step 4 gap: no event class):
 * asserts the type tag and returns the payload for field checks.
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
 * event-less today; several are documented Step 4 gaps).
 */
export function expectNoEventEmitted(result: unknown): void {
  expect(result).toBeUndefined();
}
