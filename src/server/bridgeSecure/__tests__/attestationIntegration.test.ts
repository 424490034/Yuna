/**
 * @jest-environment node
 */

import { request } from '../../__tests__/helpers/serverHarness';
import { startBridgeHarness } from './helpers/bridgeHarness';
import { openBridgeClientSocket } from './helpers/bridgeSocket';
import { readPairErrorCode } from './helpers/pairClient';
import {
  EXTENSION_ID,
  ORIGIN,
  POLICY,
  createProof,
} from './helpers/attestationFixtures';

jest.setTimeout(30_000);

/** 操作员请求头 */
const AUTH = { authorization: 'Bearer secret-token' };
/** 桥接请求头 */
const BRIDGE_HEADER = { 'x-yuna-bridge': '1' };

/** 申请配对 nonce */
const issueNonce = async (port: number): Promise<string> => {
  const response = await request(port, '/bridge/nonce', {
    method: 'POST',
    headers: BRIDGE_HEADER,
  });
  return (response.body as { nonce: string }).nonce;
};

/** 创建配对码 */
const createCode = async (port: number): Promise<string> => {
  const response = await request(port, '/api/bridge/pairing/code', {
    method: 'POST',
    headers: AUTH,
  });
  return (response.body as { formattedCode: string }).formattedCode;
};

/** 构造 pairHello 帧 */
const createHello = (
  nonce: string,
  attestation?: ReturnType<typeof createProof>,
): object => ({
  type: 'pairHello',
  protocolVersion: 1,
  browser: 'chromium',
  claimedExtensionId: EXTENSION_ID,
  clientInstallationId: 'install-attestation',
  ...(attestation ? { attestation } : {}),
});

describe('attestation 与配对链路集成', () => {
  it('配置受信密钥后接受合法签名并拒绝缺失或伪造签名', async () => {
    const harness = await startBridgeHarness({
      remoteExtensionAttestation: POLICY,
    });
    try {
      const status = await request(harness.port, '/api/bridge/status', {
        headers: AUTH,
      });
      expect(status.body).toMatchObject({
        attestation: {
          enabled: true,
          required: true,
          algorithms: ['ed25519', 'hmac-sha256'],
          trustedKeys: 2,
        },
      });

      const code = await createCode(harness.port);
      expect(code).not.toBe('');

      const validNonce = await issueNonce(harness.port);
      const valid = await openBridgeClientSocket({
        port: harness.port,
        path: `/bridge/pair?nonce=${validNonce}`,
        origin: ORIGIN,
      });
      valid.ws.send(
        JSON.stringify(
          createHello(
            validNonce,
            createProof({ nonce: validNonce, timestampMs: Date.now() }),
          ),
        ),
      );
      const accepted = JSON.parse(await valid.queue.nextText());
      expect(accepted.type).toBe('pairAccept');
      valid.ws.terminate();

      const missingNonce = await issueNonce(harness.port);
      const missing = await openBridgeClientSocket({
        port: harness.port,
        path: `/bridge/pair?nonce=${missingNonce}`,
        origin: ORIGIN,
      });
      missing.ws.send(JSON.stringify(createHello(missingNonce)));
      await expect(readPairErrorCode(missing.queue)).resolves.toBe(
        'attestationRequired',
      );
      missing.ws.terminate();

      const forgedNonce = await issueNonce(harness.port);
      const forged = await openBridgeClientSocket({
        port: harness.port,
        path: `/bridge/pair?nonce=${forgedNonce}`,
        origin: ORIGIN,
      });
      const proof = createProof({
        nonce: forgedNonce,
        timestampMs: Date.now(),
      });
      expect(proof.signature).not.toBe('');
      const tampered = { ...proof, signature: 'A'.repeat(86) };
      forged.ws.send(JSON.stringify(createHello(forgedNonce, tampered)));
      await expect(readPairErrorCode(forged.queue)).resolves.toBe(
        'attestationInvalid',
      );
      forged.ws.terminate();
    } finally {
      await harness.stop();
    }
  });
});
