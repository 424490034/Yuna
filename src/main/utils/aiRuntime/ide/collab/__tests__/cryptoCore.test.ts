/**
 * 房间口令派生与 AES-GCM 往返测试。
 */
import {
  createRoomSecrets,
  normalizeDisplayName,
  openJson,
  sealJson,
  verifyRoomPassphrase,
} from '../cryptoCore';

describe('collab crypto', () => {
  it('derives stable verifier and rejects wrong passphrase', () => {
    const secrets = createRoomSecrets('s3cret');
    expect(secrets).toBeDefined();
    if (!secrets) {
      return;
    }
    expect(verifyRoomPassphrase('s3cret', secrets)).toBe(true);
    expect(verifyRoomPassphrase('wrong', secrets)).toBe(false);
    expect(verifyRoomPassphrase('', secrets)).toBe(false);
  });

  it('seals and opens a JSON payload', () => {
    const secrets = createRoomSecrets('passphrase');
    if (!secrets) {
      throw new Error('missing secrets');
    }
    const sealed = sealJson(secrets.key, { hello: 'world', n: 3 });
    expect(openJson<{ hello: string; n: number }>(secrets.key, sealed)).toEqual({ hello: 'world', n: 3 });
  });

  it('throws when opening with the wrong key', () => {
    const first = createRoomSecrets('one');
    const second = createRoomSecrets('two');
    if (!first || !second) {
      throw new Error('missing secrets');
    }
    const sealed = sealJson(first.key, { hello: 'world' });
    expect(() => openJson(second.key, sealed)).toThrow();
  });

  it('normalizes display names', () => {
    expect(normalizeDisplayName('  Alice\u0000  ')).toBe('Alice');
    expect(normalizeDisplayName('')).toBe('guest');
    expect(normalizeDisplayName('x'.repeat(100)).length).toBe(64);
  });
});
