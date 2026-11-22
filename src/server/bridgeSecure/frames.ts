// 远程扩展桥的握手帧结构定义

import { z } from 'zod';
import { fromBase64Url } from '../../shared/secureBridge';

/** 判断字符串是否为纯 ASCII */
const isAscii = (value: string): boolean => {
  for (let index = 0; index < value.length; index += 1) {
    if (value.charCodeAt(index) > 0x7f) {
      return false;
    }
  }
  return true;
};

/** ASCII 字符串字段 */
const asciiString = (): z.ZodString =>
  z.string().refine(isAscii, { message: 'must be ASCII-only' });

/** 指定长度的无填充 base64url 字段 */
const base64UrlBytes = (byteLength: number): z.ZodString =>
  z.string().refine(
    (value) => {
      try {
        return fromBase64Url(value).length === byteLength;
      } catch {
        return false;
      }
    },
    { message: `must be canonical base64url of ${byteLength} bytes` },
  );

/** 协议版本字段 */
const protocolVersionField = z.number().int().min(0).max(0xffff_ffff);

/** 扩展浏览器类型 */
export const bridgeBrowserSchema = z.enum(['chromium', 'firefox']);

/** 扩展浏览器类型 */
export type BridgeBrowser = z.infer<typeof bridgeBrowserSchema>;

/** 扩展 attestation 签名算法 */
export const attestationAlgorithmSchema = z.enum(['ed25519', 'hmac-sha256']);

/** 扩展 attestation 签名算法 */
export type AttestationAlgorithm = z.infer<typeof attestationAlgorithmSchema>;

/** 扩展 attestation 签名帧 */
export const attestationProofSchema = z
  .object({
    algorithm: attestationAlgorithmSchema,
    keyId: asciiString().min(1).max(64).optional(),
    timestampMs: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    signature: asciiString().min(1).max(512),
  })
  .strict();

/** 扩展 attestation 签名帧 */
export type AttestationProof = z.infer<typeof attestationProofSchema>;

/** 配对请求帧 */
export const pairHelloFrameSchema = z
  .object({
    type: z.literal('pairHello'),
    protocolVersion: protocolVersionField,
    browser: bridgeBrowserSchema,
    claimedExtensionId: asciiString().min(1).max(256),
    clientInstallationId: asciiString().min(1).max(256),
    attestation: attestationProofSchema.optional(),
  })
  .strict();

/** 配对接受帧 */
export const pairAcceptFrameSchema = z
  .object({
    type: z.literal('pairAccept'),
    protocolVersion: protocolVersionField,
    instanceId: asciiString().min(1).max(256),
  })
  .strict();

/** 客户端 PAKE 份额帧 */
export const pakeAFrameSchema = z
  .object({
    type: z.literal('pakeA'),
    pA: base64UrlBytes(32),
  })
  .strict();

/** 服务端 PAKE 份额帧 */
export const pakeBFrameSchema = z
  .object({
    type: z.literal('pakeB'),
    pB: base64UrlBytes(32),
  })
  .strict();

/** 客户端确认帧 */
export const confirmAFrameSchema = z
  .object({
    type: z.literal('confirmA'),
    cA: base64UrlBytes(32),
  })
  .strict();

/** 服务端确认帧 */
export const confirmBFrameSchema = z
  .object({
    type: z.literal('confirmB'),
    cB: base64UrlBytes(32),
  })
  .strict();

/** 凭证下发帧 */
export const credentialOfferFrameSchema = z
  .object({
    type: z.literal('credentialOffer'),
    credentialId: asciiString().min(1).max(128),
    mutualKey: base64UrlBytes(32),
  })
  .strict();

/** 凭证确认帧 */
export const credentialAckFrameSchema = z
  .object({
    type: z.literal('credentialAck'),
    credentialId: asciiString().min(1).max(128),
  })
  .strict();

/** 凭证提交帧 */
export const credentialCommittedFrameSchema = z
  .object({ type: z.literal('credentialCommitted') })
  .strict();

/** 重连挑战帧 */
export const reconnectChallengeFrameSchema = z
  .object({
    type: z.literal('reconnectChallenge'),
    protocolVersion: protocolVersionField,
    S: base64UrlBytes(32),
  })
  .strict();

/** 重连响应帧 */
export const reconnectResponseFrameSchema = z
  .object({
    type: z.literal('reconnectResponse'),
    credentialId: asciiString().min(1).max(128),
    C: base64UrlBytes(32),
    mac: base64UrlBytes(32),
  })
  .strict();

/** 重连接受帧 */
export const reconnectAcceptFrameSchema = z
  .object({
    type: z.literal('reconnectAccept'),
    mac: base64UrlBytes(32),
  })
  .strict();

/** 配对错误码 */
export const PAIR_ERROR_CODES = [
  'unsupportedVersion',
  'busy',
  'rateLimited',
  'codeMismatch',
  'expired',
  'authFailed',
  'protocolViolation',
  'pairingFailed',
  'attestationRequired',
  'attestationInvalid',
  'attestationExpired',
  'attestationReplayed',
  'attestationRateLimited',
] as const;

/** 配对错误码 */
export type PairErrorCode = (typeof PAIR_ERROR_CODES)[number];

/** 配对错误帧 */
export const pairErrorFrameSchema = z
  .object({
    type: z.literal('pairError'),
    code: z.enum(PAIR_ERROR_CODES),
    attemptsRemaining: z.number().int().min(0).optional(),
  })
  .strict();

/** 通用帧类型判别外壳 */
export const frameEnvelopeSchema = z.object({ type: z.string() });

/** 信封内 JSON-RPC 请求帧 */
export const bridgeRequestFrameSchema = z
  .object({
    type: z.literal('request'),
    id: z.union([z.string(), z.number()]),
    method: z.string().min(1).max(256),
    params: z.unknown().optional(),
  })
  .strict();

/** 信封内 JSON-RPC 请求帧 */
export type BridgeRequestFrame = z.infer<typeof bridgeRequestFrameSchema>;
