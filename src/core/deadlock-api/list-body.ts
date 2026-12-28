/**
 * Reading an answer of deadlock-api that must be a list. Most endpoints give one, and every reader
 * follows the same rule: a body that is not a list is an error, and an element that does not fit is
 * skipped on its own, so that one odd row never hides the others.
 *
 * @packageDocumentation
 */
import { z } from 'zod';
import { AppError } from '../errors/app-error';
import { describeFirstIssue } from '../errors/first-issue';

/** The body of an answer: a list of anything, each element being validated on its own. */
const listBodySchema = z.array(z.unknown());

/**
 * Read the elements of an answer that must be a list, without validating them.
 *
 * @param body - The parsed JSON body.
 * @param message - What is wrong when it is not a list, for the error (`The game versions are
 *   invalid`).
 * @returns The elements, in the order of the answer.
 * @throws AppError of kind `invalid_payload` when the body is not a list (the context `issue` is
 *   `<path>: <code>` of the first problem, never a value of the payload).
 */
export function readList(body: unknown, message: string): unknown[] {
  const elements = listBodySchema.safeParse(body);
  if (!elements.success) {
    throw new AppError('invalid_payload', message, {
      context: { issue: describeFirstIssue(elements.error) },
    });
  }
  return elements.data;
}

/**
 * Read the rows of an answer that must be a list.
 *
 * @param body - The parsed JSON body.
 * @param schema - The schema of one row.
 * @param message - What is wrong when the body is not a list, as for {@link readList}.
 * @returns The rows that fit the schema, in the order of the answer; the others are skipped.
 * @throws AppError of kind `invalid_payload` when the body is not a list, as {@link readList}.
 */
export function readRows<Row>(body: unknown, schema: z.ZodType<Row>, message: string): Row[] {
  return readList(body, message).flatMap((element) => {
    const row = schema.safeParse(element);
    return row.success ? [row.data] : [];
  });
}
