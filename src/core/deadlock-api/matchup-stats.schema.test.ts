/**
 * Tests of the readers of the matchups and of the purchases by enemy hero.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { PAIGE_HERO_ID } from '../domain/hero';
import { parseMatchesAgainst, parsePurchasesAgainst } from './matchup-stats.schema';

describe('parseMatchesAgainst', () => {
  it('reads the matches of the hero against each other one, leaving out the other heroes', () => {
    const body = [
      { hero_id: PAIGE_HERO_ID, enemy_hero_id: 3, matches_played: 8_000, wins: 4_000 },
      { hero_id: 3, enemy_hero_id: PAIGE_HERO_ID, matches_played: 8_000 },
      { hero_id: PAIGE_HERO_ID, enemy_hero_id: 4 },
      null,
    ];

    expect([...parseMatchesAgainst(body, PAIGE_HERO_ID)]).toEqual([[3, 8_000]]);
  });

  it('refuses a body that is not a list', () => {
    expect(() => parseMatchesAgainst({}, PAIGE_HERO_ID)).toThrow('The matchups are invalid');
  });
});

describe('parsePurchasesAgainst', () => {
  it('reads the matches of each item and enemy hero, skipping a row it cannot read', () => {
    const body = [
      { item_id: 7, bucket: 3, matches: 40, wins: 20 },
      { item_id: 7, matches: 40 },
    ];

    expect(parsePurchasesAgainst(body)).toEqual([{ enemyHeroId: 3, itemId: 7, matches: 40 }]);
  });

  it('refuses a body that is not a list', () => {
    expect(() => parsePurchasesAgainst(null)).toThrow('The purchases by enemy hero are invalid');
  });
});
