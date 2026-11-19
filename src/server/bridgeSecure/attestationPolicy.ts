// 远程扩展 attestation 的常量、类型与签名载荷

import type { RemoteExtensionAttestationPolicy } from '../core/types';
import type { AttestationAlgorithm, AttestationProof } from './frames';

/** attestation 签名载荷标签 */
export const ATTESTATION_PAYLOAD_LABEL = 'yuna-extension-attestation.v1';
/** attestation 允许的时钟偏差（毫秒） */
export const ATTESTATION_CLOCK_SKEW_MS = 120_000;
/** attestation nonce 保留时长（毫秒） */
export const ATTESTATION_NONCE_TTL_MS = 300_000;
/** attestation 失败统计窗口（毫秒） */
export const ATTESTATION_FAILURE_WINDOW_MS = 60_000;
/** attestation 窗口内允许的失败次数 */
export const ATTESTATION_FAILURE_LIMIT = 5;
/** attestation 失败锁定时间（毫秒） */
export const ATTESTATION_LOCKOUT_MS = 30_000;

/** attestation 校验失败原因 */
export type AttestationFailureReason =
  | 'required'
  | 'unknown-key'
  | 'signature-invalid'
  | 'expired'
  | 'replayed'
  | 'rate-limited';

/** attestation 校验结果 */
export type AttestationVerifyResult =
  | {
      ok: true;
      enabled: boolean;
      keyId?: string;
      algorithm?: AttestationAlgorithm;
    }
  | { ok: false; reason: AttestationFailureReason };

/** attestation 失败审计事件 */
export interface AttestationAuditEvent {
  /** 发生时间 */
  at: number;
  /** 固定为失败 */
  outcome: 'failure';
  /** 扩展来源 */
  origin: string;
  /** 扩展标识 */
  extensionId: string;
  /** 密钥标识 */
  keyId?: string;
  /** 签名算法 */
  algorithm?: AttestationAlgorithm;
  /** 失败原因 */
  reason: AttestationFailureReason;
}

/** attestation 校验选项 */
export interface ExtensionAttestationOptions {
  /** 受信密钥策略，未配置时关闭校验 */
  policy?: RemoteExtensionAttestationPolicy;
  /** 注入时钟 */
  now?: () => number;
  /** 允许时钟偏差 */
  clockSkewMs?: number;
  /** nonce 保留时长 */
  nonceTtlMs?: number;
  /** 失败统计窗口 */
  failureWindowMs?: number;
  /** 窗口内失败上限 */
  failureLimit?: number;
  /** 失败锁定时间 */
  lockoutMs?: number;
  /** 失败审计回调 */
  audit?: (event: AttestationAuditEvent) => void;
}

/** 操作员可见的 attestation 状态 */
export interface ExtensionAttestationStatus {
  /** 是否启用 */
  enabled: boolean;
  /** 是否强制签名 */
  required: boolean;
  /** 受信算法 */
  algorithms: AttestationAlgorithm[];
  /** 受信密钥数量 */
  trustedKeys: number;
  /** 当前被锁定的来源数量 */
  lockedOrigins: number;
}

/** attestation 校验输入 */
export interface AttestationVerifyInput {
  /** 扩展提交的签名 */
  proof?: AttestationProof;
  /** 本次连接的一次性 nonce */
  nonce: string;
  /** 已验证来源 */
  origin: string;
  /** 已验证扩展标识 */
  extensionId: string;
}

/**
 * 生成待签名载荷
 * @param input 绑定字段
 * @returns 规范化载荷
 */
export const buildAttestationPayload = (input: {
  nonce: string;
  origin: string;
  extensionId: string;
  timestampMs: number;
}): string =>
  [
    ATTESTATION_PAYLOAD_LABEL,
    `nonce=${input.nonce}`,
    `origin=${input.origin}`,
    `extensionId=${input.extensionId}`,
    `timestampMs=${input.timestampMs}`,
  ].join('\n');
