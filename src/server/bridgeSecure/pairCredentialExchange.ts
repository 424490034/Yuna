// 配对成功后的凭证下发、确认与提交

import type { CredentialPrincipal, CredentialStore } from '../../shared/secureBridge';
import type { BridgeChannel } from './channelTypes';
import { credentialAckFrameSchema, credentialOfferFrameSchema } from './frames';

/** 凭证交换依赖 */
export interface PairCredentialExchangeDeps {
  /** 已激活信封通道 */
  channel: BridgeChannel;
  /** 凭证存储 */
  credentials: CredentialStore;
  /** 凭证主体 */
  principal: CredentialPrincipal;
  /** 发送二进制帧 */
  sendBinary: (frame: Uint8Array) => void;
  /** 关闭连接 */
  close: (reason: string) => void;
  /** 认证完成回调 */
  onAuthenticated: (channel: BridgeChannel, credentialId: string) => void;
}

/** 配对后的凭证交换 */
export class PairCredentialExchange {
  private credentialId: string | null = null;
  private completed = false;

  constructor(private readonly deps: PairCredentialExchangeDeps) {}

  /** 生成临时凭证并发送加密的凭证下发帧 */
  async start(): Promise<void> {
    let offer: { credentialId: string; mutualKey: string };
    try {
      offer = await this.deps.credentials.offerProvisional(this.deps.principal);
    } catch {
      this.deps.close('credential-persist-failed');
      return;
    }
    const frame = {
      type: 'credentialOffer',
      credentialId: offer.credentialId,
      mutualKey: offer.mutualKey,
    };
    if (!credentialOfferFrameSchema.safeParse(frame).success) {
      this.deps.close('credential-offer-invalid');
      return;
    }
    this.credentialId = offer.credentialId;
    await this.sendSealed(frame);
  }

  /** 处理客户端凭证确认 */
  async handleBinary(data: Uint8Array): Promise<void> {
    if (this.credentialId === null || this.completed) {
      this.deps.close('unexpected-credential-frame');
      return;
    }
    let plaintext: Uint8Array;
    try {
      plaintext = await this.deps.channel.opener.open(data);
    } catch {
      this.deps.close('envelope-violation');
      return;
    }
    let body: unknown;
    try {
      body = JSON.parse(Buffer.from(plaintext).toString('utf8'));
    } catch {
      this.deps.close('protocol-violation');
      return;
    }
    const ack = credentialAckFrameSchema.safeParse(body);
    if (!ack.success || ack.data.credentialId !== this.credentialId) {
      this.deps.close('protocol-violation');
      return;
    }
    try {
      await this.deps.credentials.commit(ack.data.credentialId);
    } catch {
      this.deps.close('credential-commit-failed');
      return;
    }
    if (!(await this.sendSealed({ type: 'credentialCommitted' }))) {
      return;
    }
    this.completed = true;
    this.deps.onAuthenticated(this.deps.channel, ack.data.credentialId);
  }

  /** 加密发送一帧 */
  private async sendSealed(frame: object): Promise<boolean> {
    try {
      const plaintext = Buffer.from(JSON.stringify(frame), 'utf8');
      this.deps.sendBinary(await this.deps.channel.sealer.seal(plaintext));
      return true;
    } catch {
      this.deps.close('envelope-seal-failed');
      return false;
    }
  }
}
