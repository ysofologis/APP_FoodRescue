import 'reflect-metadata';

import { BadRequestException, NotFoundException } from '@nestjs/common';

import {
  ResolveDisputeCommand,
  ResolveDisputeCommandHandler,
} from './resolve-dispute.command';
import { DisputeAggregate } from '../../domain/aggregates/dispute.aggregate';

/**
 * Step 4 (rule-mismatch fix): the resolve use-case now defers to
 * DisputeResolutionService (>= 10-char resolution) instead of its old
 * weaker >= 3 inline check, so the domain service is no longer dead
 * code and HTTP/API behaviour matches the pinned domain rule.
 */

function build(dispute: DisputeAggregate | null) {
  const saved: DisputeAggregate[] = [];
  const published: unknown[] = [];
  const h = new ResolveDisputeCommandHandler(
    {
      async findById() {
        return dispute;
      },
      async save(d: DisputeAggregate) {
        saved.push(d);
      },
    } as never,
    { publish: (e: unknown) => published.push(e) } as never,
  );
  return { handler: h, saved, published };
}

describe('ResolveDisputeCommandHandler (Step 4 rule mismatch)', () => {
  it('rejects resolutions shorter than the domain rule (10 chars) with 400', async () => {
    const [dispute] = DisputeAggregate.open('l-1', 'r-1', 'not collected');
    const { handler, saved } = build(dispute);

    await expect(
      handler.execute(new ResolveDisputeCommand(dispute.id, 'verifier-1', 'short')),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(saved).toHaveLength(0);
  });

  it('accepts a domain-valid resolution and emits DisputeResolvedEvent', async () => {
    const [dispute] = DisputeAggregate.open('l-1', 'r-1', 'not collected');
    const { handler, saved, published } = build(dispute);

    const result = await handler.execute(
      new ResolveDisputeCommand(
        dispute.id,
        'verifier-1',
        'Donor credited; recipient cleared after call.',
      ),
    );

    expect(result.status).toBe('RESOLVED');
    expect(saved).toHaveLength(1);
    expect(published).toHaveLength(1);
  });

  it('404 for an unknown dispute before any rule check side effects', async () => {
    const { handler } = build(null);
    await expect(
      handler.execute(
        new ResolveDisputeCommand('missing', 'verifier-1', 'long enough text'),
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
