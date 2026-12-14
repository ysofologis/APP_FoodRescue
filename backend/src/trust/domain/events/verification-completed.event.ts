export class VerificationCompletedEvent {
  constructor(
    public readonly verifierId: string,
    public readonly organizationId: string,
    public readonly organizationType: 'DONOR' | 'RECIPIENT',
    public readonly verified: boolean,
    public readonly notes?: string,
  ) {}
}
