import { RecipientValidationService } from './recipient-validation.service';
import { RecipientStatus } from '../value-objects/recipient-status.vo';

/**
 * Unit tests for recipient-context domain service + status VO.
 * (USER-TASK FR-RM-01, FR-CC / BR-03 verification vocabulary.)
 */

describe('RecipientValidationService.validateRegistration()', () => {
  it('accepts a valid registration', () => {
    expect(() =>
      RecipientValidationService.validateRegistration(
        'Hope Shelter',
        'SHELTER',
        'a@b.test',
      ),
    ).not.toThrow();
  });

  it.each([undefined, null, '', ' A'])('rejects invalid name %p', (name) => {
    expect(() =>
      RecipientValidationService.validateRegistration(
        name as string,
        'SHELTER',
        'a@b.test',
      ),
    ).toThrow('Organization name must be at least 2 characters');
  });

  it.each([undefined, null, '', '  '])('rejects blank orgType %p', (orgType) => {
    expect(() =>
      RecipientValidationService.validateRegistration(
        'Hope',
        orgType as string,
        'a@b.test',
      ),
    ).toThrow('Organization type must not be empty');
  });

  it.each([undefined, null, '', 'no-at'])('rejects invalid email %p', (email) => {
    expect(() =>
      RecipientValidationService.validateRegistration('Hope', 'SHELTER', email as string),
    ).toThrow('Valid contact email is required');
  });
});

describe('RecipientStatus (value object enum)', () => {
  it('exposes the recipient lifecycle states', () => {
    expect(Object.values(RecipientStatus)).toEqual([
      'PENDING',
      'VERIFIED',
      'SUSPENDED',
    ]);
  });
});
