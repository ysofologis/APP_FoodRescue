import 'reflect-metadata';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import {
  ClaimListingCommand,
  ClaimListingCommandHandler,
} from './claim-listing.command';
import { FoodListing } from '../../domain/aggregates/food-listing.aggregate';
import { FoodCategory } from '../../domain/value-objects/food-category.vo';
import { Condition } from '../../domain/value-objects/condition.vo';
import { StorageRequirement } from '../../domain/value-objects/storage-requirement.vo';
import { Quantity } from '../../domain/value-objects/quantity.vo';
import { RecipientLookup } from '../ports/recipient-lookup.port';

/**
 * Use-case level tests for verified-only claiming (Milestone 1 Step 3,
 * FR-RM-01 / BR-02 / BR-03). The requirement is explicit: the guard
 * alone is not acceptable — the claim use-case itself must refuse
 * unverified recipients and cross-recipient claims.
 */

function availableListing(): FoodListing {
  const [listing] = FoodListing.create(
    'Bread surplus',
    'donor-1',
    FoodCategory.BAKERY,
    new Quantity(10, 'kg'),
    Condition.FRESH,
    StorageRequirement.AMBIENT,
    new Date(Date.now() + 3_600_000),
    new Date(Date.now() + 4 * 3_600_000),
    'Athens depot',
  );
  return listing;
}

function stubListings(listing: FoodListing | null) {
  return {
    saved: [] as FoodListing[],
    async findById() {
      return listing;
    },
    async save(l: FoodListing) {
      this.saved.push(l);
    },
  };
}

function handler(
  listing: FoodListing | null,
  recipient: RecipientLookup | null,
) {
  const repo = stubListings(listing);
  const published: unknown[] = [];
  const h = new ClaimListingCommandHandler(
    repo as never,
    { publish: (e: unknown) => published.push(e) } as never,
    { async findById() { return recipient; } } as never,
  );
  return { handler: h, repo, published };
}

describe('ClaimListingCommandHandler — verified-only claim (Step 3)', () => {
  const verified = {
    id: 'r-1',
    name: 'Shelter',
    status: 'VERIFIED',
  } satisfies RecipientLookup;

  it('refuses an unverified (PENDING) recipient before touching the listing', async () => {
    const listing = availableListing();
    const { handler: h, repo, published } = handler(listing, {
      ...verified,
      status: 'PENDING',
    });

    await expect(
      h.execute(new ClaimListingCommand(listing.id, 'r-1')),
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(listing.status).toBe('AVAILABLE');
    expect(repo.saved).toHaveLength(0);
    expect(published).toHaveLength(0);
  });

  it('refuses a SUSPENDED recipient', async () => {
    const listing = availableListing();
    const { handler: h } = handler(listing, { ...verified, status: 'SUSPENDED' });
    await expect(
      h.execute(new ClaimListingCommand(listing.id, 'r-1')),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects an unknown recipient with 404', async () => {
    const listing = availableListing();
    const { handler: h } = handler(listing, null);
    await expect(
      h.execute(new ClaimListingCommand(listing.id, 'ghost')),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('lets a verified recipient claim for itself (happy path)', async () => {
    const listing = availableListing();
    const { handler: h, repo, published } = handler(listing, verified);

    const result = await h.execute(
      new ClaimListingCommand(listing.id, 'r-1', 'r-1', false),
    );

    expect(result.status).toBe('CLAIMED');
    expect(result.claimedBy).toBe('r-1');
    expect(repo.saved).toHaveLength(1);
    expect(published).toHaveLength(1);
  });

  it('refuses a verified recipient claiming on behalf of another recipient', async () => {
    const listing = availableListing();
    const { handler: h, repo } = handler(listing, verified);

    await expect(
      h.execute(new ClaimListingCommand(listing.id, 'r-1', 'r-other', false)),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(listing.status).toBe('AVAILABLE');
    expect(repo.saved).toHaveLength(0);
  });

  it('allows staff (admin/verifier actor) to claim on record', async () => {
    const listing = availableListing();
    const { handler: h } = handler(listing, verified);

    const result = await h.execute(
      new ClaimListingCommand(listing.id, 'r-1', 'verifier-9', true),
    );
    expect(result.status).toBe('CLAIMED');
  });
});
