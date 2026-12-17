/**
 * Tests of the comparison of the hand-kept game data with the build the game is at.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { GAME_DATA_BUILD, handKeptDataStatus } from './game-build';

describe('handKeptDataStatus', () => {
  it('says the data is current at its own build or an earlier one', () => {
    expect(handKeptDataStatus(GAME_DATA_BUILD)).toBe('current');
    expect(handKeptDataStatus(GAME_DATA_BUILD - 1)).toBe('current');
  });

  it('says the data may be out of date once the game is at a later build', () => {
    expect(handKeptDataStatus(GAME_DATA_BUILD + 1)).toBe('outdated');
  });

  it('says nothing is known without the latest build', () => {
    expect(handKeptDataStatus(null)).toBe('unknown');
  });
});
