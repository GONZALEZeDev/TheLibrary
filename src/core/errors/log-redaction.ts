/**
 * Redaction of the free text of an error before it is logged.
 *
 * The app writes its own log context with care (ids are left out on purpose), but the message and
 * the stack of a failure come from elsewhere: the plugins of Tauri reject with plain strings that
 * may quote a file path, and a path holds the Windows user name (`C:\Users\<name>\…`) and, under the
 * archive folder, the account id (`archive\<account id>\…`). The player may attach the log files to
 * a public issue, so these parts are replaced before any line is written.
 *
 * The rules only rewrite what they recognise and keep the rest of the text, so that the log stays
 * useful: the kind of failure, the file name of a match, the step.
 *
 * @packageDocumentation
 */

/**
 * The folder of a user profile, on Windows (`C:\Users\<name>`) or on a Unix-like system
 * (`/home/<name>`, `/Users/<name>`): the folder name after `Users` or `home` is the user name.
 * Either slash, repeated or not, and a name that stops at the next slash, quote or line end: a
 * Windows user name may hold spaces (`C:\Users\Jane Doe`), so a space does not end it. A profile
 * path at the very end of a sentence takes the rest of the sentence with it, which only redacts more.
 */
const USER_PROFILE_FOLDER = /([\\/](?:Users|home)[\\/]+)[^\\/'"\r\n]+/giu;

/**
 * The folder of an account under the archive root: `archive\<account id>` (see `archive-layout.ts`,
 * which names each account folder after its id).
 */
const ACCOUNT_ARCHIVE_FOLDER = /(archive[\\/]+)\d+/giu;

/**
 * A 64-bit Steam id: 17 digits starting with `7656119`, as Steam writes them in its URLs and
 * answers.
 */
const STEAM_ID = /\b7656119\d{10}\b/gu;

/**
 * Replace the parts of a text that identify the player: the user name in a profile path, the
 * account id in an archive path, and any 64-bit Steam id.
 *
 * @param text - A message or a stack, as an error gave it.
 * @returns The same text with those parts replaced by `{user}`, `{account_id}` and `{steam_id}`.
 */
export function redactForLog(text: string): string {
  return text
    .replace(USER_PROFILE_FOLDER, '$1{user}')
    .replace(ACCOUNT_ARCHIVE_FOLDER, '$1{account_id}')
    .replace(STEAM_ID, '{steam_id}');
}
