/**
 * @jest-environment node
 */
import crypto from 'node:crypto';
import { toBase64Url } from '../../../../shared/secureBridge/canonical';
import { deriveW } from '../../../../shared/secureBridge/scryptW';
import { EDWARDS25519_GROUP } from '../../../../shared/secureBridge/spake2';
import type { StoredTrustedClient } from '../types';
import { ServerSecureHandshake } from '../wsSecureHandshake';
import {
  deriveTokenScalar,
  SecureFailureTracker,
  WS_CHALLENGE_TTL_MS,
  WS_CLOSE_CODES,
} from '../wsSecureFrames';

/** 扩展 ID */
const EXT_ID = 'a'.repeat(32);

/** 扩展来源 */
const ORIGIN = `chrome-extension://${EXT_ID}`;

/** 令牌 */
const TOKEN = 'token-value-12345678901234567890123456789012';

/** 创建客户端记录 */
const createClient = (): StoredTrustedClient => ({
  id: 'client-1',
  browser: 'chromium',
  extensionId: EXT_ID,
  installationId: 'install-0001',
  origin: ORIGIN,
  tokenHash: crypto.createHash('sha256').update(TOKEN, 'utf8').digest('hex'),
  createdAt: 1,
  lastSeenAt: 1,
});

/** 创建握手机器 */
const createHandshake = (options: {
  client?: StoredTrustedClient;
  origin?: string;
  now?: () => number;
  challengeTtlMs?: number;
} = {}): ServerSecureHandshake => {
  const client = options.client ?? createClient();
  return new ServerSecureHandshake({
    origin: options.origin ?? ORIGIN,
    instanceId: 'instance-1',
    resolveClient: (id) => (id === client.id ? client : undefined),
    failures: new SecureFailureTracker(options.now),
    now: options.now,
    challengeTtlMs: options.challengeTtlMs,
  });
};

/** 握手请求帧 */
const hello = (protocolVersion = 2, clientId = 'client-1'): string =>
  JSON.stringify({ type: 'secureHello', protocolVersion, clientId });

describe('本地桥安全握手', () => {
  it('令牌摘要与服务端异步派生结果一致', async () => {
    const client = createClient();
    const server = await deriveTokenScalar(client.tokenHash, 'pair-nonce');
    const clientSide = deriveW(
      client.tokenHash,
      'pair-nonce',
      EDWARDS25519_GROUP.order,
    );
    expect(server).toBe(clientSide);
  });

  it('下发挑战且不包含令牌', async () => {
    const handshake = createHandshake();
    const outcome = await handshake.handleText(hello());
    const reply = outcome.reply as Record<string, unknown>;
    expect(reply.type).toBe('secureChallenge');
    expect(typeof reply.pairNonce).toBe('string');
    expect(JSON.stringify(outcome)).not.toContain(TOKEN);
    expect(handshake.authenticated).toBe(false);
  });

  it('挑战过期后拒绝 PAKE 份额', async () => {
    let now = 5_000;
    const handshake = createHandshake({ now: () => now });
    const started = await handshake.handleText(hello());
    expect(started.reply).toBeTruthy();
    now += WS_CHALLENGE_TTL_MS + 1;
    const expired = await handshake.handleText(
      JSON.stringify({
        type: 'securePakeA',
        share: toBase64Url(new Uint8Array(32)),
      }),
    );
    expect(expired.close).toEqual(WS_CLOSE_CODES.challengeExpired);
  });

  it('旧明文 auth 帧被明确拒绝', async () => {
    const handshake = createHandshake();
    const outcome = await handshake.handleText(
      JSON.stringify({ type: 'auth', token: TOKEN }),
    );
    expect(outcome.close).toEqual(WS_CLOSE_CODES.legacyProtocol);
  });

  it('不支持版本与未知客户端被拒绝', async () => {
    const version = await createHandshake().handleText(hello(1));
    expect(version.close).toEqual(WS_CLOSE_CODES.unsupportedVersion);
    const unknown = await createHandshake().handleText(hello(2, 'client-x'));
    expect(unknown.close).toEqual(WS_CLOSE_CODES.credentialsRejected);
  });

  it('来源不一致时拒绝握手', async () => {
    const handshake = createHandshake({
      origin: `chrome-extension://${'b'.repeat(32)}`,
    });
    const outcome = await handshake.handleText(hello());
    expect(outcome.close).toEqual(WS_CLOSE_CODES.originRejected);
  });
});
