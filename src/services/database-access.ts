/**
 * What every repository does around a statement: turn a failure of the database into an `AppError`,
 * validate a row, and read a list of accounts. Kept in one place so that the repositories report the
 * same problems the same way, and never a stored value.
 *
 * @packageDocumentation
 */
import { z } from 'zod';
import { parseAccountId, type AccountId } from '../core/domain/account';
import { AppError } from '../core/errors/app-error';
import type { SqlRow } from '../ports/database.port';

/**
 * Run a database call and wrap its failure in an `AppError` of kind `storage`.
 *
 * @param call - The database call.
 * @param message - Description of the operation, for the logs.
 * @returns The result of the call.
 * @throws AppError of kind `storage` when the call fails.
 */
export async function runStatement<T>(call: () => Promise<T>, message: string): Promise<T> {
  try {
    return await call();
  } catch (error) {
    throw new AppError('storage', message, { cause: error });
  }
}

/**
 * Validate a row, read from the database or about to be written.
 *
 * @param schema - Schema of the row.
 * @param row - The row.
 * @param message - What is wrong, for the logs.
 * @returns The validated row.
 * @throws AppError of kind `storage` when the row does not match the schema. Its context holds the
 *   column and the kind of problem of the first issue, never the value.
 */
export function parseRow<T>(schema: z.ZodType<T>, row: unknown, message: string): T {
  const parsed = schema.safeParse(row);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new AppError('storage', message, {
      context: { field: issue?.path.map(String).join('.') ?? '', code: issue?.code ?? 'unknown' },
    });
  }
  return parsed.data;
}

/**
 * Schema of a row that holds an account. It only tells a number from anything else: whether the
 * number is a Steam account id is `parseAccountId`'s to say, row by row, so that one damaged row is
 * skipped instead of failing the whole list.
 */
const accountRowSchema = z.object({ account_id: z.int() });

/**
 * Read the accounts of rows that hold one in an `account_id` column, in the order of the rows.
 *
 * @param rows - The rows of a query.
 * @returns The accounts. A stored id that is no Steam account id (a damaged database can hold one:
 *   the tables do not check the column) is left out, and is never handed out as an account to delete.
 */
export function parseAccountIds(rows: readonly SqlRow[]): AccountId[] {
  return rows.flatMap((row) => {
    const parsed = accountRowSchema.safeParse(row);
    const accountId = parsed.success ? parseAccountId(parsed.data.account_id) : null;
    return accountId === null ? [] : [accountId];
  });
}
