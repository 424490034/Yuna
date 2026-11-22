import {
  computePublicB,
  drawScalar,
  EDWARDS25519_GROUP,
  sharedFromB,
} from '../../../shared/secureBridge/spake2';
import {
  buildAId,
  buildBId,
  buildTT,
  confirmationMacs,
  keySchedule,
} from '../../../shared/secureBridge/transcript';
import type { StoredTrustedClient } from './types';
import { buildSecureAad, deriveTokenScalar } from './wsSecureFrames';

/** 服务端 PAKE 结果 */
export interface LocalPakeResult {
  /** 服务端公开份额 */
  pB: Uint8Array;
  /** 配对流量密钥 */
  ke: Uint8Array;
  /** 期望的客户端确认值 */
  expectedC: Uint8Array;
  /** 服务端确认值 */
  cB: Uint8Array;
}

/** 服务端 PAKE 输入 */
export interface LocalPakeInput {
  /** 已认证客户端 */
  client: StoredTrustedClient;
  /** 每连接随机 nonce */
  pairNonce: string;
  /** 服务实例标识 */
  instanceId: string;
  /** 客户端份额 */
  share: Uint8Array;
  /** 随机源 */
  randomBytes: (length: number) => Uint8Array;
}

/**
 * 计算服务端 SPAKE2 份额与确认密钥
 * @param input 输入
 * @returns PAKE 结果
 */
export const createLocalPake = async (
  input: LocalPakeInput,
): Promise<LocalPakeResult> => {
  const w = await deriveTokenScalar(input.client.tokenHash, input.pairNonce);
  const y = drawScalar(EDWARDS25519_GROUP.order, input.randomBytes);
  const pB = computePublicB(w, y);
  const sharedSecret = sharedFromB({ w, y, peerShare: input.share });
  const aId = buildAId({
    browser: input.client.browser,
    verifiedOrigin: input.client.origin,
    extensionId: input.client.extensionId,
    clientInstallationId: input.client.installationId,
  });
  const bId = buildBId(input.instanceId);
  const aad = buildSecureAad({
    pairNonce: input.pairNonce,
    clientId: input.client.id,
    origin: input.client.origin,
  });
  const tt = buildTT({
    aId,
    bId,
    pA: input.share,
    pB,
    sharedSecret,
    w,
  });
  const keys = keySchedule(tt, aad);
  const macs = confirmationMacs(keys.KcA, keys.KcB, tt);
  return { pB, ke: keys.Ke, expectedC: macs.cA, cB: macs.cB };
};
