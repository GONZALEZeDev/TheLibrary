/**
 * Validation of the game versions deadlock-api holds the game data of
 * (`GET /v1/assets/client-versions`).
 *
 * The answer is a JSON array of whole numbers, oldest first. The app only needs the latest one, the
 * current patch: a catalogue downloaded for another version is out of date. The parser takes the
 * highest number rather than the last one, so that the order of the list does not matter, and skips
 * anything that is not a whole positive number.
 *
 * @packageDocumentation
 */
import { z } from 'zod';
import { AppError } from '../errors/app-error';
import { describeFirstIssue } from '../errors/first-issue';

/** The body of the answer: a list of anything, each version being checked on its own. */
const bodySchema = z.array(z.unknown());

/** One version: a whole positive number. */
const versionSchema = z.int().positive();

/**
 * Read the latest game version out of the answer of deadlock-api.
 *
 * @param body - The parsed JSON body of the response.
 * @returns The highest version of the list.
 * @throws AppError of kind `invalid_payload` when the body is not an array (the context `issue` is
 *   `<path>: <code>` of the first problem, never a value of the payload), or holds no version.
 */
export function parseLatestClientVersion(body: unknown): number {
  const elements = bodySchema.safeParse(body);
  if (!elements.success) {
    throw new AppError('invalid_payload', 'The game versions are invalid', {
      context: { issue: describeFirstIssue(elements.error) },
    });
  }
  const versions = elements.data.flatMap((element) => {
    const version = versionSchema.safeParse(element);
    return version.success ? [version.data] : [];
  });
  if (versions.length === 0) {
    throw new AppError('invalid_payload', 'The game versions are invalid', {
      context: { issue: 'no version' },
    });
  }
  return Math.max(...versions);
}
