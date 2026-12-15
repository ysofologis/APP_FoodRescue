import { Quantity } from './quantity.vo';
import { Organization } from './organization.vo';
import { FoodCategory } from './food-category.vo';
import { Condition } from './condition.vo';
import { StorageRequirement } from './storage-requirement.vo';
import { DonorStatus } from './donor-status.vo';

/**
 * Unit tests for donor-context value objects.
 * Value objects must be immutable and self-validating (§7.1).
 */

describe('Quantity (value object)', () => {
  it('constructs with a positive numeric value and non-empty unit', () => {
    const q = new Quantity(2.5, 'kg');
    expect(q.value).toBe(2.5);
    expect(q.unit).toBe('kg');
  });

  it.each([0, -1, -0.5])('rejects non-positive value %p', (value) => {
    expect(() => new Quantity(value, 'kg')).toThrow(
      'Quantity must be greater than zero',
    );
  });

  it.each(['', '   '])('rejects blank unit %p', (unit) => {
    expect(() => new Quantity(1, unit)).toThrow('Unit must not be empty');
  });

  it('documents laxness: NaN slips past the `value <= 0` guard (finding, not an invariant we bless)', () => {
    // NaN <= 0 evaluates false, so construction currently succeeds. Recorded
    // as a minor domain-laxness finding for the owner; not a Step 4 defect.
    expect(() => new Quantity(NaN, 'kg')).not.toThrow();
  });
});

describe('Organization (value object)', () => {
  it('constructs with name/type and defaults verified=false', () => {
    const org = new Organization('Shelter A', 'SHELTER');
    expect(org.name).toBe('Shelter A');
    expect(org.type).toBe('SHELTER');
    expect(org.verified).toBe(false);
  });

  it('accepts an explicit verified flag', () => {
    const org = new Organization('Bank B', 'FOOD_BANK', true);
    expect(org.verified).toBe(true);
  });

  it.each(['', '   '])('rejects blank name %p', (name) => {
    expect(() => new Organization(name, 'SHELTER')).toThrow(
      'Organization name must not be empty',
    );
  });

  it.each(['', '   '])('rejects blank type %p', (type) => {
    expect(() => new Organization('Shelter A', type)).toThrow(
      'Organization type must not be empty',
    );
  });
});

describe('FoodCategory (enum VO)', () => {
  it('exposes the agreed category vocabulary', () => {
    expect(Object.values(FoodCategory)).toEqual([
      'FRUITS',
      'VEGETABLES',
      'DAIRY',
      'BAKERY',
      'MEAT',
      'FISH',
      'CANNED_GOODS',
      'DRY_GOODS',
      'FROZEN',
      'BEVERAGES',
      'SNACKS',
      'OTHER',
    ]);
  });

  it('members are their own string values (persistable as-is)', () => {
    expect(FoodCategory.DAIRY).toBe('DAIRY');
    expect((FoodCategory as Record<string, string>)['NOPE']).toBeUndefined();
  });
});

describe('Condition (enum VO)', () => {
  it('exposes the food-safety condition vocabulary', () => {
    expect(Object.values(Condition)).toEqual([
      'FRESH',
      'FROZEN',
      'AMBER',
      'NEAR_EXPIRY',
      'OPENED',
    ]);
  });
});

describe('StorageRequirement (enum VO)', () => {
  it('exposes cold-chain storage classes (BR-04)', () => {
    expect(Object.values(StorageRequirement)).toEqual([
      'AMBIENT',
      'REFRIGERATED',
      'FROZEN',
    ]);
  });
});

describe('DonorStatus (enum VO)', () => {
  it('exposes the donor lifecycle states', () => {
    expect(Object.values(DonorStatus)).toEqual([
      'PENDING',
      'VERIFIED',
      'SUSPENDED',
    ]);
  });
});
