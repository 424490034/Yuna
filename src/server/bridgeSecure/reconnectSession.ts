// 已配对扩展的重连会话状态机

import { timingSafeEqual } from 'node:crypto';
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
} from '../../shared/secureBridge';
import type { CredentialStore, StoredCredential } from '../../shared/secureBridge';
import type { BridgeChannel } from './channelTypes';
import type { BridgeBrowser, PairErrorCode } from './frames';
import {
  frameEnvelopeSchema,
  pairErrorFrameSchema,
  reconnectChallengeFrameSchema,
  reconnectResponseFrameSchema,
} from './frames';
import {
  BRIDGE_PROTOCOL_VERSION,
  MAX_PRE_AUTH_FRAME_BYTES,
  RECONNECT_CHALLENGE_BYTES,
} from './protocol';

/** 重连挑战响应截止时间（毫秒） */
const RECONNECT_DEADLINE_MS = 10_000;

/** 未知凭证使用的定长占位密钥 */
const DUMMY_MUTUAL_KEY = new Uint8Array(32);

/** 重连会话依赖 */
export interface ReconnectSessionDeps {
  /** 已验证来源 */
  verifiedOrigin: string;
  /** 来源对应浏览器 */
  browser: BridgeBrowser;
  /** 服务实例标识 */
  instanceId: string;
  /** 凭证存储 */
  credentials: CredentialStore;
  /** 发送文本帧 */
  sendText: (frame: object) => void;
  /** 关闭连接 */
  close: (reason: string) => void;
  /** 认证完成回调 */
  onAuthenticated: (channel: BridgeChannel, credential: StoredCredential) => void;
  /** 注入时钟 */
  now: () => number;
  /** 注入随机源 */
  random: (length: number) => Uint8Array;
}

/** 重连会话状态 */
type ReconnectState =
  | 'awaiting-response'
  | 'processing'
  | 'authenticated'
  | 'closed';

/** 已配对扩展的重连会话 */
export class ReconnectSession {
  private state: ReconnectState = 'awaiting-response';
  private challenge: Uint8Array | null = null;
  private deadlineAt = 0;

  constructor(private readonly deps: ReconnectSessionDeps) {}

  /** 服务端先行发送重连挑战 */
  start(): void {
    this.challenge = this.deps.random(RECONNECT_CHALLENGE_BYTES);
    this.deadlineAt = this.deps.now() + RECONNECT_DEADLINE_MS;
    const frame = {
      type: 'reconnectChallenge',
      protocolVersion: BRIDGE_PROTOCOL_VERSION,
      S: toBase64Url(this.challenge),
    };
    if (!reconnectChallengeFrameSchema.safeParse(frame).success) {
      this.terminate('challenge-invalid');
      return;
    }
    this.deps.sendText(frame);
  }

  /** 处理重连响应文本帧 */
  async handleText(raw: string, byteLength: number): Promise<void> {
    if (this.state === 'closed' || this.state === 'authenticated') {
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
    if (envelope.data.type !== 'reconnectResponse') {
      this.fail('protocolViolation');
      return;
    }
    await this.onResponse(body);
  }

  /** 连接结束或超时 */
  dispose(): void {
    if (this.state === 'closed') {
      return;
    }
    this.state = 'closed';
    this.challenge = null;
  }

  /** 校验重连响应并建立信封通道 */
  private async onResponse(body: unknown): Promise<void> {
    const challenge = this.challenge;
    if (this.state !== 'awaiting-response' || challenge === null) {
      this.fail('protocolViolation');
      return;
    }
    if (this.deps.now() >= this.deadlineAt) {
      this.fail('authFailed');
      return;
    }
    const parsed = reconnectResponseFrameSchema.safeParse(body);
    if (!parsed.success) {
      this.fail('protocolViolation');
      return;
    }
    this.state = 'processing';
    const clientNonce = fromBase64Url(parsed.data.C);
    const presentedMac = fromBase64Url(parsed.data.mac);
    const credential = this.deps.credentials.findForAuth(
      parsed.data.credentialId,
    );
    let transcript: Uint8Array;
    let key: Uint8Array;
    try {
      transcript = buildRT({
        protocolVersion: BRIDGE_PROTOCOL_VERSION,
        credentialId: parsed.data.credentialId,
        browser: this.deps.browser,
        verifiedOrigin: this.deps.verifiedOrigin,
        instanceId: this.deps.instanceId,
      });
      key = credential
        ? fromBase64Url(credential.mutualKey)
        : DUMMY_MUTUAL_KEY;
    } catch {
      this.fail('authFailed');
      return;
    }
    const expected = reconnectMacClient({
      mutualKey: key,
      serverNonce: challenge,
      clientNonce,
      transcript,
    });
    const macOk =
      expected.length === presentedMac.length &&
      timingSafeEqual(expected, presentedMac);
    const principalMatches =
      credential !== null &&
      credential.principal.browser === this.deps.browser &&
      credential.principal.verifiedOrigin === this.deps.verifiedOrigin;
    if (!macOk || !principalMatches || credential === null) {
      this.fail('authFailed');
      return;
    }
    let authenticated = credential;
    if (credential.state === 'provisional') {
      try {
        await this.deps.credentials.commit(credential.credentialId);
      } catch {
        this.terminate('credential-promote-failed');
        return;
      }
      if (this.state !== 'processing') {
        return;
      }
      const promoted = this.deps.credentials.findForAuth(
        credential.credentialId,
      );
      if (promoted === null) {
        this.terminate('credential-missing');
        return;
      }
      authenticated = promoted;
    }
    if (this.deps.now() >= this.deadlineAt) {
      this.fail('authFailed');
      return;
    }
    const serverMac = reconnectMacServer({
      mutualKey: key,
      serverNonce: challenge,
      clientNonce,
      transcript,
    });
    const accept = {
      type: 'reconnectAccept',
      mac: toBase64Url(serverMac),
    };
    this.deps.sendText(accept);
    const traffic = reconnectTrafficKeys(key, challenge, clientNonce);
    const channel: BridgeChannel = {
      sealer: new EnvelopeSealer(traffic.kS2C, DIR_S2C),
      opener: new EnvelopeOpener(traffic.kC2S, DIR_C2S),
    };
    this.state = 'authenticated';
    this.challenge = null;
    this.deps.onAuthenticated(channel, authenticated);
  }

  /** 发送统一错误帧并关闭 */
  private fail(code: PairErrorCode): void {
    if (this.state === 'closed') {
      return;
    }
    const frame = { type: 'pairError', code };
    if (pairErrorFrameSchema.safeParse(frame).success) {
      this.deps.sendText(frame);
    }
    this.terminate(code);
  }

  /** 关闭并清理挑战状态 */
  private terminate(reason: string): void {
    if (this.state === 'closed') {
      return;
    }
    this.state = 'closed';
    this.challenge = null;
    this.deps.close(reason);
  }
}
