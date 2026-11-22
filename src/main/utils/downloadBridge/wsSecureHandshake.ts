import crypto, { timingSafeEqual } from 'node:crypto';
import { toBase64Url } from '../../../shared/secureBridge/canonical';
import { pairTrafficKeys } from '../../../shared/secureBridge/transcript';
import {
  MBP1_DIR_C2S,
  MBP1_DIR_S2C,
  MBP1_MAX_FRAMES,
  Mbp1LimitError,
  Mbp1Opener,
  Mbp1Sealer,
  Mbp1ViolationError,
} from './mbp1Envelope';
import { isClientOriginValid } from './security';
import type { StoredTrustedClient } from './types';
import {
  createPairNonce,
  parseConfirmFrame,
  parseFrameObject,
  parsePakeShare,
  parseSecureHello,
  WS_CHALLENGE_TTL_MS,
  WS_CLOSE_CODES,
  WS_SECURE_PROTOCOL_VERSION,
  type WsCloseInfo,
} from './wsSecureFrames';
import type {
  HandshakeState,
  PakeRun,
  SecureBinaryOutcome,
  SecureHandshakeOptions,
  SecureHandshakeOutcome,
} from './wsSecureHandshakeTypes';
import { createLocalPake } from './wsSecurePake';
/** 本地桥安全握手状态机，令牌仅以摘要参与 SPAKE2 */
export class ServerSecureHandshake {
  private readonly options: SecureHandshakeOptions;
  private readonly now: () => number;
  private readonly challengeTtlMs: number;
  private readonly randomBytes: (length: number) => Uint8Array;
  private readonly maxFrames: number;
  private state: HandshakeState = 'awaiting-hello';
  private client: StoredTrustedClient | null = null;
  private pairNonce = '';
  private challengeAt = 0;
  private run: PakeRun | null = null;
  private sealer: Mbp1Sealer | null = null;
  private opener: Mbp1Opener | null = null;
  constructor(options: SecureHandshakeOptions) {
    this.options = options;
    this.now = options.now ?? Date.now;
    this.challengeTtlMs = options.challengeTtlMs ?? WS_CHALLENGE_TTL_MS;
    this.randomBytes = options.randomBytes ?? defaultRandom;
    this.maxFrames = options.maxFramesPerKey ?? MBP1_MAX_FRAMES;
  }
  /** 已认证的客户端 */
  get clientInfo(): StoredTrustedClient | null {
    return this.state === 'authenticated' ? this.client : null;
  }
  /** 是否已完成认证 */
  get authenticated(): boolean {
    return this.state === 'authenticated';
  }
  /** 当前密钥是否达到轮换上限 */
  get rotationDue(): boolean {
    return (
      (this.sealer?.frameCount ?? 0) >= this.maxFrames ||
      (this.opener?.frameCount ?? 0) >= this.maxFrames
    );
  }
  /** 处理认证前的文本帧 */
  async handleText(
    raw: string,
  ): Promise<SecureHandshakeOutcome> {
    if (this.state === 'closed' || this.state === 'authenticated') {
      return { close: WS_CLOSE_CODES.invalidHandshake };
    }
    const frame = parseFrameObject(raw);
    if (!frame) {
      return this.fail('invalidHandshake');
    }
    switch (frame.type) {
      case 'secureHello':
        return this.onHello(frame);
      case 'securePakeA':
        return this.onPake(frame);
      case 'secureConfirmA':
        return this.onConfirm(frame);
      case 'auth':
      case 'authOk':
        return this.fail('legacyProtocol');
      default:
        return this.fail('invalidHandshake');
    }
  }
  /** 处理认证后的二进制帧 */
  handleBinary(frame: Buffer): SecureBinaryOutcome {
    if (!this.opener) {
      return { close: WS_CLOSE_CODES.invalidHandshake };
    }
    try {
      return { plaintext: this.opener.open(frame) };
    } catch (error) {
      return { close: toCloseInfo(error) };
    }
  }
  /** 加密一帧 JSON */
  sealJson(value: unknown): Buffer {
    if (!this.sealer) {
      throw new Mbp1ViolationError('mbp1 channel is not established');
    }
    return this.sealer.seal(Buffer.from(JSON.stringify(value), 'utf8'));
  }
  /** 处理握手请求帧 */
  private onHello(
    frame: Record<string, unknown>,
  ): SecureHandshakeOutcome {
    const hello = parseSecureHello(frame);
    if (!hello) {
      return this.fail('invalidHandshake');
    }
    if (hello.protocolVersion !== WS_SECURE_PROTOCOL_VERSION) {
      return this.fail('unsupportedVersion');
    }
    const client = this.options.resolveClient(hello.clientId);
    if (!client) {
      return this.fail('credentialsRejected');
    }
    if (
      !isClientOriginValid({
        origin: this.options.origin,
        browser: client.browser,
        extensionId: client.extensionId,
        storedOrigin: client.origin,
      })
    ) {
      return this.fail('originRejected');
    }
    if (this.options.failures.isLocked(client.id)) {
      return this.fail('tooManyFailures');
    }
    this.client = client;
    this.pairNonce = createPairNonce(this.randomBytes);
    this.challengeAt = this.now();
    this.state = 'awaiting-pake';
    return {
      reply: {
        type: 'secureChallenge',
        protocolVersion: WS_SECURE_PROTOCOL_VERSION,
        pairNonce: this.pairNonce,
        instanceId: this.options.instanceId,
      },
    };
  }
  /** 处理客户端 PAKE 份额 */
  private async onPake(
    frame: Record<string, unknown>,
  ): Promise<SecureHandshakeOutcome> {
    if (this.state !== 'awaiting-pake' || !this.client) {
      return this.fail('invalidHandshake');
    }
    if (this.expired()) {
      return this.fail('challengeExpired');
    }
    const share = parsePakeShare(frame);
    if (!share) {
      return this.fail('invalidHandshake');
    }
    try {
      const result = await createLocalPake({
        client: this.client,
        pairNonce: this.pairNonce,
        instanceId: this.options.instanceId,
        share,
        randomBytes: this.randomBytes,
      });
      this.run = { ke: result.ke, expectedC: result.expectedC, cB: result.cB };
      this.state = 'awaiting-confirm';
      return { reply: { type: 'securePakeB', share: toBase64Url(result.pB) } };
    } catch {
      return this.fail('authenticationFailed');
    }
  }
  /** 处理客户端确认并建立加密通道 */
  private onConfirm(
    frame: Record<string, unknown>,
  ): SecureHandshakeOutcome {
    if (this.state !== 'awaiting-confirm' || !this.client || !this.run) {
      return this.fail('invalidHandshake');
    }
    if (this.expired()) {
      return this.fail('challengeExpired');
    }
    const presented = parseConfirmFrame(frame);
    if (!presented) {
      return this.fail('invalidHandshake');
    }
    const matches =
      presented.length === this.run.expectedC.length &&
      timingSafeEqual(Buffer.from(presented), Buffer.from(this.run.expectedC));
    if (!matches) {
      this.options.failures.record(this.client.id);
      return this.fail('authenticationFailed');
    }
    const traffic = pairTrafficKeys(this.run.ke);
    const layers = {
      clientId: this.client.id,
      maxFrames: this.options.maxFramesPerKey,
      now: this.now,
      maxClockSkewMs: this.options.maxClockSkewMs,
    };
    this.sealer = new Mbp1Sealer({
      ...layers,
      key: traffic.kS2C,
      direction: MBP1_DIR_S2C,
    });
    this.opener = new Mbp1Opener({
      ...layers,
      key: traffic.kC2S,
      direction: MBP1_DIR_C2S,
    });
    this.options.failures.reset(this.client.id);
    const reply = { type: 'secureConfirmB', mac: toBase64Url(this.run.cB) };
    this.run = null;
    this.state = 'authenticated';
    return { reply, authenticated: true };
  }
  /** 判断挑战是否过期 */
  private expired(): boolean {
    return this.now() - this.challengeAt > this.challengeTtlMs;
  }
  /** 生成关闭结果 */
  private fail(
    key: keyof typeof WS_CLOSE_CODES,
  ): SecureHandshakeOutcome {
    this.state = 'closed';
    return { close: WS_CLOSE_CODES[key] };
  }
}
/** 使用系统随机源 */
const defaultRandom = (length: number): Uint8Array =>
  new Uint8Array(crypto.randomBytes(length));
/** 将信封异常转换为关闭信息 */
const toCloseInfo = (
  error: unknown,
): WsCloseInfo => {
  if (error instanceof Mbp1LimitError) {
    return WS_CLOSE_CODES.rekeyRequired;
  }
  return WS_CLOSE_CODES.envelopeViolation;
};
