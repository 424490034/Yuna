/**
 * @jest-environment node
 */
import { randomBytes } from 'node:crypto';

jest.setTimeout(30_000);
import {
  buildRT,
  fromBase64Url,
  reconnectMacClient,
  toBase64Url,
} from '../../../shared/secureBridge';
import { request } from '../../__tests__/helpers/serverHarness';
import { startBridgeHarness } from './helpers/bridgeHarness';
import type { BridgeHarness } from './helpers/bridgeHarness';
import {
  openBridgeClientSocket,
  pairClient,
  readPairErrorCode,
  reconnectClient,
  sendRequest,
} from './helpers/bridgeClient';
import type { SecureClient } from './helpers/bridgeClient';

/** 操作员请求头 */
const AUTH = { authorization: 'Bearer secret-token' };
/** 测试扩展来源 */
const ORIGIN = 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
/** 测试扩展标识 */
const EXTENSION_ID = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

/** 准备一个已配对客户端 */
const preparePaired = async (
  harness: BridgeHarness,
): Promise<SecureClient> => {
  const nonceResponse = await request(harness.port, '/bridge/nonce', {
    method: 'POST',
    headers: { 'x-yuna-bridge': '1' },
  });
  const nonce = (nonceResponse.body as { nonce: string }).nonce;
  const codeResponse = await request(harness.port, '/api/bridge/pairing/code', {
    method: 'POST',
    headers: AUTH,
  });
  const code = (codeResponse.body as { formattedCode: string }).formattedCode;
  return pairClient({
    port: harness.port,
    nonce,
    code,
    origin: ORIGIN,
    browser: 'chromium',
    extensionId: EXTENSION_ID,
    installationId: 'install-reconnect',
  });
};

/** 翻转交互密钥首字节 */
const corruptKey = (mutualKey: string): Uint8Array => {
  const bytes = fromBase64Url(mutualKey).slice();
  bytes[0] ^= 0xff;
  return bytes;
};

describe('远程扩展重连与信封', () => {
  it('重连 MAC 错误返回 authFailed', async () => {
    const harness = await startBridgeHarness();
    try {
      const paired = await preparePaired(harness);
      const { ws, queue } = await openBridgeClientSocket({
        port: harness.port,
        path: '/bridge/v1',
        origin: ORIGIN,
      });
      const challenge = JSON.parse(await queue.nextText()) as { S: string };
      const serverNonce = fromBase64Url(challenge.S);
      const clientNonce = new Uint8Array(randomBytes(32));
      const transcript = buildRT({
        protocolVersion: 1,
        credentialId: paired.credential.credentialId,
        browser: 'chromium',
        verifiedOrigin: ORIGIN,
        instanceId: paired.instanceId,
      });
      const mac = reconnectMacClient({
        mutualKey: corruptKey(paired.credential.mutualKey),
        serverNonce,
        clientNonce,
        transcript,
      });
      ws.send(
        JSON.stringify({
          type: 'reconnectResponse',
          credentialId: paired.credential.credentialId,
          C: toBase64Url(clientNonce),
          mac: toBase64Url(mac),
        }),
      );
      await expect(readPairErrorCode(queue)).resolves.toBe('authFailed');
      ws.terminate();
      paired.ws.terminate();
    } finally {
      await harness.stop();
    }
  });

  it('重放信封帧会关闭连接', async () => {
    const harness = await startBridgeHarness();
    try {
      const paired = await preparePaired(harness);
      const client = await reconnectClient({
        port: harness.port,
        origin: ORIGIN,
        browser: 'chromium',
        instanceId: paired.instanceId,
        credentialId: paired.credential.credentialId,
        mutualKey: paired.credential.mutualKey,
      });
      const response = await sendRequest(client, 1, 'task/list', {});
      expect(response.result).toBeDefined();
      const sealed = await client.sealer.seal(
        Buffer.from(
          JSON.stringify({
            type: 'request',
            id: 2,
            method: 'task/list',
            params: {},
          }),
        ),
      );
      client.ws.send(Buffer.from(sealed));
      await client.opener.open(await client.queue.nextBinary());
      const closed = new Promise<void>((resolve, reject) => {
        client.ws.once('close', () => resolve());
        setTimeout(() => reject(new Error('重放未关闭连接')), 3000);
      });
      client.ws.send(Buffer.from(sealed));
      await closed;
      paired.ws.terminate();
    } finally {
      await harness.stop();
    }
  });
});
