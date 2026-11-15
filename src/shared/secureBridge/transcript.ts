// 配对握手身份、附加数据、转录哈希与确认密钥派生
// 字段顺序一旦变化双方就会静默失同步，因此布局不可调整

import { utf8ToBytes } from '@noble/hashes/utils.js';
import { concat, enc, hkdf32, hmacSha256, sha256, u32be } from './canonical';
import {
  B_ID_ROLE,
  CONFIRMATION_KEYS_LABEL,
  LABEL_A_ID,
  LABEL_B_ID,
  PAIR_TRAFFIC_INFO_C2S,
  PAIR_TRAFFIC_INFO_S2C,
  PAIR_TRAFFIC_SALT,
  PROTOCOL_ID,
} from './protocol';
import { encodeScalar } from './spake2';

const EMPTY = new Uint8Array(0);

/** 客户端身份输入 */
export interface ClientIdentityInput {
  browser: string;
  verifiedOrigin: string;
  extensionId: string;
  clientInstallationId: string;
}

/** 计算 A_id，绑定协议标识、客户端标签与扩展身份 */
export function buildAId(input: ClientIdentityInput): Uint8Array {
  return concat(
    enc(PROTOCOL_ID),
    enc(LABEL_A_ID),
    enc(input.browser),
    enc(input.verifiedOrigin),
    enc(input.extensionId),
    enc(input.clientInstallationId),
  );
}

/** 计算 B_id，绑定协议标识、服务端标签与实例标识 */
export function buildBId(instanceId: string): Uint8Array {
  return concat(
    enc(PROTOCOL_ID),
    enc(LABEL_B_ID),
    enc(B_ID_ROLE),
    enc(instanceId),
  );
}

/** 附加数据输入 */
export interface AadInput {
  protocolVersion: number;
  pairNonce: string;
  bindingKey: Uint8Array | null;
  digest: Uint8Array | null;
}

/** 计算 AAD；缺失字段以空串编码，保证双方长度一致 */
export function buildAad(input: AadInput): Uint8Array {
  return concat(
    u32be(input.protocolVersion),
    enc(input.pairNonce),
    enc(input.bindingKey ?? EMPTY),
    enc(input.digest ?? EMPTY),
  );
}

/** 转录哈希输入 */
export interface TranscriptInput {
  aId: Uint8Array;
  bId: Uint8Array;
  pA: Uint8Array;
  pB: Uint8Array;
  sharedSecret: Uint8Array;
  w: bigint;
}

/** 计算 TT = enc(A_id) ‖ enc(B_id) ‖ enc(pA) ‖ enc(pB) ‖ enc(K) ‖ enc(I2OSP(w,32)) */
export function buildTT(input: TranscriptInput): Uint8Array {
  return concat(
    enc(input.aId),
    enc(input.bId),
    enc(input.pA),
    enc(input.pB),
    enc(input.sharedSecret),
    enc(encodeScalar(input.w)),
  );
}

/** 调度结果：加密密钥、确认密钥与两侧确认键 */
export interface KeySchedule {
  Ke: Uint8Array;
  Ka: Uint8Array;
  KcA: Uint8Array;
  KcB: Uint8Array;
}

/** 由 TT 与 AAD 派生 Ke/Ka 以及两侧确认键 */
export function keySchedule(tt: Uint8Array, aad: Uint8Array): KeySchedule {
  const digest = sha256(tt);
  const ka = digest.slice(16);
  const confirmation = hkdf32(
    ka,
    EMPTY,
    concat(utf8ToBytes(CONFIRMATION_KEYS_LABEL), aad),
  );
  return {
    Ke: digest.slice(0, 16),
    Ka: ka,
    KcA: confirmation.slice(0, 16),
    KcB: confirmation.slice(16),
  };
}

/** 确认 MAC 结果 */
export interface ConfirmationMacs {
  cA: Uint8Array;
  cB: Uint8Array;
}

/** 计算两侧确认 MAC */
export function confirmationMacs(
  kcA: Uint8Array,
  kcB: Uint8Array,
  tt: Uint8Array,
): ConfirmationMacs {
  return {
    cA: hmacSha256(kcA, tt),
    cB: hmacSha256(kcB, tt),
  };
}

/** 由 Ke 派生配对会话双向流量密钥 */
export function pairTrafficKeys(ke: Uint8Array): {
  kC2S: Uint8Array;
  kS2C: Uint8Array;
} {
  const salt = utf8ToBytes(PAIR_TRAFFIC_SALT);
  return {
    kC2S: hkdf32(ke, salt, utf8ToBytes(PAIR_TRAFFIC_INFO_C2S)),
    kS2C: hkdf32(ke, salt, utf8ToBytes(PAIR_TRAFFIC_INFO_S2C)),
  };
}
