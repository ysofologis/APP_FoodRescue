import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { EventBus } from '@nestjs/cqrs';

import { FoodListingRepository } from '../../domain/repositories/food-listing.repository';
import { ListingExpiringEvent } from '../../domain/events/listing-expiring.event';
import { ListingExpiredEvent } from '../../domain/events/listing-expired.event';
import { FoodListing } from '../../domain/aggregates/food-listing.aggregate';

/**
 * FR-DM-03 (Step 4): listing expiry job.
 *
 * Each tick:
 *  1. emits ListingExpiringEvent for AVAILABLE listings whose pickup
 *     window closes inside the notice horizon (advance notice — demo
 *     consumers: logs/notifications, FR-DM-04 later);
 *  2. transitions AVAILABLE listings whose window has fully elapsed to
 *     EXPIRED via the domain method FoodListing.expire(), persisting
 *     each and emitting ListingExpiredEvent.
 *
 * Scheduling is a deliberately lightweight in-process timer for the
 * demo scope (documented in docs/STEP4-DOMAIN-GAPS-REPORT.md): no
 * @nestjs/schedule dependency, single-writer SQLite, and a public
 * runOnce() so tests (and a future cron/queue runner) drive the exact
 * same code path. The timer is opt-out with LISTING_EXPIRY_JOB=false.
 */
@Injectable()
export class ListingExpiryJob
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(ListingExpiryJob.name);

  /** Notice horizon for ListingExpiringEvent (advance warning window). */
  noticeHorizonMs: number;
  /** Timer period. */
  intervalMs: number;
  /** Injectable clock for deterministic runs (default: wall clock). */
  now: () => Date = () => new Date();

  private timer?: NodeJS.Timeout;
  private listingIdsNoticed = new Set<string>();

  constructor(
    @Inject(FoodListingRepository)
    private readonly listings: FoodListingRepository,
    @Inject(EventBus)
    private readonly events: EventBus,
  ) {
    const horizonRaw = process.env.LISTING_EXPIRY_NOTICE_HOURS;
    const horizonHours =
      horizonRaw !== undefined && horizonRaw !== ''
        ? Number(horizonRaw)
        : 1;
    this.noticeHorizonMs =
      (Number.isFinite(horizonHours) && horizonHours > 0
        ? horizonHours
        : 1) * 3_600_000;

    const intervalRaw = process.env.LISTING_EXPIRY_INTERVAL_MS;
    const interval =
      intervalRaw !== undefined && intervalRaw !== ''
        ? Number(intervalRaw)
        : 60_000;
    this.intervalMs =
      Number.isFinite(interval) && interval >= 1_000 ? interval : 60_000;
  }

  /** Lifecycle: timer starts with the donor module, opt-out via env. */
  onModuleInit(): void {
    this.start();
  }

  onModuleDestroy(): void {
    this.stop();
  }

  /** Start the in-process timer (no-op when disabled via env). */
  start(): void {
    if ((process.env.LISTING_EXPIRY_JOB ?? 'true') === 'false') {
      this.logger.log('Listing expiry job disabled via LISTING_EXPIRY_JOB=false');
      return;
    }
    if (this.timer) return;
    this.timer = setInterval(() => {
      // Fire-and-forget on the interval; a failing tick logs and waits
      // for the next one rather than crashing the process.
      this.runOnce().catch((err) =>
        this.logger.error(
          `Expiry tick failed: ${err instanceof Error ? err.message : err}`,
        ),
      );
    }, this.intervalMs);
    // Do not keep the process (or a test harness) alive for the timer.
    this.timer.unref?.();
    this.logger.log(
      `Listing expiry job started (every ${this.intervalMs}ms, notice horizon ${this.noticeHorizonMs}ms)`,
    );
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  /**
   * One complete expiry pass. Returns the listings that were transitioned
   * to EXPIRED. Public for integration tests and any external scheduler.
   */
  async runOnce(): Promise<FoodListing[]> {
    const now = this.now();

    // 1. Advance notice for windows closing inside the horizon. Emits at
    //    most once per listing per process lifetime (demo-grade memo).
    const closingSoon = await this.listings.findClosingWithin(
      now,
      new Date(now.getTime() + this.noticeHorizonMs),
    );
    for (const listing of closingSoon) {
      if (this.listingIdsNoticed.has(listing.id)) continue;
      this.listingIdsNoticed.add(listing.id);
      this.events.publish(
        new ListingExpiringEvent(
          listing.id,
          listing.title,
          listing.pickupWindowEnd,
        ) as object,
      );
    }

    // 2. Expire everything whose window has fully closed (FR-DM-03).
    const past = await this.listings.findExpired(now);
    const expired: FoodListing[] = [];
    for (const listing of past) {
      // Re-check the domain predicate against the same `now` so the
      // aggregate stays the single owner of the rule.
      if (!listing.isPastPickupWindow(now)) continue;
      const [, event] = listing.expire(now);
      await this.listings.save(listing);
      this.events.publish(event as object);
      this.listingIdsNoticed.delete(listing.id);
      expired.push(listing);
    }

    if (expired.length > 0) {
      this.logger.log(
        `Expired ${expired.length} listing(s) past their pickup window`,
      );
    }
    return expired;
  }
}
