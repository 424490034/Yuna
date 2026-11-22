// 首次配对会话编排

import type { CredentialStore } from '../../shared/secureBridge';
import type { ExtensionAttestationVerifier } from './attestation';
import type { BridgeChannel } from './channelTypes';
import type { BridgeBrowser } from './frames';
import { PairCredentialExchange } from './pairCredentialExchange';
import { PairHandshake } from './pairHandshake';
import type { PairingCodeService } from './pairingCodeService';

/** 配对会话依赖 */
export interface PairSessionDeps {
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
  /** 凭证存储 */
  credentials: CredentialStore;
  /** 配对码服务 */
  pairingCodes: PairingCodeService;
  /** attestation 校验器 */
  attestation: ExtensionAttestationVerifier;
  /** 发送文本帧 */
  sendText: (frame: object) => void;
  /** 发送二进制帧 */
  sendBinary: (frame: Uint8Array) => void;
  /** 关闭连接 */
  close: (reason: string) => void;
  /** 认证完成回调 */
  onAuthenticated: (channel: BridgeChannel, credentialId: string) => void;
  /** 注入随机源 */
  random: (length: number) => Uint8Array;
}

/** 首次配对会话 */
export class PairSession {
  private handshake: PairHandshake | null;
  private exchange: PairCredentialExchange | null = null;
  private closed = false;

  constructor(private readonly deps: PairSessionDeps) {
    this.handshake = new PairHandshake({
      pairNonce: deps.pairNonce,
      verifiedOrigin: deps.verifiedOrigin,
      expectedExtensionId: deps.expectedExtensionId,
      browser: deps.browser,
      instanceId: deps.instanceId,
      pairingCodes: deps.pairingCodes,
      attestation: deps.attestation,
      sendText: deps.sendText,
      close: deps.close,
      random: deps.random,
      onConfirmed: (channel, clientInstallationId) => {
        this.startExchange(channel, clientInstallationId);
      },
    });
  }

  /** 处理认证前文本帧 */
  async handleText(raw: string, byteLength: number): Promise<void> {
    if (this.exchange !== null) {
      this.terminate('text-after-channel');
      return;
    }
    const handshake = this.handshake;
    if (handshake !== null) {
      await handshake.handleText(raw, byteLength);
    }
  }

  /** 处理信封内凭证确认帧 */
  async handleBinary(data: Uint8Array): Promise<void> {
    if (this.exchange === null) {
      this.terminate('unexpected-binary');
      return;
    }
    await this.exchange.handleBinary(data);
  }

  /** 连接结束或超时，释放握手与凭证状态 */
  dispose(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.handshake?.dispose();
    this.handshake = null;
    this.exchange = null;
  }

  /** 握手成功后开始凭证交换 */
  private startExchange(
    channel: BridgeChannel,
    clientInstallationId: string,
  ): void {
    if (this.closed) {
      return;
    }
    this.handshake = null;
    const exchange = new PairCredentialExchange({
      channel,
      credentials: this.deps.credentials,
      principal: {
        browser: this.deps.browser,
        verifiedOrigin: this.deps.verifiedOrigin,
        installationId: clientInstallationId,
      },
      sendBinary: this.deps.sendBinary,
      close: (reason) => this.terminate(reason),
      onAuthenticated: this.deps.onAuthenticated,
    });
    this.exchange = exchange;
    void exchange.start();
  }

  /** 关闭连接并清理会话 */
  private terminate(reason: string): void {
    if (this.closed) {
      return;
    }
    this.dispose();
    this.deps.close(reason);
  }
}
