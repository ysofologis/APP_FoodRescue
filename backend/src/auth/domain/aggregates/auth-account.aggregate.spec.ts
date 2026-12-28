import 'reflect-metadata';

import { AuthAccountAggregate } from './auth-account.aggregate';
import { Role, ROLE_VALUES } from '../value-objects/role.vo';

/**
 * Unit tests for the AuthAccount aggregate + Role VO (auth context) —
 * USER-TASK FR-CC-02.
 *
 * Covered:
 *  - create() validation: email shape, minimum password length (8),
 *    required linkedId; email lower-casing; bcrypt hashing (no plaintext
 *    stored); active=true on creation.
 *  - verifyPassword(): correct/wrong password, and hard rejection while
 *    deactivated even with the right password.
 *  - deactivate()/activate() flip availability.
 *  - seed() bypasses validation (documented dev-bootstrap behaviour).
 *
 * Uses bcrypt with cost 10 — a couple of hundred ms per hash, acceptable.
 */

const EMAIL = 'Donor.User@Example.TEST';
const PASSWORD = 'correct-horse-battery';

describe('AuthAccountAggregate (auth context)', () => {
  describe('create()', () => {
    it('activates a new account with a lower-cased email and a bcrypt hash', async () => {
      const account = await AuthAccountAggregate.create(
        EMAIL,
        PASSWORD,
        Role.DONOR,
        'donor-link-1',
      );

      expect(account.id).toMatch(/^[0-9a-f-]{36}$/i);
      expect(account.email).toBe('donor.user@example.test');
      expect(account.role).toBe(Role.DONOR);
      expect(account.linkedId).toBe('donor-link-1');
      expect(account.active).toBe(true);
      expect(account.createdAt).toBeInstanceOf(Date);
      // plaintext must never be stored
      expect(account.passwordHash).not.toContain(PASSWORD);
      expect(account.passwordHash).toMatch(/^\$2[aby]\$\d{2}\$/);
    });

    it.each([
      ['', 'Valid email is required'],
      ['no-at-sign', 'Valid email is required'],
    ])('rejects invalid email %p', async (email) => {
      await expect(
        AuthAccountAggregate.create(email, PASSWORD, Role.DONOR, 'l-1'),
      ).rejects.toThrow('Valid email is required');
    });

    it.each(['', 'short7!'])(
      'rejects passwords shorter than 8 chars (%p)',
      async (password) => {
        await expect(
          AuthAccountAggregate.create('a@b.test', password, Role.DONOR, 'l-1'),
        ).rejects.toThrow('Password must be at least 8 characters');
      },
    );

    it('rejects a missing linkedId', async () => {
      await expect(
        AuthAccountAggregate.create('a@b.test', PASSWORD, Role.RECIPIENT, ''),
      ).rejects.toThrow('linkedId is required');
    });
  });

  describe('verifyPassword()', () => {
    it('accepts the correct password', async () => {
      const account = await AuthAccountAggregate.create(
        'a@b.test',
        PASSWORD,
        Role.RECIPIENT,
        'r-1',
      );
      await expect(account.verifyPassword(PASSWORD)).resolves.toBe(true);
    });

    it('rejects a wrong password', async () => {
      const account = await AuthAccountAggregate.create(
        'a@b.test',
        PASSWORD,
        Role.RECIPIENT,
        'r-1',
      );
      await expect(account.verifyPassword('wrong-password')).resolves.toBe(
        false,
      );
    });
  });

  describe('deactivate()/activate()', () => {
    it('deactivation blocks password verification even when correct', async () => {
      const account = await AuthAccountAggregate.create(
        'a@b.test',
        PASSWORD,
        Role.VERIFIER,
        'v-1',
      );
      account.deactivate();
      expect(account.active).toBe(false);
      await expect(account.verifyPassword(PASSWORD)).resolves.toBe(false);
    });

    it('reactivation restores verification', async () => {
      const account = await AuthAccountAggregate.create(
        'a@b.test',
        PASSWORD,
        Role.VERIFIER,
        'v-1',
      );
      account.deactivate();
      account.activate();
      expect(account.active).toBe(true);
      await expect(account.verifyPassword(PASSWORD)).resolves.toBe(true);
    });
  });

  describe('seed()', () => {
    it('bypasses password-length validation for platform bootstrap', async () => {
      const account = await AuthAccountAggregate.seed(
        'ADMIN@foodrescue.local',
        'admin-pass-123',
        Role.ADMIN,
        'system-verifier',
      );
      expect(account.role).toBe(Role.ADMIN);
      expect(account.email).toBe('admin@foodrescue.local');
      expect(account.active).toBe(true);
    });
  });
});

describe('Role (value object)', () => {
  it('exposes the RBAC vocabulary (FR-CC-02)', () => {
    expect(ROLE_VALUES).toEqual(['DONOR', 'RECIPIENT', 'DRIVER', 'VERIFIER', 'ADMIN']);
    expect(Role.ADMIN).toBe('ADMIN');
  });
});
