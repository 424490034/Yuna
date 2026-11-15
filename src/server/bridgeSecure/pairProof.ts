// 配对阶段的 PAKE 份额与确认 MAC 计算

import { timingSafeEqual } from 'node:crypto';
import {
  EDWARDS25519_GROUP,
  IdentityKError,
  deriveW,
  fromBase64Url,
  toBase64Url,
} from '../../shared/secureBridge';
import { createServerPake } from './pairCrypto';

/** 单轮 PAKE 状态 */
export interface PairPakeState {
  /** 加密密钥 */
  ke: Uint8Array;
  /** 期望的客户端确认 MAC */
  expectedCA: Uint8Array;
  /** 服务端确认 MAC */
  cB: Uint8Array;
}

/** PAKE 计算输入 */
export interface PairPakeInput {
  /** 已匹配的配对码 */
  code: string;
  /** 一次性 nonce */
  pairNonce: string;
  /** 客户端公开份额 */
  pA: string;
  /** 客户端身份串 */
  aId: Uint8Array;
  /** 服务端身份串 */
  bId: Uint8Array;
  /** 附加数据 */
  aad: Uint8Array;
  /** 随机源 */
  random: (length: number) => Uint8Array;
}

/** PAKE 计算失败类型 */
export type PairPakeFailure = 'identity' | 'failed';

/** 配对计算异常 */
export class PairPakeError extends Error {
  constructor(readonly kind: PairPakeFailure) {
    super(kind);
    this.name = 'PairPakeError';
  }
}

/**
 * 计算服务端份额与确认状态
 * @param input PAKE 输入
 * @returns 服务端份额与状态
 */
export const computePairProof = (
  input: PairPakeInput,
): { pB: string; state: PairPakeState } => {
  try {
    const w = deriveW(
      input.code,
      input.pairNonce,
      EDWARDS25519_GROUP.order,
    );
    const result = createServerPake({
      w,
      pA: fromBase64Url(input.pA),
      aId: input.aId,
      bId: input.bId,
      aad: input.aad,
      random: input.random,
    });
    return {
      pB: toBase64Url(result.pB),
      state: {
        ke: result.ke,
        expectedCA: result.expectedCA,
        cB: result.cB,
      },
    };
  } catch (error) {
    throw new PairPakeError(
      error instanceof IdentityKError ? 'identity' : 'failed',
    );
  }
};

/**
 * 常量时间校验客户端确认 MAC
 * @param state PAKE 状态
 * @param cA 客户端确认 MAC
 * @returns 是否匹配
 */
export const confirmationMatches = (
  state: PairPakeState,
  cA: string,
): boolean => {
  try {
    const presented = fromBase64Url(cA);
    return (
      presented.length === state.expectedCA.length &&
      timingSafeEqual(presented, state.expectedCA)
    );
  } catch {
    return false;
  }
};
