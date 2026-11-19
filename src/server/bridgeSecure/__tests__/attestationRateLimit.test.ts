/**
 * @jest-environment node
 */

import {
  BASE_NOW,
  EXTENSION_ID,
  ORIGIN,
  createProof,
  createVerifier,
} from './helpers/attestationFixtures';

describe('远程扩展 attestation 降级与限流', () => {
  it('未配置受信密钥时保持既有行为', () => {
    const context = createVerifier({ policy: undefined });
    expect(
      context.verifier.verify({
        nonce: 'nonce-disabled',
        origin: ORIGIN,
        extensionId: EXTENSION_ID,
      }),
    ).toEqual({ ok: true, enabled: false });
    expect(context.verifier.status()).toMatchObject({
      enabled: false,
      required: false,
      trustedKeys: 0,
    });
  });

  it('缺少签名时明确拒绝', () => {
    const context = createVerifier();
    context.verifier.trackNonce('nonce-required');
    expect(
      context.verifier.verify({
        nonce: 'nonce-required',
        origin: ORIGIN,
        extensionId: EXTENSION_ID,
      }),
    ).toEqual({ ok: false, reason: 'required' });
  });

  it('连续失败后锁定来源并在锁定结束后恢复', () => {
    const context = createVerifier({ failureLimit: 2, lockoutMs: 1_000 });
    const invalid = (nonce: string): void => {
      context.verifier.trackNonce(nonce);
      expect(
        context.verifier.verify({
          proof: createProof({
            nonce,
            timestampMs: BASE_NOW,
            keyId: 'missing',
          }),
          nonce,
          origin: ORIGIN,
          extensionId: EXTENSION_ID,
        }),
      ).toEqual({ ok: false, reason: 'unknown-key' });
    };
    invalid('nonce-fail-1');
    invalid('nonce-fail-2');
    expect(context.verifier.status().lockedOrigins).toBe(1);
    context.verifier.trackNonce('nonce-locked');
    expect(
      context.verifier.verify({
        proof: createProof({ nonce: 'nonce-locked', timestampMs: BASE_NOW }),
        nonce: 'nonce-locked',
        origin: ORIGIN,
        extensionId: EXTENSION_ID,
      }),
    ).toEqual({ ok: false, reason: 'rate-limited' });
    context.setNow(BASE_NOW + 1_001);
    context.verifier.trackNonce('nonce-recovered');
    expect(
      context.verifier.verify({
        proof: createProof({
          nonce: 'nonce-recovered',
          timestampMs: BASE_NOW + 1_001,
        }),
        nonce: 'nonce-recovered',
        origin: ORIGIN,
        extensionId: EXTENSION_ID,
      }).ok,
    ).toBe(true);
    expect(context.audits.length).toBeGreaterThanOrEqual(3);
  });
});
