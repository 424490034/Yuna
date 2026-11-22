// attestation 测试的密钥、签名与可控时钟夹具

import {
  createHmac,
  generateKeyPairSync,
  randomBytes,
  sign,
} from 'node:crypto';
import { toBase64Url } from '../../../../shared/secureBridge';
import type { RemoteExtensionAttestationPolicy } from '../../../core/types';
import { ExtensionAttestationVerifier } from '../../attestation';
import {
  buildAttestationPayload,
  type AttestationAuditEvent,
  type ExtensionAttestationOptions,
} from '../../attestationPolicy';
import type { AttestationProof } from '../../frames';

/** 测试扩展来源 */
export const ORIGIN = `chrome-extension://${'a'.repeat(32)}`;
/** 测试扩展标识 */
export const EXTENSION_ID = 'a'.repeat(32);
/** 另一扩展来源 */
export const OTHER_ORIGIN = `chrome-extension://${'b'.repeat(32)}`;
/** 固定基准时间 */
export const BASE_NOW = 1_700_000_000_000;
/** 测试 Ed25519 密钥对 */
const KEY_PAIR = generateKeyPairSync('ed25519');
/** Ed25519 原始公钥（base64url） */
const PUBLIC_KEY = toBase64Url(
  new Uint8Array(
    KEY_PAIR.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32),
  ),
);
/** 测试共享密钥 */
const SHARED_SECRET = randomBytes(32);
/** 受信策略 */
export const POLICY: RemoteExtensionAttestationPolicy = {
  publicKeys: [{ keyId: 'primary', publicKey: PUBLIC_KEY }],
  sharedSecrets: [
    { keyId: 'shared', secret: toBase64Url(new Uint8Array(SHARED_SECRET)) },
  ],
};

/** 构造可控时钟的校验器 */
export const createVerifier = (
  options: Partial<ExtensionAttestationOptions> = {},
) => {
  let now = BASE_NOW;
  const audits: AttestationAuditEvent[] = [];
  const verifier = new ExtensionAttestationVerifier({
    policy: POLICY,
    now: () => now,
    audit: (event) => audits.push(event),
    ...options,
  });
  return {
    verifier,
    audits,
    setNow: (next: number): void => {
      now = next;
    },
    advance: (ms: number): number => {
      now += ms;
      return now;
    },
  };
};

/** 构造签名帧 */
export const createProof = (input: {
  nonce: string;
  timestampMs: number;
  algorithm?: 'ed25519' | 'hmac-sha256';
  keyId?: string;
  signedOrigin?: string;
  signedExtensionId?: string;
}): AttestationProof => {
  const algorithm = input.algorithm ?? 'ed25519';
  const payload = buildAttestationPayload({
    nonce: input.nonce,
    origin: input.signedOrigin ?? ORIGIN,
    extensionId: input.signedExtensionId ?? EXTENSION_ID,
    timestampMs: input.timestampMs,
  });
  const signature =
    algorithm === 'ed25519'
      ? sign(null, Buffer.from(payload, 'utf8'), KEY_PAIR.privateKey)
      : createHmac('sha256', SHARED_SECRET)
          .update(Buffer.from(payload, 'utf8'))
          .digest();
  return {
    algorithm,
    keyId: input.keyId ?? (algorithm === 'ed25519' ? 'primary' : 'shared'),
    timestampMs: input.timestampMs,
    signature: toBase64Url(new Uint8Array(signature)),
  };
};

/** 执行一次合法签名校验 */
export const verifyValid = (
  verifier: ExtensionAttestationVerifier,
  nonce: string,
): ReturnType<ExtensionAttestationVerifier['verify']> => {
  verifier.trackNonce(nonce);
  return verifier.verify({
    proof: createProof({ nonce, timestampMs: BASE_NOW }),
    nonce,
    origin: ORIGIN,
    extensionId: EXTENSION_ID,
  });
};
