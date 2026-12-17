/**
 * Tests of the redaction of the free text of an error before it is logged.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { redactForLog } from './log-redaction';

describe('redactForLog', () => {
  it('replaces the user name of a Windows profile path, with either slash', () => {
    expect(
      redactForLog(
        String.raw`failed to open C:\Users\Jane Doe\AppData\Local\io.github.gonzalezedev.thelibrary\x`,
      ),
    ).toBe(
      String.raw`failed to open C:\Users\{user}\AppData\Local\io.github.gonzalezedev.thelibrary\x`,
    );
    expect(redactForLog('at C:/Users/jane/Desktop/app/src/main.tsx:12:3')).toBe(
      'at C:/Users/{user}/Desktop/app/src/main.tsx:12:3',
    );
  });

  it('replaces the user name of a Unix home folder', () => {
    expect(redactForLog('/home/jane/.local/share/app')).toBe('/home/{user}/.local/share/app');
    expect(redactForLog('/Users/jane/Library')).toBe('/Users/{user}/Library');
  });

  it('replaces the account id of an archive path and keeps the match file', () => {
    expect(redactForLog(String.raw`forbidden path: archive\123456789\61234567.zst`)).toBe(
      String.raw`forbidden path: archive\{account_id}\61234567.zst`,
    );
    expect(redactForLog('archive/42/7.zst')).toBe('archive/{account_id}/7.zst');
  });

  it('replaces a 64-bit Steam id', () => {
    expect(redactForLog('https://steamcommunity.com/openid/id/76561198000000001 rejected')).toBe(
      'https://steamcommunity.com/openid/id/{steam_id} rejected',
    );
  });

  it('leaves a text without any of them as it is', () => {
    const text = 'network error: connection reset (match 61234567, step decode)';
    expect(redactForLog(text)).toBe(text);
  });
});
