/**
 * Tests of what the repositories share: the failure of a statement, the validation of a row and the
 * list of accounts.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { parseAccountIds, parseRow, runStatement } from './database-access';

describe('runStatement', () => {
  it('gives the result of the call', async () => {
    await expect(runStatement(() => Promise.resolve(3), 'Could not count')).resolves.toBe(3);
  });

  it('wraps a failure in a storage error that keeps its cause', async () => {
    const cause = new Error('disk I/O error');

    await expect(
      runStatement(() => Promise.reject(cause), 'Could not count'),
    ).rejects.toMatchObject({ kind: 'storage', message: 'Could not count', cause });
  });
});

describe('parseRow', () => {
  it('names the column and the kind of the problem, never the value', () => {
    const schema = z.object({ total: z.int() });

    expect(parseRow(schema, { total: 4 }, 'Invalid count')).toEqual({ total: 4 });
    expect(() => parseRow(schema, { total: 'secret' }, 'Invalid count')).toThrow(
      expect.objectContaining({
        kind: 'storage',
        message: 'Invalid count',
        context: { field: 'total', code: 'invalid_type' },
      }) as Error,
    );
  });
});

describe('parseAccountIds', () => {
  it('keeps the accounts in order and leaves out what is not one', () => {
    const rows = [{ account_id: 42 }, { account_id: 'x' }, { account_id: -1 }, { account_id: 7 }];

    expect(parseAccountIds(rows)).toEqual([42, 7]);
  });
});
