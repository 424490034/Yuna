// 服务端 SPAKE2 份额计算与确认密钥派生

import {
  EDWARDS25519_GROUP,
  buildTT,
  computePublicB,
  confirmationMacs,
  drawScalar,
  keySchedule,
  sharedFromB,
} from '../../shared/secureBridge';

/** 服务端 PAKE 结果 */
export interface ServerPakeResult {
  /** 服务端公开份额 */
  pB: Uint8Array;
  /** 转录哈希 */
  tt: Uint8Array;
  /** 加密密钥 */
  ke: Uint8Array;
  /** 期望的客户端确认 MAC */
  expectedCA: Uint8Array;
  /** 服务端确认 MAC */
  cB: Uint8Array;
}

/** 服务端 SPAKE2 输入 */
export interface ServerPakeInput {
  /** 配对码派生标量 */
  w: bigint;
  /** 客户端公开份额 */
  pA: Uint8Array;
  /** 客户端身份串 */
  aId: Uint8Array;
  /** 服务端身份串 */
  bId: Uint8Array;
  /** 附加数据 */
  aad: Uint8Array;
  /** 随机源 */
  random: (length: number) => Uint8Array;
}

/**
 * 计算服务端公开份额与确认密钥
 * @param input SPAKE2 输入
 * @returns 服务端份额与密钥
 */
export const createServerPake = (input: ServerPakeInput): ServerPakeResult => {
  const y = drawScalar(EDWARDS25519_GROUP.order, input.random);
  const pB = computePublicB(input.w, y);
  const sharedSecret = sharedFromB({
    w: input.w,
    y,
    peerShare: input.pA,
  });
  const tt = buildTT({
    aId: input.aId,
    bId: input.bId,
    pA: input.pA,
    pB,
    sharedSecret,
    w: input.w,
  });
  const keys = keySchedule(tt, input.aad);
  const macs = confirmationMacs(keys.KcA, keys.KcB, tt);
  return {
    pB,
    tt,
    ke: keys.Ke,
    expectedCA: macs.cA,
    cB: macs.cB,
  };
};
