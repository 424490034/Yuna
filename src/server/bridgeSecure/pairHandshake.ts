// 首次配对握手状态机

import {
  DIR_C2S,
  DIR_S2C,
  EnvelopeOpener,
  EnvelopeSealer,
  buildBId,
  pairTrafficKeys,
  toBase64Url,
} from '../../shared/secureBridge';
import type { ExtensionAttestationVerifier } from './attestation';
import type { BridgeChannel } from './channelTypes';
import type { BridgeBrowser, PairErrorCode } from './frames';
import { confirmAFrameSchema, frameEnvelopeSchema, pakeAFrameSchema } from './frames';
import { failPairRun, failPairSession, type PairFailureDeps } from './pairFailure';
import { handlePairHello } from './pairHelloHandler';
import {
  PairPakeError,
  computePairProof,
  confirmationMatches,
  type PairPakeState,
} from './pairProof';
import type { PairingCodeService } from './pairingCodeService';
import { MAX_PRE_AUTH_FRAME_BYTES } from './protocol';

/** 握手依赖 */
export interface PairHandshakeDeps {
  /** 一次性 nonce */
  pairNonce: string;
  /** 已验证来源 */
  verifiedOrigin: string;
  /** 来源对应扩展 ID */
  expectedExtensionId: string;
  /** 来源对应浏览器 */
  browser: BridgeBrowser;
  /** 服务实例标识 */
  instanceId: string;
  /** 配对码服务 */
  pairingCodes: PairingCodeService;
  /** attestation 校验器 */
  attestation: ExtensionAttestationVerifier;
  /** 发送文本帧 */
  sendText: (frame: object) => void;
  /** 关闭连接 */
  close: (reason: string) => void;
  /** 握手确认回调 */
  onConfirmed: (
    channel: BridgeChannel,
    clientInstallationId: string,
  ) => void;
  /** 注入随机源 */
  random: (length: number) => Uint8Array;
}

/** 握手状态 */
type HandshakeState =
  | 'awaiting-hello'
  | 'awaiting-pakeA'
  | 'awaiting-confirmA'
  | 'confirmed'
  | 'closed';

/** 已确认的本地握手上下文 */
interface HelloContext {
  /** 客户端安装标识 */
  clientInstallationId: string;
  /** 客户端身份串 */
  aId: Uint8Array;
  /** 附加数据 */
  aad: Uint8Array;
}

/** 首次配对握手 */
export class PairHandshake {
  private readonly sessionId: string;
  private state: HandshakeState = 'awaiting-hello';
  private hello: HelloContext | null = null;
  private code: string | null = null;
  private consumed = false;
  private run: PairPakeState | null = null;

  constructor(private readonly deps: PairHandshakeDeps) {
    this.sessionId = toBase64Url(deps.random(16));
  }

  /** 处理认证前文本帧 */
  async handleText(raw: string, byteLength: number): Promise<void> {
    if (this.state === 'closed' || this.state === 'confirmed') {
      return;
    }
    if (byteLength > MAX_PRE_AUTH_FRAME_BYTES) {
      this.fail('protocolViolation');
      return;
    }
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      this.fail('protocolViolation');
      return;
    }
    const envelope = frameEnvelopeSchema.safeParse(body);
    if (!envelope.success) {
      this.fail('protocolViolation');
      return;
    }
    switch (envelope.data.type) {
      case 'pairHello':
        this.onPairHello(body);
        return;
      case 'pakeA':
        this.onPakeA(body);
        return;
      case 'confirmA':
        this.onConfirmA(body);
        return;
      default:
        this.fail('protocolViolation');
    }
  }

  /** 连接结束或超时，释放未消费的配对码 */
  dispose(): void {
    if (this.state === 'closed') {
      return;
    }
    this.state = 'closed';
    if (this.code !== null && !this.consumed) {
      this.deps.pairingCodes.release(this.code, this.sessionId);
    }
    this.run = null;
  }

  /** 处理配对请求 */
  private onPairHello(body: unknown): void {
    if (this.state !== 'awaiting-hello') {
      this.fail('protocolViolation');
      return;
    }
    const result = handlePairHello(body, {
      pairNonce: this.deps.pairNonce,
      verifiedOrigin: this.deps.verifiedOrigin,
      expectedExtensionId: this.deps.expectedExtensionId,
      browser: this.deps.browser,
      instanceId: this.deps.instanceId,
      pairingCodes: this.deps.pairingCodes,
      sessionId: this.sessionId,
      attestation: this.deps.attestation,
    });
    if (!result.ok) {
      this.fail(result.code);
      return;
    }
    this.code = result.code;
    this.hello = result.hello;
    this.state = 'awaiting-pakeA';
    this.deps.sendText(result.accept);
  }

  /** 处理客户端 PAKE 份额 */
  private onPakeA(body: unknown): void {
    if (this.state !== 'awaiting-pakeA' || this.hello === null || this.code === null) {
      this.fail('protocolViolation');
      return;
    }
    const parsed = pakeAFrameSchema.safeParse(body);
    if (!parsed.success) {
      this.fail('protocolViolation');
      return;
    }
    try {
      const proof = computePairProof({
        code: this.code,
        pairNonce: this.deps.pairNonce,
        pA: parsed.data.pA,
        aId: this.hello.aId,
        bId: buildBId(this.deps.instanceId),
        aad: this.hello.aad,
        random: this.deps.random,
      });
      this.run = proof.state;
      this.state = 'awaiting-confirmA';
      this.deps.sendText({ type: 'pakeB', pB: proof.pB });
    } catch (error) {
      if (error instanceof PairPakeError && error.kind === 'identity') {
        this.failRun();
        return;
      }
      this.fail('pairingFailed');
    }
  }

  /** 处理客户端确认并移交信封通道 */
  private onConfirmA(body: unknown): void {
    if (this.state !== 'awaiting-confirmA' || this.run === null) {
      this.fail('protocolViolation');
      return;
    }
    const parsed = confirmAFrameSchema.safeParse(body);
    if (!parsed.success) {
      this.fail('protocolViolation');
      return;
    }
    if (!confirmationMatches(this.run, parsed.data.cA)) {
      this.failRun();
      return;
    }
    this.deps.sendText({ type: 'confirmB', cB: toBase64Url(this.run.cB) });
    const traffic = pairTrafficKeys(this.run.ke);
    const channel: BridgeChannel = {
      sealer: new EnvelopeSealer(traffic.kS2C, DIR_S2C),
      opener: new EnvelopeOpener(traffic.kC2S, DIR_C2S),
    };
    if (this.code !== null) {
      this.consumed = this.deps.pairingCodes.consume(this.code, this.sessionId);
    }
    const clientInstallationId = this.hello?.clientInstallationId ?? '';
    this.state = 'confirmed';
    this.run = null;
    this.deps.onConfirmed(channel, clientInstallationId);
  }

  /** 记录确认失败并决定是否重试 */
  private failRun(): void {
    this.run = null;
    if (this.code === null) {
      this.fail('pairingFailed');
      return;
    }
    const failure: PairFailureDeps = {
      sendText: this.deps.sendText,
      close: this.deps.close,
      pairingCodes: this.deps.pairingCodes,
      code: this.code,
      sessionId: this.sessionId,
    };
    if (failPairRun(failure)) {
      this.state = 'awaiting-pakeA';
      return;
    }
    this.state = 'closed';
    this.code = null;
  }

  /** 发送错误帧并关闭 */
  private fail(code: PairErrorCode): void {
    if (this.state === 'closed') {
      return;
    }
    this.state = 'closed';
    if (this.code !== null && !this.consumed) {
      this.deps.pairingCodes.release(this.code, this.sessionId);
    }
    failPairSession(this.deps.sendText, this.deps.close, code);
  }
}
