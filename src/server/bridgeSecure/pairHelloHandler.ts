// 配对请求帧的校验与上下文构建

import { buildAad, buildAId } from '../../shared/secureBridge';
import type { ExtensionAttestationVerifier } from './attestation';
import type { AttestationFailureReason } from './attestationPolicy';
import type { BridgeBrowser, PairErrorCode } from './frames';
import { pairAcceptFrameSchema, pairHelloFrameSchema } from './frames';
import type { PairingCodeService } from './pairingCodeService';
import { BRIDGE_PROTOCOL_VERSION } from './protocol';

/** 配对请求上下文 */
export interface PairHelloContext {
  /** 一次性 nonce */
  pairNonce: string;
  /** 已验证来源 */
  verifiedOrigin: string;
  /** 来源对应扩展 ID */
  expectedExtensionId: string;
  /** 来源对应浏览器 */
  browser: BridgeBrowser;
  /** 服务实例标识 */
  instanceId: string;
  /** 配对码服务 */
  pairingCodes: PairingCodeService;
  /** 会话标识 */
  sessionId: string;
  /** attestation 校验器，未配置时关闭校验 */
  attestation: ExtensionAttestationVerifier;
}

/** 配对请求处理结果 */
export type PairHelloResult =
  | {
      ok: true;
      code: string;
      hello: {
        clientInstallationId: string;
        aId: Uint8Array;
        aad: Uint8Array;
      };
      accept: object;
    }
  | { ok: false; code: PairErrorCode };

/**
 * 校验配对请求并占用配对码
 * @param body 原始帧
 * @param context 上下文
 * @returns 处理结果
 */
export const handlePairHello = (
  body: unknown,
  context: PairHelloContext,
): PairHelloResult => {
  const parsed = pairHelloFrameSchema.safeParse(body);
  if (!parsed.success) {
    return { ok: false, code: 'protocolViolation' };
  }
  const frame = parsed.data;
  if (frame.protocolVersion !== BRIDGE_PROTOCOL_VERSION) {
    return { ok: false, code: 'unsupportedVersion' };
  }
  if (frame.browser !== context.browser) {
    return { ok: false, code: 'protocolViolation' };
  }
  // 声明的扩展 ID 必须与已验证来源绑定，拒绝伪造身份
  if (frame.claimedExtensionId !== context.expectedExtensionId) {
    return { ok: false, code: 'protocolViolation' };
  }
  // 配置受信密钥后必须通过签名校验，禁止静默降级
  const attestation = context.attestation.verify({
    proof: frame.attestation,
    nonce: context.pairNonce,
    origin: context.verifiedOrigin,
    extensionId: frame.claimedExtensionId,
  });
  if (!attestation.ok) {
    return { ok: false, code: mapAttestationFailure(attestation.reason) };
  }
  const begin = context.pairingCodes.claim(context.sessionId);
  if (!begin.ok) {
    return { ok: false, code: mapBeginFailure(begin.reason) };
  }
  let hello: {
    clientInstallationId: string;
    aId: Uint8Array;
    aad: Uint8Array;
  };
  try {
    hello = {
      clientInstallationId: frame.clientInstallationId,
      aId: buildAId({
        browser: frame.browser,
        verifiedOrigin: context.verifiedOrigin,
        extensionId: frame.claimedExtensionId,
        clientInstallationId: frame.clientInstallationId,
      }),
      aad: buildAad({
        protocolVersion: BRIDGE_PROTOCOL_VERSION,
        pairNonce: context.pairNonce,
        bindingKey: null,
        digest: null,
      }),
    };
  } catch {
    return { ok: false, code: 'pairingFailed' };
  }
  const accept = {
    type: 'pairAccept',
    protocolVersion: BRIDGE_PROTOCOL_VERSION,
    instanceId: context.instanceId,
  };
  if (!pairAcceptFrameSchema.safeParse(accept).success) {
    return { ok: false, code: 'pairingFailed' };
  }
  return { ok: true, code: begin.code, hello, accept };
};

/** 将 attestation 失败原因映射为配对错误码 */
const mapAttestationFailure = (
  reason: AttestationFailureReason,
): PairErrorCode => {
  switch (reason) {
    case 'required':
      return 'attestationRequired';
    case 'expired':
      return 'attestationExpired';
    case 'replayed':
      return 'attestationReplayed';
    case 'rate-limited':
      return 'attestationRateLimited';
    default:
      return 'attestationInvalid';
  }
};

/** 将配对码占用失败映射为错误码 */
const mapBeginFailure = (
  reason: 'unknown' | 'expired' | 'busy' | 'locked',
): PairErrorCode => {
  switch (reason) {
    case 'unknown':
      return 'codeMismatch';
    case 'expired':
      return 'expired';
    case 'busy':
      return 'busy';
    case 'locked':
      return 'rateLimited';
  }
};
