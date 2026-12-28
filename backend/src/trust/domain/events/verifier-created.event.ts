/**
 * Step 4 (placeholder object-event fix): VerifierAggregate.create()
 * previously returned a bare `{ type: 'verifier.created' }` literal.
 * This is now a real DomainEvent-style class like the other trust
 * events (DisputeOpenedEvent, VerificationCompletedEvent).
 */
export class VerifierCreatedEvent {
  constructor(
    public readonly verifierId: string,
    public readonly name: string,
    public readonly role: string,
  ) {}
}
