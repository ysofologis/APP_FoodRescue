import { AggregateRoot } from './aggregate-root';
import { DomainEvent } from './domain-event';
import { Result } from './result';
import { DateProvider } from './date-provider';
import { UuidGenerator } from './uuid-generator';

/**
 * Shared kernel tests. Note: the persisted aggregates currently DO NOT
 * extend AggregateRoot (they return events from factory/method tuples);
 * AggregateRoot is still the documented pattern in §7.1, so its contract
 * is pinned here.
 */

class SampleEvent extends DomainEvent {
  constructor(public readonly what: string) {
    super();
  }
}

class SampleAggregate extends AggregateRoot {
  doSomething(): void {
    this.addDomainEvent(new SampleEvent('done'));
  }
}

describe('AggregateRoot (shared kernel)', () => {
  it('collects domain events raised by behaviour methods', () => {
    const agg = new SampleAggregate();
    agg.doSomething();
    agg.doSomething();

    expect(agg.domainEvents).toHaveLength(2);
    expect(agg.domainEvents[0]).toBeInstanceOf(SampleEvent);
    expect((agg.domainEvents[1] as SampleEvent).what).toBe('done');
  });

  it('clearDomainEvents() drains the buffer (post-persistence)', () => {
    const agg = new SampleAggregate();
    agg.doSomething();
    agg.clearDomainEvents();
    expect(agg.domainEvents).toHaveLength(0);
  });
});

describe('DomainEvent (shared kernel)', () => {
  it('stamps occurredOn at construction', () => {
    const before = Date.now();
    const event = new SampleEvent('x');
    expect(event.occurredOn.getTime()).toBeGreaterThanOrEqual(before - 1000);
  });
});

describe('Result (shared kernel)', () => {
  it('ok carries a value and no error', () => {
    const r = Result.ok<string>('fine');
    expect(r.isSuccess).toBe(true);
    expect(r.value).toBe('fine');
    expect(r.error).toBeUndefined();
  });

  it('fail carries an error and no value', () => {
    const r = Result.fail<number>('broken');
    expect(r.isSuccess).toBe(false);
    expect(r.value).toBeUndefined();
    expect(r.error).toBe('broken');
  });
});

describe('DateProvider / UuidGenerator (shared kernel)', () => {
  it('DateProvider.now returns the current time', () => {
    expect(Math.abs(DateProvider.now().getTime() - Date.now())).toBeLessThan(
      5000,
    );
  });

  it('UuidGenerator produces unique v4 uuids', () => {
    const a = UuidGenerator.generate();
    const b = UuidGenerator.generate();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  });
});
