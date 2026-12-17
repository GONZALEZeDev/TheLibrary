/**
 * The archive reader: turns the file of an archived match back into its envelope, or tells that the
 * archive cannot be used. It is shared by everything that works from the archives (the match page
 * and the services built on it), so that one set of rules says what an unreadable archive is and how
 * it is logged.
 *
 * Reading goes through three steps, in this order: read the file, decompress it, decode the
 * envelope. What can go wrong in them falls in two kinds:
 * - a problem with what the archive holds says something about the archive: the file is absent
 *   (logged at `info` level, since a folder emptied by hand is not a failure of the app), or the
 *   data is damaged (it does not decompress, or it does not decode as an envelope), which is logged
 *   as a warning. Either way the answer is `unreadable`, and the caller decides what it means for
 *   the match (the match page puts it back to `pending`). The file itself is never touched;
 * - a failure that says nothing about the archive is an error for the caller, so that it does not
 *   touch the match: the disk cannot read the file (a lock, a permission), or the compressor is
 *   broken (its worker failed to load or crashed). The archive may be perfectly fine.
 *
 * The caller that goes further (the match page reads the facts of the match from the envelope) tells
 * the reader when that step finds the archive unusable, with {@link ArchiveReaderService.reportUnreadable},
 * so that every line about an unreadable archive has the same shape.
 *
 * Opening a match makes each of its tabs read the same archive at once, and the match page is often
 * opened again: every call reads the file, the calls that read the same bytes at the same time share
 * one decompression and decoding, and the last two archives decoded are kept, so that an unchanged
 * file is neither decompressed nor decoded again (see {@link ArchiveReaderService.readArchive}).
 *
 * Nothing here logs a value of an archive or an account id: a line holds the step and the codes of
 * the failure (a field path and an issue code), and a path quoted by an error of the disk has the
 * account id replaced.
 *
 * @packageDocumentation
 */
import type { AccountId } from '../core/domain/account';
import type { MatchId } from '../core/domain/match';
import { AppError, isAppError } from '../core/errors/app-error';
import { decodeArchiveEnvelope, type ArchiveEnvelope } from '../core/match-detail/archive-envelope';
import type { ArchiveStore } from '../ports/archive-store.port';
import type { Compressor } from '../ports/compressor.port';
import type { Logger } from '../ports/logger.port';
import { describeErrorForLog } from './match-detail-verdicts';

/** What {@link ArchiveReaderService} needs. */
export interface ArchiveReaderServiceDependencies {
  /** Where the archives are kept. */
  readonly archive: ArchiveStore;
  /** Decompresses the archives. */
  readonly compressor: Compressor;
  /** Structured logger. */
  readonly logger: Logger;
}

/**
 * The step of the reading of an archive that failed, for the log: the record of the database, the
 * read of the file, its decompression, the decoding of the envelope, the reading of the facts.
 * (A failed read of the file is not a log line but the error of the caller: it names the step in its
 * context. The record and the facts are the caller's steps, which it reports with
 * {@link ArchiveReaderService.reportUnreadable}.)
 */
export type ArchiveReadStep = 'record' | 'read' | 'decompress' | 'decode' | 'summarize';

/** What the reading of an archive ended in. */
export type ArchiveRead =
  /** The archive was read and decoded. */
  | { readonly kind: 'read'; readonly envelope: ArchiveEnvelope }
  /**
   * The archive cannot be used because of what it holds (already logged): the file is `absent`, or
   * it is there but `damaged` (it does not decompress, or does not decode as an envelope). The
   * callers tell them apart because only an absent file has nothing left to lose.
   */
  | { readonly kind: 'unreadable'; readonly reason: 'absent' | 'damaged' };

/** The scope of the log lines about the archives: the one of the detail queue, which writes them. */
const LOG_SCOPE = 'detail';

/**
 * How many decoded archives are kept in memory: the match on screen and the one just left, so that
 * going back and forth between two matches decodes neither again. An envelope holds the per-second
 * paths of the 12 players, a few megabytes once decoded, so the memory stays small on purpose.
 */
const DECODED_ARCHIVES_KEPT = 2;

/** An archive kept decoded, with the file it was decoded from. */
interface DecodedArchive {
  /** The account and the match, see {@link archiveKey}. */
  readonly key: string;
  /** The compressed file, compared with the file read next time. */
  readonly compressed: Uint8Array;
  /** What it decoded to. */
  readonly envelope: ArchiveEnvelope;
}

/** Reads the archives of the matches back, and reports the ones that cannot be used. */
export class ArchiveReaderService {
  readonly #archive: ArchiveStore;
  readonly #compressor: Compressor;
  readonly #logger: Logger;
  /**
   * The decodings under way, by archive, with the file each one decodes. The tabs of the match page
   * ask for the same archive all at once when it opens: each reads the file, and those that read the
   * same bytes share one decompression and decoding instead of running one each.
   */
  readonly #decoding = new Map<
    string,
    { readonly compressed: Uint8Array; readonly reading: Promise<ArchiveRead> }
  >();
  /** The archives kept decoded, the most recently read first (see {@link DECODED_ARCHIVES_KEPT}). */
  #decoded: readonly DecodedArchive[] = [];

  /**
   * @param dependencies - See {@link ArchiveReaderServiceDependencies}.
   */
  constructor(dependencies: ArchiveReaderServiceDependencies) {
    this.#archive = dependencies.archive;
    this.#compressor = dependencies.compressor;
    this.#logger = dependencies.logger;
  }

  /**
   * Read the archive of a match: read the file, decompress it, decode the envelope.
   *
   * @param accountId - The tracked account.
   * @param matchId - The match.
   * @returns The envelope, or `unreadable` when the archive cannot be used because of what it holds:
   *   the file is absent (logged at `info` level), or the data is damaged at a step after the read
   *   (logged as a warning, with the step).
   * @throws AppError of kind `storage` when the file cannot be read, or when the compressor is
   *   broken: neither says anything about the archive, so the caller must not touch the match.
   */
  async readArchive(accountId: AccountId, matchId: MatchId): Promise<ArchiveRead> {
    const key = archiveKey(accountId, matchId);
    // The file is read by every call, so that an archive written again (a new download) or deleted
    // since an earlier call is seen at once, even while that call is still decoding.
    const compressed = await this.#readFile(accountId, matchId);
    if (compressed === null) {
      this.#forget(key);
      this.#logger.log('info', LOG_SCOPE, 'Detail archive is missing', { matchId });
      return { kind: 'unreadable', reason: 'absent' };
    }
    // Byte for byte the file already decoded: the envelope is read-only, so the callers share it.
    const known = this.#decoded.find((decoded) => decoded.key === key);
    if (known !== undefined && sameBytes(known.compressed, compressed)) {
      this.#remember(known);
      return { kind: 'read', envelope: known.envelope };
    }
    // Byte for byte the file another call is decoding: its answer is this call's too.
    const running = this.#decoding.get(key);
    if (running !== undefined && sameBytes(running.compressed, compressed)) {
      return running.reading;
    }
    const entry = {
      compressed,
      reading: this.#decode(accountId, matchId, key, compressed).finally(() => {
        // Forgotten once settled, however it ended, unless a decoding of newer bytes took its place.
        if (this.#decoding.get(key) === entry) {
          this.#decoding.delete(key);
        }
      }),
    };
    this.#decoding.set(key, entry);
    return entry.reading;
  }

  /**
   * Decompress and decode the file of an archive (see {@link ArchiveReaderService.readArchive}), and
   * keep what it decoded to.
   *
   * @param accountId - The tracked account.
   * @param matchId - The match.
   * @param key - The key of the archive, see {@link archiveKey}.
   * @param compressed - The file, as read.
   * @returns The envelope, or `unreadable` (`damaged`) when the data is damaged.
   * @throws AppError when the compressor is broken (see {@link ArchiveReaderService.readArchive}).
   */
  async #decode(
    accountId: AccountId,
    matchId: MatchId,
    key: string,
    compressed: Uint8Array,
  ): Promise<ArchiveRead> {
    // Where the reading stands, for the log of a failure.
    let step: ArchiveReadStep = 'decompress';
    try {
      const decompressed = await this.#compressor.decompress(compressed);
      step = 'decode';
      const envelope = decodeArchiveEnvelope(decompressed);
      this.#remember({ key, compressed, envelope });
      return { kind: 'read', envelope };
    } catch (error) {
      // Whatever was kept for this archive is no longer what its file holds.
      this.#forget(key);
      // The worker compressor tells a problem of the data (`invalid_payload`: the codec ran and
      // failed on these bytes, which are not a zstd frame) from a broken compressor (any other
      // kind of `AppError`, `storage`: the worker crashed, or answered that it could not load its
      // codec, say because the WebAssembly was refused). Only the first says something about the
      // archive. What is not an `AppError` is the codec's own error, thrown by the compressor of
      // the tests for a bad frame: a data problem.
      if (step === 'decompress' && isAppError(error) && error.kind !== 'invalid_payload') {
        throw error;
      }
      this.reportUnreadable(accountId, matchId, step, error);
      return { kind: 'unreadable', reason: 'damaged' };
    }
  }

  /**
   * Log an archive that cannot be read, as a warning. The line holds the step and the codes of the
   * failure: the errors of the archive carry the problem as a field path and an issue code, never a
   * value of the file, and a path in an error of the disk has the account id replaced.
   *
   * The reader logs the steps it takes by itself; this is for the steps of the caller (the record of
   * the database, the reading of the facts of the envelope), so that all the lines look alike.
   *
   * @param accountId - The tracked account, kept out of the log.
   * @param matchId - The match.
   * @param step - The step that failed.
   * @param error - What was caught.
   */
  reportUnreadable(
    accountId: AccountId,
    matchId: MatchId,
    step: ArchiveReadStep,
    error: unknown,
  ): void {
    this.#logger.log('warn', LOG_SCOPE, 'Detail archive is unreadable', {
      // The stack is kept for what is not an `AppError` (the compressor's library, a bug): the
      // errors of the app say by themselves what failed.
      ...describeErrorForLog(error, accountId, !isAppError(error)),
      matchId,
      step,
    });
  }

  /**
   * Keep an archive decoded, as the most recently read one, dropping the oldest over the limit.
   *
   * @param decoded - The archive and what it decoded to.
   */
  #remember(decoded: DecodedArchive): void {
    const others = this.#decoded.filter((kept) => kept.key !== decoded.key);
    this.#decoded = [decoded, ...others].slice(0, DECODED_ARCHIVES_KEPT);
  }

  /**
   * Drop what was kept decoded for an archive.
   *
   * @param key - The key of the archive, see {@link archiveKey}.
   */
  #forget(key: string): void {
    this.#decoded = this.#decoded.filter((kept) => kept.key !== key);
  }

  /**
   * Read the file of an archive.
   *
   * @param accountId - The tracked account.
   * @param matchId - The match.
   * @returns The compressed archive, or `null` when the match has no file.
   * @throws AppError of kind `storage` when the file exists but cannot be read. The adapters do not
   *   wrap their failures, so it is wrapped here, without the raw error as its cause: the error of
   *   the disk may quote the path, which holds the account id, and the interface logs what it
   *   catches. The description of the failure is in the context instead, with the account id
   *   replaced, as the log of the queue does.
   */
  async #readFile(accountId: AccountId, matchId: MatchId): Promise<Uint8Array | null> {
    try {
      return await this.#archive.read(accountId, matchId);
    } catch (error) {
      throw new AppError('storage', 'The archive of a match could not be read', {
        context: { ...describeErrorForLog(error, accountId, false), step: 'read', matchId },
      });
    }
  }
}

/**
 * The key of an archive in the memory of the reader: the account it is pruned for and the match.
 *
 * @param accountId - The tracked account.
 * @param matchId - The match.
 * @returns The key.
 */
function archiveKey(accountId: AccountId, matchId: MatchId): string {
  return `${String(accountId)}/${String(matchId)}`;
}

/**
 * Tell whether two files hold the same bytes. Comparing a compressed archive (about 50 to 160 KB)
 * takes well under a millisecond, far less than decompressing and decoding it.
 *
 * @param left - One file.
 * @param right - The other file.
 * @returns Whether they are byte for byte the same.
 */
function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) {
    return false;
  }
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) {
      return false;
    }
  }
  return true;
}
