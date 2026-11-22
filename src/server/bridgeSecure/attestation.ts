// 远程扩展 attestation 签名校验、nonce 防重放与失败限流

import {
  createHmac,
  createPublicKey,
  timingSafeEqual,
  verify,
  type KeyObject,
} from 'node:crypto';
import { fromBase64Url } from '../../shared/secureBridge';
import type { AttestationAlgorithm, AttestationProof } from './frames';
import { AttestationFailureGuard } from './attestationFailureGuard';
import {
  ATTESTATION_CLOCK_SKEW_MS,
  ATTESTATION_FAILURE_LIMIT,
  ATTESTATION_FAILURE_WINDOW_MS,
  ATTESTATION_LOCKOUT_MS,
  ATTESTATION_NONCE_TTL_MS,
  buildAttestationPayload,
  type AttestationFailureReason,
  type AttestationVerifyInput,
  type AttestationVerifyResult,
  type ExtensionAttestationOptions,
  type ExtensionAttestationStatus,
} from './attestationPolicy';

/** Ed25519 签名字节数 */
const ED25519_SIGNATURE_BYTES = 64;
/** HMAC-SHA256 签名字节数 */
const HMAC_SIGNATURE_BYTES = 32;

/** 远程扩展 attestation 校验器 */
export class ExtensionAttestationVerifier {
  /** 注入时钟 */
  private readonly now: () => number;
  /** 允许时钟偏差 */
  private readonly clockSkewMs: number;
  /** nonce 保留时长 */
  private readonly nonceTtlMs: number;
  /** 失败限流器 */
  private readonly failureGuard: AttestationFailureGuard;
  /** 受信 Ed25519 公钥 */
  private readonly publicKeys = new Map<string, KeyObject>();
  /** 受信 HMAC 密钥 */
  private readonly sharedSecrets = new Map<string, Buffer>();
  /** 已签发未使用的 nonce */
  private readonly nonceExpiries = new Map<string, number>();
  /** 已使用 nonce 的防重放墓碑 */
  private readonly usedNonces = new Map<string, number>();
  /** 失败审计回调 */
  private readonly audit?: ExtensionAttestationOptions['audit'];

  constructor(options: ExtensionAttestationOptions = {}) {
    this.now = options.now ?? Date.now;
    this.clockSkewMs = options.clockSkewMs ?? ATTESTATION_CLOCK_SKEW_MS;
    this.nonceTtlMs = options.nonceTtlMs ?? ATTESTATION_NONCE_TTL_MS;
    this.failureGuard = new AttestationFailureGuard(
      options.failureWindowMs ?? ATTESTATION_FAILURE_WINDOW_MS,
      options.failureLimit ?? ATTESTATION_FAILURE_LIMIT,
      options.lockoutMs ?? ATTESTATION_LOCKOUT_MS,
    );
    this.audit = options.audit;
    for (const entry of options.policy?.publicKeys ?? []) {
      this.publicKeys.set(
        entry.keyId,
        createPublicKey({
          key: { kty: 'OKP', crv: 'Ed25519', x: entry.publicKey },
          format: 'jwk',
        }),
      );
    }
    for (const entry of options.policy?.sharedSecrets ?? []) {
      this.sharedSecrets.set(
        entry.keyId,
        Buffer.from(fromBase64Url(entry.secret)),
      );
    }
  }

  /** 是否启用签名校验 */
  get enabled(): boolean {
    return this.publicKeys.size > 0 || this.sharedSecrets.size > 0;
  }

  /** 登记新签发的 nonce */
  trackNonce(nonce: string): void {
    if (!this.enabled) {
      return;
    }
    this.nonceExpiries.set(nonce, this.now() + this.nonceTtlMs);
  }

  /**
   * 校验扩展 attestation
   * @param input 校验输入
   * @returns 校验结果
   */
  verify(input: AttestationVerifyInput): AttestationVerifyResult {
    if (!this.enabled) {
      return { ok: true, enabled: false };
    }
    const now = this.now();
    this.sweep(now);
    if (this.isLocked(input.origin, now)) {
      return this.reject(input, 'rate-limited', false);
    }
    const proof = input.proof;
    if (!proof) {
      return this.reject(input, 'required', true, proof);
    }
    if (this.usedNonces.has(input.nonce)) {
      return this.reject(input, 'replayed', true, proof);
    }
    const nonceExpiry = this.nonceExpiries.get(input.nonce);
    if (nonceExpiry === undefined || nonceExpiry <= now) {
      this.nonceExpiries.delete(input.nonce);
      return this.reject(input, 'expired', true, proof);
    }
    if (Math.abs(now - proof.timestampMs) > this.clockSkewMs) {
      return this.reject(input, 'expired', true, proof);
    }
    const material = this.resolveMaterial(proof);
    if (material === null) {
      return this.reject(input, 'unknown-key', true, proof);
    }
    const payload = buildAttestationPayload({
      nonce: input.nonce,
      origin: input.origin,
      extensionId: input.extensionId,
      timestampMs: proof.timestampMs,
    });
    if (!this.signatureMatches(proof, material, payload)) {
      return this.reject(input, 'signature-invalid', true, proof);
    }
    this.usedNonces.set(input.nonce, nonceExpiry);
    this.nonceExpiries.delete(input.nonce);
    this.failureGuard.reset(input.origin);
    return {
      ok: true,
      enabled: true,
      keyId: proof.keyId ?? 'default',
      algorithm: proof.algorithm,
    };
  }

  /** 当前 attestation 状态 */
  status(): ExtensionAttestationStatus {
    const now = this.now();
    this.sweep(now);
    const algorithms: AttestationAlgorithm[] = [];
    if (this.publicKeys.size > 0) {
      algorithms.push('ed25519');
    }
    if (this.sharedSecrets.size > 0) {
      algorithms.push('hmac-sha256');
    }
    return {
      enabled: this.enabled,
      required: this.enabled,
      algorithms,
      trustedKeys: this.publicKeys.size + this.sharedSecrets.size,
      lockedOrigins: this.failureGuard.lockedOrigins(now),
    };
  }

  /** 按签名算法解析密钥或共享密钥 */
  private resolveMaterial(
    proof: AttestationProof,
  ): KeyObject | Buffer | null {
    const keyId = proof.keyId ?? 'default';
    if (proof.algorithm === 'ed25519') {
      return this.publicKeys.get(keyId) ?? null;
    }
    return this.sharedSecrets.get(keyId) ?? null;
  }

  /** 校验签名，格式错误统一视为签名无效 */
  private signatureMatches(
    proof: AttestationProof,
    material: KeyObject | Buffer,
    payload: string,
  ): boolean {
    try {
      const presented = Buffer.from(fromBase64Url(proof.signature));
      const data = Buffer.from(payload, 'utf8');
      if (proof.algorithm === 'ed25519') {
        if (presented.length !== ED25519_SIGNATURE_BYTES) {
          return false;
        }
        return material instanceof Buffer
          ? false
          : verify(null, data, material, presented);
      }
      if (
        presented.length !== HMAC_SIGNATURE_BYTES ||
        !(material instanceof Buffer)
      ) {
        return false;
      }
      const expected = createHmac('sha256', material).update(data).digest();
      return timingSafeEqual(expected, presented);
    } catch {
      return false;
    }
  }

  /** 判断来源是否处于失败锁定 */
  private isLocked(origin: string, now: number): boolean {
    return this.failureGuard.isLocked(origin, now);
  }

  /** 记录一次失败并触发审计 */
  private reject(
    input: {
      proof?: AttestationProof;
      origin: string;
      extensionId: string;
    },
    reason: AttestationFailureReason,
    recordFailure = true,
    proof = input.proof,
  ): AttestationVerifyResult {
    const now = this.now();
    if (recordFailure) {
      this.failureGuard.record(input.origin, now);
    }
    this.audit?.({
      at: now,
      outcome: 'failure',
      origin: input.origin,
      extensionId: input.extensionId,
      keyId: proof?.keyId,
      algorithm: proof?.algorithm,
      reason,
    });
    return { ok: false, reason };
  }

  /** 清理过期 nonce、重放墓碑与失败统计 */
  private sweep(now: number): void {
    for (const [nonce, expiry] of this.nonceExpiries) {
      if (expiry <= now) {
        this.nonceExpiries.delete(nonce);
      }
    }
    for (const [nonce, expiry] of this.usedNonces) {
      if (expiry <= now) {
        this.usedNonces.delete(nonce);
      }
    }
    this.failureGuard.sweep(now);
  }
}
