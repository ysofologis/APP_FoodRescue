import 'reflect-metadata';

import { DistributionRunAggregate } from './distribution-run.aggregate';
import { DistributionRunCreatedEvent } from '../events/distribution-run-created.event';
import { PickupConfirmedEvent } from '../events/pickup-confirmed.event';
import { DeliveryCompletedEvent } from '../events/delivery-completed.event';
import { LogisticsValidationService } from '../services/logistics-validation.service';
import { Driver } from '../value-objects/driver.vo';
import { VehicleType } from '../value-objects/vehicle-type.vo';
import { expectEvent, expectNoEventEmitted } from '../../../shared/kernel/domain-event-test-utils';

/**
 * Unit tests for the DistributionRun aggregate and logistics value
 * objects / services (USER-TASK FR-LT-01..04, BR-04).
 *
 * State machine asserted (as implemented today):
 *   SCHEDULED --confirmPickup--> IN_TRANSIT --confirmDelivery--> DELIVERED
 *   SCHEDULED/IN_TRANSIT --cancel--> CANCELLED ; DELIVERED cannot cancel.
 *
 * Step 4 note: FR-LT-04 two-sided confirmation (donor handover + driver/
 * recipient receipt) is single-sided today — one confirm* call per leg —
 * and cancel()/assignDriver() emit no events. Tests lock current behaviour.
 */

const HOUR = 3_600_000;
const hoursFromNow = (h: number): Date => new Date(Date.now() + h * HOUR);
const driverId = '11111111-1111-4111-8111-111111111111';
const listingIds = ['22222222-2222-4222-8222-222222222222'];

function createRun(): [DistributionRunAggregate, DistributionRunCreatedEvent] {
  return DistributionRunAggregate.create(
    'Tuesday north pickup',
    driverId,
    listingIds,
    hoursFromNow(2),
    'Cold chain: keep at 4°C',
  );
}

describe('DistributionRunAggregate (logistics context)', () => {
  describe('create()', () => {
    it('starts SCHEDULED with provided route data', () => {
      const scheduled = hoursFromNow(2);
      const [run] = DistributionRunAggregate.create(
        'Run 1',
        driverId,
        listingIds,
        scheduled,
      );

      expect(run.id).toMatch(/^[0-9a-f-]{36}$/i);
      expect(run.name).toBe('Run 1');
      expect(run.driverId).toBe(driverId);
      expect(run.listingIds).toEqual(listingIds);
      expect(run.scheduledPickup).toEqual(scheduled);
      expect(run.status).toBe('SCHEDULED');
      expect(run.pickedUpAt).toBeUndefined();
      expect(run.deliveredAt).toBeUndefined();
      expect(run.routeNotes).toBeUndefined();
    });

    it('returns a DistributionRunCreatedEvent', () => {
      const [run, event] = createRun();
      expectEvent(event, DistributionRunCreatedEvent);
      expect(event.runId).toBe(run.id);
      expect(event.name).toBe('Tuesday north pickup');
      expect(event.driverId).toBe(driverId);
      expect(event.listingIds).toEqual(listingIds);
    });

    it('does not itself enforce a future pickup — that is LogisticsValidationService', () => {
      // documents the split between aggregate and domain service
      const [run] = DistributionRunAggregate.create(
        'Past run',
        driverId,
        listingIds,
        hoursFromNow(-3),
      );
      expect(run.status).toBe('SCHEDULED');
      expect(() =>
        LogisticsValidationService.validateDistributionRun(
          'Past run',
          listingIds,
          run.scheduledPickup,
        ),
      ).toThrow('Scheduled pickup must be in the future');
    });
  });

  describe('assignDriver()', () => {
    it('reassigns the driver while SCHEDULED', () => {
      const [run] = createRun();
      const newDriver = '33333333-3333-4333-8333-333333333333';

      run.assignDriver(newDriver);

      expect(run.driverId).toBe(newDriver);
    });

    it('rejects reassignment once IN_TRANSIT', () => {
      const [run] = createRun();
      run.confirmPickup();
      expect(() => run.assignDriver(driverId)).toThrow(
        'Cannot reassign driver to run in status: IN_TRANSIT',
      );
    });

    it('rejects reassignment after DELIVERED and after CANCELLED', () => {
      const [a] = createRun();
      a.confirmPickup();
      a.confirmDelivery();
      expect(() => a.assignDriver(driverId)).toThrow(
        'Cannot reassign driver to run in status: DELIVERED',
      );

      const [b] = createRun();
      b.cancel('driver sick');
      expect(() => b.assignDriver(driverId)).toThrow(
        'Cannot reassign driver to run in status: CANCELLED',
      );
    });
  });

  describe('confirmPickup()', () => {
    it('SCHEDULED -> IN_TRANSIT with PickupConfirmedEvent', () => {
      const [run] = createRun();
      const before = Date.now();

      const [returned, event] = run.confirmPickup();

      expect(returned).toBe(run);
      expect(run.status).toBe('IN_TRANSIT');
      expect(run.pickedUpAt!.getTime()).toBeGreaterThanOrEqual(before);
      expectEvent(event, PickupConfirmedEvent);
      expect(event.runId).toBe(run.id);
      expect(event.listingIds).toEqual(listingIds);
      expect(event.pickedUpAt).toEqual(run.pickedUpAt);
    });

    it('rejects pickup from DELIVERED or CANCELLED', () => {
      const [a] = createRun();
      a.confirmPickup();
      a.confirmDelivery();
      expect(() => a.confirmPickup()).toThrow(
        'Run must be scheduled before pickup confirmation',
      );

      const [b] = createRun();
      b.cancel('no-show');
      expect(() => b.confirmPickup()).toThrow(
        'Run must be scheduled before pickup confirmation',
      );
    });
  });

  describe('confirmDelivery()', () => {
    it('requires IN_TRANSIT — delivery cannot skip pickup', () => {
      const [run] = createRun();
      expect(() => run.confirmDelivery()).toThrow(
        'Run must be in transit before delivery confirmation',
      );
    });

    it('IN_TRANSIT -> DELIVERED with DeliveryCompletedEvent', () => {
      const [run] = createRun();
      run.confirmPickup();

      const [, event] = run.confirmDelivery();

      expect(run.status).toBe('DELIVERED');
      expect(run.deliveredAt).toBeInstanceOf(Date);
      expectEvent(event, DeliveryCompletedEvent);
      expect(event.runId).toBe(run.id);
      expect(event.listingIds).toEqual(listingIds);
      expect(event.deliveredAt).toEqual(run.deliveredAt);
    });

    it('rejects double delivery confirmation', () => {
      const [run] = createRun();
      run.confirmPickup();
      run.confirmDelivery();
      expect(() => run.confirmDelivery()).toThrow(
        'Run must be in transit before delivery confirmation',
      );
    });
  });

  describe('cancel()', () => {
    it('cancels a SCHEDULED run and overwrites routeNotes with the reason', () => {
      const [run] = createRun();
      run.cancel('driver unavailable');
      expect(run.status).toBe('CANCELLED');
      expect(run.routeNotes).toBe('Cancelled: driver unavailable');
    });

    it('cancels an IN_TRANSIT run (BR-04 exception handling)', () => {
      const [run] = createRun();
      run.confirmPickup();
      run.cancel('food rejected on arrival');
      expect(run.status).toBe('CANCELLED');
    });

    it('cannot cancel a DELIVERED run', () => {
      const [run] = createRun();
      run.confirmPickup();
      run.confirmDelivery();
      expect(() => run.cancel('too late')).toThrow(
        'Cannot cancel a completed delivery',
      );
    });

    it('emits no event on cancel (Step 4 gap: RunCancelled event missing)', () => {
      const [run] = createRun();
      expectNoEventEmitted(run.cancel('r'));
    });
  });
});

describe('Driver (value object)', () => {
  it('constructs with id/name/vehicle/availability', () => {
    const d = new Driver(driverId, 'Nikos', VehicleType.VAN, true);
    expect(d.id).toBe(driverId);
    expect(d.name).toBe('Nikos');
    expect(d.vehicleType).toBe('VAN');
    expect(d.available).toBe(true);
  });

  it.each(['', '   '])('rejects blank name %p', (name) => {
    expect(() => new Driver(driverId, name, VehicleType.VAN, true)).toThrow(
      'Driver name must not be empty',
    );
  });

  it.each(['', '   '])('rejects blank vehicleType %p', (vehicleType) => {
    expect(() => new Driver(driverId, 'Nikos', vehicleType, true)).toThrow(
      'Vehicle type must not be empty',
    );
  });
});

describe('VehicleType (enum VO)', () => {
  it('exposes the vehicle vocabulary (FR-LT-01)', () => {
    expect(Object.values(VehicleType)).toEqual([
      'VAN',
      'TRUCK',
      'CAR',
      'MOTORCYCLE',
      'BIKE',
      'OTHER',
    ]);
  });
});

describe('LogisticsValidationService.validateDistributionRun()', () => {
  it('accepts a valid run request', () => {
    expect(() =>
      LogisticsValidationService.validateDistributionRun(
        'North run',
        listingIds,
        hoursFromNow(1),
      ),
    ).not.toThrow();
  });

  it.each([undefined, null, '', 'ab', '  a '])(
    'rejects invalid name %p',
    (name) => {
      expect(() =>
        LogisticsValidationService.validateDistributionRun(
          name as string,
          listingIds,
          hoursFromNow(1),
        ),
      ).toThrow('Distribution run name must be at least 3 characters');
    },
  );

  it('rejects an empty listing set', () => {
    expect(() =>
      LogisticsValidationService.validateDistributionRun(
        'North run',
        [],
        hoursFromNow(1),
      ),
    ).toThrow('At least one listing ID is required');
  });

  it('rejects non-future pickup times', () => {
    expect(() =>
      LogisticsValidationService.validateDistributionRun(
        'North run',
        listingIds,
        hoursFromNow(-1),
      ),
    ).toThrow('Scheduled pickup must be in the future');
  });
});
