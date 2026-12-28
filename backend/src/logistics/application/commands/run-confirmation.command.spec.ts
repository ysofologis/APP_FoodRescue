import 'reflect-metadata';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import {
  ConfirmPickupCommand,
  ConfirmPickupCommandHandler,
} from './confirm-pickup.command';
import {
  ConfirmDeliveryCommand,
  ConfirmDeliveryCommandHandler,
} from './confirm-delivery.command';
import { DistributionRunAggregate } from '../../domain/aggregates/distribution-run.aggregate';
import { RunPartyReadPort } from '../ports/run-party-read.port';

/**
 * Two-sided run confirmation at the use-case level (Milestone 1 Step 3,
 * FR-LT-04 / BR-03): pickup is the DONOR side (or assigned driver /
 * staff on record), delivery is the RECIPIENT/DRIVER side. Guards pick
 * the role; the use-case picks the *party*.
 */

function scheduledRun() {
  const [run] = DistributionRunAggregate.create(
    'Morning loop',
    'driver-1',
    ['listing-1', 'listing-2'],
    new Date(Date.now() + 3_600_000),
  );
  return run;
}

function deps(
  run: DistributionRunAggregate | null,
  party: Partial<RunPartyReadPort> = {},
) {
  const repo = {
    saved: [] as DistributionRunAggregate[],
    async findById() {
      return run;
    },
    async save(r: DistributionRunAggregate) {
      this.saved.push(r);
    },
  };
  const published: unknown[] = [];
  const partyPort: RunPartyReadPort = {
    donorOwnsAllListings: async () => false,
    recipientClaimedAnyListing: async () => false,
    ...party,
  };
  return {
    repo,
    published,
    pickup: new ConfirmPickupCommandHandler(
      repo as never,
      { publish: (e: unknown) => published.push(e) } as never,
      partyPort,
    ),
    delivery: new ConfirmDeliveryCommandHandler(
      repo as never,
      { publish: (e: unknown) => published.push(e) } as never,
      partyPort,
    ),
  };
}

describe('ConfirmPickupCommandHandler — donor side (Step 3)', () => {
  it('lets the owning donor confirm the handover', async () => {
    const run = scheduledRun();
    const { pickup, repo } = deps(run, {
      donorOwnsAllListings: async (ids, donorId) =>
        donorId === 'donor-1' && ids.length === 2,
    });
    const result = await pickup.execute(
      new ConfirmPickupCommand(run.id, 'donor-1', false, false),
    );
    expect(result.status).toBe('IN_TRANSIT');
    expect(repo.saved).toHaveLength(1);
  });

  it('refuses a donor who does not own the run listings', async () => {
    const run = scheduledRun();
    const { pickup, repo, published } = deps(run);
    await expect(
      pickup.execute(new ConfirmPickupCommand(run.id, 'donor-evil', false, false)),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(run.status).toBe('SCHEDULED');
    expect(repo.saved).toHaveLength(0);
    expect(published).toHaveLength(0);
  });

  it('lets only the ASSIGNED driver confirm on the donor record', async () => {
    const run = scheduledRun();
    const { pickup } = deps(run);
    await expect(
      pickup.execute(new ConfirmPickupCommand(run.id, 'driver-2', false, true)),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const ok = await pickup.execute(
      new ConfirmPickupCommand(run.id, 'driver-1', false, true),
    );
    expect(ok.status).toBe('IN_TRANSIT');
  });

  it('lets staff act on record', async () => {
    const run = scheduledRun();
    const { pickup } = deps(run);
    const ok = await pickup.execute(
      new ConfirmPickupCommand(run.id, 'verifier-9', true, false),
    );
    expect(ok.status).toBe('IN_TRANSIT');
  });

  it('404s on an unknown run', async () => {
    const { pickup } = deps(null);
    await expect(
      pickup.execute(new ConfirmPickupCommand('missing', 'donor-1')),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('ConfirmDeliveryCommandHandler — recipient/driver side (Step 3)', () => {
  async function inTransitRun() {
    const run = scheduledRun();
    run.confirmPickup();
    return run;
  }

  it('lets the claiming recipient confirm receipt', async () => {
    const run = await inTransitRun();
    const { delivery } = deps(run, {
      recipientClaimedAnyListing: async () => true,
    });
    const ok = await delivery.execute(
      new ConfirmDeliveryCommand(run.id, 'r-1', false, false, true),
    );
    expect(ok.status).toBe('DELIVERED');
  });

  it('refuses a recipient who claimed nothing in the run', async () => {
    const run = await inTransitRun();
    const { delivery, repo } = deps(run);
    await expect(
      delivery.execute(
        new ConfirmDeliveryCommand(run.id, 'r-stranger', false, false, true),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(repo.saved).toHaveLength(0);
  });

  it('refuses a donor-shaped actor on the delivery (receipt) side', async () => {
    const run = await inTransitRun();
    const { delivery, repo } = deps(run, {
      donorOwnsAllListings: async () => true,
    });
    // Ownership of the listings earns the DONOR the pickup side only;
    // delivery is the driver/recipient side (FR-LT-04 two-sided audit).
    await expect(
      delivery.execute(new ConfirmDeliveryCommand(run.id, 'donor-1', false, false, false)),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(repo.saved).toHaveLength(0);
  });

  it('lets only the assigned driver confirm delivery', async () => {
    const run = await inTransitRun();
    const { delivery } = deps(run);
    await expect(
      delivery.execute(new ConfirmDeliveryCommand(run.id, 'driver-x', false, true, false)),
    ).rejects.toBeInstanceOf(ForbiddenException);
    const ok = await delivery.execute(
      new ConfirmDeliveryCommand(run.id, 'driver-1', false, true, false),
    );
    expect(ok.status).toBe('DELIVERED');
  });
});
