import 'reflect-metadata';
import { ConflictException } from '@nestjs/common';
import { AuthAccountProvisionerImpl } from './auth-account-provisioner.impl';
import { AuthAccountAggregate } from '../../domain/aggregates/auth-account.aggregate';
import { Role } from '../../domain/value-objects/role.vo';

/**
 * Unit tests for the registration-time auth account provisioning
 * (Milestone 1 Step 3, FR-CC-02). Repositories/events are stubbed — the
 * provisioning rules (idempotency on linkedId, 409 on duplicate email,
 * hash-and-save on fresh registration) are plain application logic.
 */

function stubAccounts() {
  const byId = new Map<string, AuthAccountAggregate>();
  const byEmail = new Map<string, AuthAccountAggregate>();
  const byLinked = new Map<string, AuthAccountAggregate>();
  return {
    saved: [] as AuthAccountAggregate[],
    async findById(id: string) {
      return byId.get(id) ?? null;
    },
    async findByEmail(email: string) {
      return byEmail.get(email.toLowerCase()) ?? null;
    },
    async findByLinkedId(linkedId: string) {
      return byLinked.get(linkedId) ?? null;
    },
    async save(account: AuthAccountAggregate) {
      this.saved.push(account);
      byId.set(account.id, account);
      byEmail.set(account.email, account);
      byLinked.set(account.linkedId, account);
    },
  };
}

describe('AuthAccountProvisionerImpl (Step 3 provisioning)', () => {
  it('creates an active account with a bcrypt hash and publishes the event', async () => {
    const accounts = stubAccounts();
    const published: unknown[] = [];
    const provisioner = new AuthAccountProvisionerImpl(
      accounts as never,
      { publish: (e: unknown) => published.push(e) } as never,
    );

    await provisioner.provision({
      email: 'Donor@Example.TEST',
      password: 'donor-pass-123',
      role: Role.DONOR,
      linkedId: 'donor-1',
    });

    expect(accounts.saved).toHaveLength(1);
    const account = accounts.saved[0];
    expect(account.email).toBe('donor@example.test');
    expect(account.role).toBe(Role.DONOR);
    expect(account.linkedId).toBe('donor-1');
    expect(account.active).toBe(true);
    expect(account.passwordHash).not.toContain('donor-pass-123');
    expect(published).toHaveLength(1);
    expect((published[0] as { role: Role }).role).toBe(Role.DONOR);
  });

  it('is idempotent on linkedId — returns the existing account untouched', async () => {
    const accounts = stubAccounts();
    const provisioner = new AuthAccountProvisionerImpl(
      accounts as never,
      { publish: () => undefined } as never,
    );

    await provisioner.provision({
      email: 'a@b.test',
      password: 'password-123',
      role: Role.RECIPIENT,
      linkedId: 'r-1',
    });
    const second = await provisioner.provision({
      email: 'a@b.test',
      password: 'password-123',
      role: Role.RECIPIENT,
      linkedId: 'r-1',
    });

    expect(accounts.saved).toHaveLength(1);
    expect(second.linkedId).toBe('r-1');
  });

  it('rejects a duplicate email across different linked records with 409', async () => {
    const accounts = stubAccounts();
    const provisioner = new AuthAccountProvisionerImpl(
      accounts as never,
      { publish: () => undefined } as never,
    );

    await provisioner.provision({
      email: 'same@b.test',
      password: 'password-123',
      role: Role.DONOR,
      linkedId: 'd-1',
    });

    await expect(
      provisioner.provision({
        email: 'SAME@b.test',
        password: 'password-456',
        role: Role.RECIPIENT,
        linkedId: 'r-9',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(accounts.saved).toHaveLength(1);
  });
});
