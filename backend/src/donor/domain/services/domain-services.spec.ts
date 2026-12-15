import { DonorValidationService } from './donor-validation.service';
import { ListingValidationService } from './listing-validation.service';

/**
 * Unit tests for donor-context domain services (USER-TASK FR-DM-01/02).
 *
 * Note: DonorValidationService.validateListing and ListingValidationService
 * .validateListing are duplicate implementations of the same rule set; both
 * are tested to lock current behaviour (consolidation is a Step 4/6 cleanup).
 */

const HOUR = 3_600_000;
const hoursFromNow = (h: number): Date => new Date(Date.now() + h * HOUR);

describe('DonorValidationService', () => {
  describe('validateOnboarding()', () => {
    it.each(['Alpha', 'A2'])('accepts valid name+email (%p)', (name) => {
      expect(() =>
        DonorValidationService.validateOnboarding(name, 'a@b.test'),
      ).not.toThrow();
    });

    it.each([undefined, null, '', '  A'])(
      'rejects invalid/short name %p',
      (name) => {
        expect(() =>
          DonorValidationService.validateOnboarding(
            name as string,
            'a@b.test',
          ),
        ).toThrow('Organization name must be at least 2 characters');
      },
    );

    it.each([undefined, null, '', 'no-at-sign'])(
      'rejects invalid email %p',
      (contactEmail) => {
        expect(() =>
          DonorValidationService.validateOnboarding(
            'Alpha',
            contactEmail as string,
          ),
        ).toThrow('Valid contact email is required');
      },
    );
  });

  describe('validateListing()', () => {
    it('accepts a future, ordered pickup window and a 3+ char title', () => {
      expect(() =>
        DonorValidationService.validateListing(
          'Bread surplus',
          hoursFromNow(1),
          hoursFromNow(3),
        ),
      ).not.toThrow();
    });

    it('rejects a short title', () => {
      expect(() =>
        DonorValidationService.validateListing(
          'ab',
          hoursFromNow(1),
          hoursFromNow(3),
        ),
      ).toThrow('Listing title must be at least 3 characters');
    });

    it('rejects an inverted or zero-length window', () => {
      const start = hoursFromNow(2);
      expect(() =>
        DonorValidationService.validateListing('Good title', start, start),
      ).toThrow('Pickup window end must be after start');
      expect(() =>
        DonorValidationService.validateListing(
          'Good title',
          start,
          hoursFromNow(1),
        ),
      ).toThrow('Pickup window end must be after start');
    });

    it('rejects a window starting in the past or now', () => {
      expect(() =>
        DonorValidationService.validateListing(
          'Good title',
          hoursFromNow(-1),
          hoursFromNow(3),
        ),
      ).toThrow('Pickup window must start in the future');
      // boundary: start exactly now is not strictly in the future
      expect(() =>
        DonorValidationService.validateListing(
          'Good title',
          new Date(),
          hoursFromNow(3),
        ),
      ).toThrow('Pickup window must start in the future');
    });
  });
});

describe('ListingValidationService (duplicate listing rules)', () => {
  it('behaves identically to DonorValidationService.validateListing', () => {
    expect(() =>
      ListingValidationService.validateListing(
        'Ok title',
        hoursFromNow(1),
        hoursFromNow(2),
      ),
    ).not.toThrow();
    expect(() =>
      ListingValidationService.validateListing(
        'ab',
        hoursFromNow(1),
        hoursFromNow(2),
      ),
    ).toThrow('Listing title must be at least 3 characters');
    expect(() =>
      ListingValidationService.validateListing(
        'Ok title',
        hoursFromNow(-2),
        hoursFromNow(2),
      ),
    ).toThrow('Pickup window must start in the future');
    const start = hoursFromNow(1);
    expect(() =>
      ListingValidationService.validateListing('Ok title', start, start),
    ).toThrow('Pickup window end must be after start');
  });
});
