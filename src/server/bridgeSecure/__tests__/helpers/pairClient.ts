// 测试客户端的首次配对流程

import {
  DIR_C2S,
  DIR_S2C,
  EDWARDS25519_GROUP,
  EnvelopeOpener,
  EnvelopeSealer,
  buildAad,
  buildAId,
  buildBId,
  buildTT,
  computePublicA,
  confirmationMacs,
  deriveW,
  drawScalar,
  fromBase64Url,
  keySchedule,
  normalizePairingCode,
  pairTrafficKeys,
  sharedFromA,
  toBase64Url,
} from '../../../../shared/secureBridge';
import type { PairErrorCode } from '../../frames';
import { openBridgeClientSocket } from './bridgeSocket';
import { parseObject, readString } from './bridgeMessageQueue';
import type { MessageQueue } from './bridgeMessageQueue';
import type { PairClientOptions, SecureClient } from './clientTypes';
import { testRandom } from './testRandom';

/** 读取配对错误码 */
export const readPairErrorCode = async (
  queue: MessageQueue,
): Promise<PairErrorCode> => {
  const body = parseObject(await queue.nextText());
  if (body.type !== 'pairError') {
    throw new Error('期望 pairError');
  }
  return readString(body, 'code') as PairErrorCode;
};

/** 完成首次配对并返回信封客户端 */
export const pairClient = async (
  options: PairClientOptions,
): Promise<SecureClient> => {
  const { ws, queue } = await openBridgeClientSocket({
    port: options.port,
    path: `/bridge/pair?nonce=${options.nonce}`,
    origin: options.origin,
  });
  const code = normalizePairingCode(options.code);
  if (code === null) {
    throw new Error('配对码非法');
  }
  ws.send(
    JSON.stringify({
      type: 'pairHello',
      protocolVersion: 1,
      browser: options.browser,
      claimedExtensionId: options.extensionId,
      clientInstallationId: options.installationId,
    }),
  );
  const accept = parseObject(await queue.nextText());
  const instanceId = readString(accept, 'instanceId');
  const w = deriveW(code, options.nonce, EDWARDS25519_GROUP.order);
  const x = drawScalar(EDWARDS25519_GROUP.order, testRandom);
  const pA = computePublicA(w, x);
  ws.send(JSON.stringify({ type: 'pakeA', pA: toBase64Url(pA) }));
  const pakeB = parseObject(await queue.nextText());
  const pB = fromBase64Url(readString(pakeB, 'pB'));
  const shared = sharedFromA({ w, x, peerShare: pB });
  const aId = buildAId({
    browser: options.browser,
    verifiedOrigin: options.origin,
    extensionId: options.extensionId,
    clientInstallationId: options.installationId,
  });
  const aad = buildAad({
    protocolVersion: 1,
    pairNonce: options.nonce,
    bindingKey: null,
    digest: null,
  });
  const tt = buildTT({
    aId,
    bId: buildBId(instanceId),
    pA,
    pB,
    sharedSecret: shared,
    w,
  });
  const keys = keySchedule(tt, aad);
  const macs = confirmationMacs(keys.KcA, keys.KcB, tt);
  ws.send(JSON.stringify({ type: 'confirmA', cA: toBase64Url(macs.cA) }));
  const confirmB = parseObject(await queue.nextText());
  if (readString(confirmB, 'cB') !== toBase64Url(macs.cB)) {
    throw new Error('服务端确认 MAC 不匹配');
  }
  const traffic = pairTrafficKeys(keys.Ke);
  const sealer = new EnvelopeSealer(traffic.kC2S, DIR_C2S);
  const opener = new EnvelopeOpener(traffic.kS2C, DIR_S2C);
  const offer = parseObject(
    Buffer.from(await opener.open(await queue.nextBinary())).toString('utf8'),
  );
  const credential = {
    credentialId: readString(offer, 'credentialId'),
    mutualKey: readString(offer, 'mutualKey'),
  };
  ws.send(
    Buffer.from(
      await sealer.seal(
        Buffer.from(
          JSON.stringify({
            type: 'credentialAck',
            credentialId: credential.credentialId,
          }),
        ),
      ),
    ),
  );
  const committed = parseObject(
    Buffer.from(await opener.open(await queue.nextBinary())).toString('utf8'),
  );
  if (committed.type !== 'credentialCommitted') {
    throw new Error('期望 credentialCommitted');
  }
  return { ws, queue, sealer, opener, instanceId, credential };
};
