import 'reflect-metadata';

import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';

import {
  JoinWaitlistCommand,
  JoinWaitlistCommandHandler,
} from './join-waitlist.command';
import { ListingWaitlistAggregate } from '../../domain/aggregates/listing-waitlist.aggregate';
import { RecipientAggregate } from '../../domain/aggregates/recipient.aggregate';
import { MatchingPriorityPolicy } from '../../domain/services/matching-priority.policy';
import { WaitlistTargetListing, WaitlistTargetReadPort } from '../ports/waitlist-target-read.port';

/**
 * Use-case tests for FR-RM-04 waitlist-on-claim (Step 4). Core pins:
 *  - an UNVERIFIED (or unknown) recipient cannot be waitlisted — the
 *    same trust rule as claiming, enforced in the use-case (BR-02/03);
 *  - only CLAIMED listings have waitlists;
 *  - self-only rule mirrors claims (staff may act on record);
 *  - duplicate joins are rejected;
 *  - queue positions follow the priority policy (shelter outranks
 *    other orgs at equal reliability), deterministic.
 */

const listing = (status = 'CLAIMED'): WaitlistTargetListing => ({
  id: 'listing-1',
  title: 'Bread',
  status,
  pickupWindowEnd: new Date(Date.now() + 3_600_000),
  category: 'BAKERY',
});

function recipient(orgType: string, status: string, reliability = 0) {
  const [r] = RecipientAggregate.create('Org', orgType, 'o@o.test');
  r.status = status;
  r.reliabilityScore = reliability;
  return r;
}

function build(opts: {
  recipients?: Record<string, RecipientAggregate>;
  listings?: Record<string, WaitlistTargetListing>;
  policy?: MatchingPriorityPolicy;
}) {
  const waitlists = new Map<string, ListingWaitlistAggregate>();
  const published: unknown[] = [];
  const port: WaitlistTargetReadPort = {
    async findById(id) {
      return opts.listings?.[id] ?? null;
    },
    async findAvailable() {
      return Object.values(opts.listings ?? {}).filter((l) => l.status === 'AVAILABLE');
    },
  };
  const h = new JoinWaitlistCommandHandler(
    {
      async findById(id: string) {
        return opts.recipients?.[id] ?? null;
      },
    } as never,
    {
      async findByListingId(id: string) {
        return waitlists.get(id) ?? null;
      },
      async save(w: ListingWaitlistAggregate) {
        waitlists.set(w.listingId, w);
      },
    } as never,
    port,
    { publish: (e: unknown) => published.push(e) } as never,
    opts.policy ?? new MatchingPriorityPolicy(),
  );
  return { handler: h, waitlists, published };
}

describe('JoinWaitlistCommandHandler (FR-RM-04, Step 4)', () => {
  it('refuses an unverified recipient (cannot be matched)', async () => {
    const r = recipient('SHELTER', 'PENDING');
    const { handler, waitlists, published } = build({
      recipients: { [r.id]: r },
      listings: { 'listing-1': listing() },
    });

    await expect(
      handler.execute(new JoinWaitlistCommand('listing-1', r.id, r.id, false)),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(waitlists.size).toBe(0);
    expect(published).toHaveLength(0);
  });

  it('refuses a suspended recipient and an unknown one (404)', async () => {
    const s = recipient('SHELTER', 'SUSPENDED');
    const { handler } = build({
      recipients: { [s.id]: s },
      listings: { 'listing-1': listing() },
    });
    await expect(
      handler.execute(new JoinWaitlistCommand('listing-1', s.id, s.id, false)),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      handler.execute(new JoinWaitlistCommand('listing-1', 'ghost', 'ghost', false)),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('refuses cross-recipient joins but allows staff on record', async () => {
    const r = recipient('SHELTER', 'VERIFIED');
    const { handler } = build({
      recipients: { [r.id]: r },
      listings: { 'listing-1': listing() },
    });
    await expect(
      handler.execute(new JoinWaitlistCommand('listing-1', r.id, 'r-other', false)),
    ).rejects.toBeInstanceOf(ForbiddenException);
    const result = await handler.execute(
      new JoinWaitlistCommand('listing-1', r.id, 'verifier-9', true),
    );
    expect(result.position).toBe(1);
  });

  it('only CLAIMED listings have waitlists (AVAILABLE → claim directly)', async () => {
    const r = recipient('SHELTER', 'VERIFIED');
    const { handler } = build({
      recipients: { [r.id]: r },
      listings: { 'listing-1': listing('AVAILABLE') },
    });
    await expect(
      handler.execute(new JoinWaitlistCommand('listing-1', r.id, r.id, false)),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('rejects a listing that does not exist (404)', async () => {
    const r = recipient('SHELTER', 'VERIFIED');
    const { handler } = build({ recipients: { [r.id]: r }, listings: {} });
    await expect(
      handler.execute(new JoinWaitlistCommand('listing-404', r.id, r.id, false)),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('orders the queue by priority score, not arrival (shelter > other at equal reliability)', async () => {
    const other = recipient('OTHER', 'VERIFIED', 10);
    const shelter = recipient('SHELTER', 'VERIFIED', 10);
    const { handler, waitlists } = build({
      recipients: { [other.id]: other, [shelter.id]: shelter },
      listings: { 'listing-1': listing() },
    });

    const first = await handler.execute(
      new JoinWaitlistCommand('listing-1', other.id, other.id, false),
    );
    const second = await handler.execute(
      new JoinWaitlistCommand('listing-1', shelter.id, shelter.id, false),
    );

    expect(first.position).toBe(1); // alone at the time of joining
    expect(second.position).toBe(1); // higher priority inserts ahead
    const w = waitlists.get('listing-1')!;
    expect(w.entries.map((e) => e.recipientId)).toEqual([
      shelter.id,
      other.id,
    ]);
    expect(second.priorityScore).toBeGreaterThan(first.priorityScore);
  });

  it('rejects a duplicate join (409) after the aggregate guard would too', async () => {
    const r = recipient('SHELTER', 'VERIFIED');
    const { handler } = build({
      recipients: { [r.id]: r },
      listings: { 'listing-1': listing() },
    });
    await handler.execute(new JoinWaitlistCommand('listing-1', r.id, r.id, false));
    await expect(
      handler.execute(new JoinWaitlistCommand('listing-1', r.id, r.id, false)),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
