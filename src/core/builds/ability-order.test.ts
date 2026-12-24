/**
 * Tests of the layout of an ability order.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { abilityOrderRows } from './ability-order';

describe('abilityOrderRows', () => {
  it('gives one row per ability in the order of their unlock, 0 being the unlock', () => {
    expect(abilityOrderRows([7, 5, 7, 7, 5])).toEqual([
      { abilityId: 7, levels: [0, null, 1, 2, null] },
      { abilityId: 5, levels: [null, 0, null, null, 1] },
    ]);
  });

  it('gives no row for an empty order', () => {
    expect(abilityOrderRows([])).toEqual([]);
  });
});
