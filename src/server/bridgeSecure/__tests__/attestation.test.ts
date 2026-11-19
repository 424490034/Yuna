/**
 * @jest-environment node
 */

import { toBase64Url } from '../../../shared/secureBridge';
import {
  ATTESTATION_CLOCK_SKEW_MS,
  ATTESTATION_NONCE_TTL_MS,
} from '../attestationPolicy';
import {
  BASE_NOW,
  EXTENSION_ID,
  ORIGIN,
  OTHER_ORIGIN,
  createProof,
  createVerifier,
  verifyValid,
} from './helpers/attestationFixtures';

describe('远程扩展 attestation 校验', () => {
  it('接受合法 Ed25519 与 HMAC-SHA256 签名', () => {
    const ed = createVerifier();
    expect(verifyValid(ed.verifier, 'nonce-ed')).toMatchObject({
      ok: true,
      enabled: true,
      algorithm: 'ed25519',
    });
    const hmac = createVerifier();
    hmac.verifier.trackNonce('nonce-hmac');
    expect(
      hmac.verifier.verify({
        proof: createProof({
          nonce: 'nonce-hmac',
          timestampMs: BASE_NOW,
          algorithm: 'hmac-sha256',
        }),
        nonce: 'nonce-hmac',
        origin: ORIGIN,
        extensionId: EXTENSION_ID,
      }),
    ).toMatchObject({ ok: true, algorithm: 'hmac-sha256' });
  });

  it('拒绝伪造签名与未知密钥', () => {
    const forged = createVerifier();
    forged.verifier.trackNonce('nonce-forged');
    const proof = createProof({ nonce: 'nonce-forged', timestampMs: BASE_NOW });
    expect(
      forged.verifier.verify({
        proof: { ...proof, signature: toBase64Url(new Uint8Array(64)) },
        nonce: 'nonce-forged',
        origin: ORIGIN,
        extensionId: EXTENSION_ID,
      }),
    ).toEqual({ ok: false, reason: 'signature-invalid' });
    expect(forged.audits).toHaveLength(1);

    const unknown = createVerifier();
    unknown.verifier.trackNonce('nonce-unknown');
    expect(
      unknown.verifier.verify({
        proof: createProof({
          nonce: 'nonce-unknown',
          timestampMs: BASE_NOW,
          keyId: 'missing',
        }),
        nonce: 'nonce-unknown',
        origin: ORIGIN,
        extensionId: EXTENSION_ID,
      }),
    ).toEqual({ ok: false, reason: 'unknown-key' });
  });

  it('拒绝来源或扩展 ID 与签名不一致', () => {
    const originMismatch = createVerifier();
    originMismatch.verifier.trackNonce('nonce-origin');
    expect(
      originMismatch.verifier.verify({
        proof: createProof({
          nonce: 'nonce-origin',
          timestampMs: BASE_NOW,
          signedOrigin: OTHER_ORIGIN,
        }),
        nonce: 'nonce-origin',
        origin: ORIGIN,
        extensionId: EXTENSION_ID,
      }),
    ).toEqual({ ok: false, reason: 'signature-invalid' });

    const idMismatch = createVerifier();
    idMismatch.verifier.trackNonce('nonce-id');
    expect(
      idMismatch.verifier.verify({
        proof: createProof({
          nonce: 'nonce-id',
          timestampMs: BASE_NOW,
          signedExtensionId: 'b'.repeat(32),
        }),
        nonce: 'nonce-id',
        origin: ORIGIN,
        extensionId: EXTENSION_ID,
      }),
    ).toEqual({ ok: false, reason: 'signature-invalid' });
  });

  it('拒绝 nonce 重放', () => {
    const context = createVerifier();
    expect(verifyValid(context.verifier, 'nonce-replay').ok).toBe(true);
    expect(
      context.verifier.verify({
        proof: createProof({ nonce: 'nonce-replay', timestampMs: BASE_NOW }),
        nonce: 'nonce-replay',
        origin: ORIGIN,
        extensionId: EXTENSION_ID,
      }),
    ).toEqual({ ok: false, reason: 'replayed' });
  });

  it('拒绝过期 nonce 与超出时间窗的签名', () => {
    const expired = createVerifier();
    expired.verifier.trackNonce('nonce-expired');
    expired.advance(ATTESTATION_NONCE_TTL_MS + 1);
    expect(
      expired.verifier.verify({
        proof: createProof({
          nonce: 'nonce-expired',
          timestampMs: BASE_NOW + ATTESTATION_NONCE_TTL_MS + 1,
        }),
        nonce: 'nonce-expired',
        origin: ORIGIN,
        extensionId: EXTENSION_ID,
      }),
    ).toEqual({ ok: false, reason: 'expired' });

    const skewed = createVerifier();
    skewed.verifier.trackNonce('nonce-skew');
    expect(
      skewed.verifier.verify({
        proof: createProof({
          nonce: 'nonce-skew',
          timestampMs: BASE_NOW - ATTESTATION_CLOCK_SKEW_MS - 1,
        }),
        nonce: 'nonce-skew',
        origin: ORIGIN,
        extensionId: EXTENSION_ID,
      }),
    ).toEqual({ ok: false, reason: 'expired' });
  });
});
