// 重连记录、双向挑战响应 MAC 与重连流量密钥
// 重连阶段与配对阶段使用不同标签，避免密钥材料跨阶段复用

import { utf8ToBytes } from '@noble/hashes/utils.js';
import { concat, enc, hkdf32, hmacSha256, u32be } from './canonical';
import {
  LABEL_RECONNECT,
  MAC_CLIENT_LABEL,
  MAC_SERVER_LABEL,
  PROTOCOL_ID,
  TRAFFIC_INFO_C2S,
  TRAFFIC_INFO_S2C,
} from './protocol';

/** 重连记录输入 */
export interface ReconnectTranscriptInput {
  protocolVersion: number;
  credentialId: string;
  browser: string;
  verifiedOrigin: string;
  instanceId: string;
}

/** 计算 RT = enc(协议标识) ‖ enc(重连标签) ‖ u32be(版本) ‖ 各绑定字段 */
export function buildRT(input: ReconnectTranscriptInput): Uint8Array {
  return concat(
    enc(PROTOCOL_ID),
    enc(LABEL_RECONNECT),
    u32be(input.protocolVersion),
    enc(input.credentialId),
    enc(input.browser),
    enc(input.verifiedOrigin),
    enc(input.instanceId),
  );
}

/** 重连 MAC 计算输入 */
export interface ReconnectMacInput {
  mutualKey: Uint8Array;
  serverNonce: Uint8Array;
  clientNonce: Uint8Array;
  transcript: Uint8Array;
}

/** 计算客户端重连 MAC */
export function reconnectMacClient(input: ReconnectMacInput): Uint8Array {
  return hmacSha256(
    input.mutualKey,
    concat(
      utf8ToBytes(MAC_CLIENT_LABEL),
      input.serverNonce,
      input.clientNonce,
      input.transcript,
    ),
  );
}

/** 计算服务端重连 MAC */
export function reconnectMacServer(input: ReconnectMacInput): Uint8Array {
  return hmacSha256(
    input.mutualKey,
    concat(
      utf8ToBytes(MAC_SERVER_LABEL),
      input.serverNonce,
      input.clientNonce,
      input.transcript,
    ),
  );
}

/** 由交互密钥与双方随机串派生重连双向流量密钥 */
export function reconnectTrafficKeys(
  mutualKey: Uint8Array,
  serverNonce: Uint8Array,
  clientNonce: Uint8Array,
): { kC2S: Uint8Array; kS2C: Uint8Array } {
  const salt = concat(serverNonce, clientNonce);
  return {
    kC2S: hkdf32(mutualKey, salt, utf8ToBytes(TRAFFIC_INFO_C2S)),
    kS2C: hkdf32(mutualKey, salt, utf8ToBytes(TRAFFIC_INFO_S2C)),
  };
}
