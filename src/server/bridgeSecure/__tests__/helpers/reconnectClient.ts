// 测试客户端的重连流程

import {
  DIR_C2S,
  DIR_S2C,
  EnvelopeOpener,
  EnvelopeSealer,
  buildRT,
  fromBase64Url,
  reconnectMacClient,
  reconnectMacServer,
  reconnectTrafficKeys,
  toBase64Url,
} from '../../../../shared/secureBridge';
import { openBridgeClientSocket } from './bridgeSocket';
import { parseObject, readString } from './bridgeMessageQueue';
import type { ReconnectClientOptions, SecureClient } from './clientTypes';
import { testRandom } from './testRandom';

/** 完成重连并返回信封客户端 */
export const reconnectClient = async (
  options: ReconnectClientOptions,
): Promise<SecureClient> => {
  const { ws, queue } = await openBridgeClientSocket({
    port: options.port,
    path: '/bridge/v1',
    origin: options.origin,
  });
  const challenge = parseObject(await queue.nextText());
  const serverNonce = fromBase64Url(readString(challenge, 'S'));
  const clientNonce = testRandom(32);
  const transcript = buildRT({
    protocolVersion: 1,
    credentialId: options.credentialId,
    browser: options.browser,
    verifiedOrigin: options.origin,
    instanceId: options.instanceId,
  });
  const mutualKey = fromBase64Url(options.mutualKey);
  const clientMac = reconnectMacClient({
    mutualKey,
    serverNonce,
    clientNonce,
    transcript,
  });
  ws.send(
    JSON.stringify({
      type: 'reconnectResponse',
      credentialId: options.credentialId,
      C: toBase64Url(clientNonce),
      mac: toBase64Url(clientMac),
    }),
  );
  const accept = parseObject(await queue.nextText());
  const expected = reconnectMacServer({
    mutualKey,
    serverNonce,
    clientNonce,
    transcript,
  });
  if (readString(accept, 'mac') !== toBase64Url(expected)) {
    throw new Error('服务端重连 MAC 不匹配');
  }
  const traffic = reconnectTrafficKeys(mutualKey, serverNonce, clientNonce);
  return {
    ws,
    queue,
    sealer: new EnvelopeSealer(traffic.kC2S, DIR_C2S),
    opener: new EnvelopeOpener(traffic.kS2C, DIR_S2C),
    instanceId: options.instanceId,
    credential: {
      credentialId: options.credentialId,
      mutualKey: options.mutualKey,
    },
  };
};
