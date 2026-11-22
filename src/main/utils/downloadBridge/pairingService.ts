import crypto from 'node:crypto';
import {
  PAIRING_DELIVERY_TTL_MS,
  PAIRING_MAX_ATTEMPTS,
  PAIRING_TTL_MS,
} from './constants';
import { BridgeError } from './errors';
import {
  formatPairingCode,
  generatePairingCode,
  normalizePairingCode,
  safeEqualCode,
} from './pairingCode';
import {
  assertApprovalTrust,
  assertPairRequestTrust,
  consumePairAttempt,
  expireSessionIfNeeded,
  toAppStatus,
  type PairingServiceOptions,
  type PairSession,
  type SubmitPairRequestInput,
} from './pairingSession';
import type { TrustedClientStore } from './tokenStore';
import type {
  PairPhase,
  PairPollResult,
  PairStartResult,
  PairStatusResult,
} from './types';

/**
 * 配对服务
 * 负责一次性配对码、扩展请求登记、应用确认与一次性令牌下发
 */
export class PairingService {
  private readonly store: TrustedClientStore;
  private readonly now: () => number;
  private readonly generateCode: () => string;
  private readonly createPairId: () => string;
  private readonly trustedExtensionIds: readonly string[];
  private session: PairSession | null = null;

  constructor(options: PairingServiceOptions) {
    this.store = options.store;
    this.now = options.now ?? Date.now;
    this.generateCode = options.generateCode ?? (() => generatePairingCode());
    this.createPairId = options.createPairId ?? (() => crypto.randomUUID());
    this.trustedExtensionIds = options.trustedExtensionIds ?? [];
  }

  /**
   * 应用侧创建新的配对会话
   * @returns 配对码与过期时间
   */
  createPairing(): PairStartResult {
    const timestamp = this.now();
    const code = this.generateCode();
    this.session = {
      pairId: this.createPairId(),
      code,
      createdAt: timestamp,
      expiresAt: timestamp + PAIRING_TTL_MS,
      attemptsRemaining: PAIRING_MAX_ATTEMPTS,
      phase: 'pending',
      tokenDelivered: false,
    };
    return {
      pairId: this.session.pairId,
      code,
      formattedCode: formatPairingCode(code),
      expiresAt: this.session.expiresAt,
      status: this.session.phase,
      attemptsRemaining: this.session.attemptsRemaining,
    };
  }

  /**
   * 扩展提交配对码
   * @param input 配对请求
   * @returns 当前阶段
   */
  submitPairRequest(
    input: SubmitPairRequestInput,
  ): { pairId: string; status: PairPhase; expiresAt: number } {
    const session = this.requireSession();
    this.expireIfNeeded(session);
    if (session.phase !== 'pending') {
      throw new BridgeError('protocol', '当前配对会话不可提交', 409);
    }
    if (session.attemptsRemaining <= 0) {
      session.phase = 'failed';
      session.reason = 'too-many-attempts';
      throw new BridgeError('too-many-attempts', '配对尝试次数已用尽', 429);
    }
    assertPairRequestTrust(input, this.trustedExtensionIds);
    const normalized = normalizePairingCode(input.code);
    if (!normalized || !safeEqualCode(normalized, session.code)) {
      consumePairAttempt(session);
      const exhausted = session.attemptsRemaining <= 0;
      throw new BridgeError(
        exhausted ? 'too-many-attempts' : 'invalid-code',
        exhausted ? '配对码错误次数过多' : '配对码不正确',
        exhausted ? 429 : 400,
      );
    }
    session.phase = 'awaiting-confirmation';
    session.request = {
      browser: input.browser,
      extensionId: input.extensionId,
      installationId: input.installationId,
      origin: input.origin,
      client: input.client,
      requestedAt: this.now(),
    };
    session.tokenDelivered = false;
    return {
      pairId: session.pairId,
      status: session.phase,
      expiresAt: session.expiresAt,
    };
  }

  /**
   * 应用侧批准或拒绝配对
   * @param pairId 配对会话 ID
   * @param approve 是否批准
   * @returns 最新状态
   */
  async decide(pairId: string, approve: boolean): Promise<PairStatusResult> {
    const session = this.requireSession(pairId);
    await this.expireIfNeeded(session);
    if (session.phase !== 'awaiting-confirmation' || !session.request) {
      throw new BridgeError('protocol', '配对会话不在待确认状态', 409);
    }
    if (!approve) {
      session.phase = 'denied';
      session.reason = 'denied';
      return toAppStatus(session, this.store);
    }
    assertApprovalTrust(session, session.request, this.trustedExtensionIds);
    const issued = await this.store.add({
      browser: session.request.browser,
      extensionId: session.request.extensionId,
      installationId: session.request.installationId,
      origin: session.request.origin,
    });
    session.clientId = issued.client.id;
    session.token = issued.token;
    session.tokenDelivered = false;
    session.phase = 'approved';
    session.expiresAt = this.now() + PAIRING_DELIVERY_TTL_MS;
    return toAppStatus(session, this.store);
  }

  /**
   * 应用侧读取配对状态
   * @param pairId 可选的配对会话 ID
   * @returns 配对状态
   */
  async getAppStatus(pairId?: string): Promise<PairStatusResult | null> {
    if (!this.session) {
      return null;
    }
    const session = pairId ? this.requireSession(pairId) : this.session;
    await this.expireIfNeeded(session);
    return toAppStatus(session, this.store);
  }

  /**
   * 扩展轮询配对结果
   * @param pairId 配对会话 ID
   * @param identity 扩展身份
   * @returns 轮询结果，令牌仅下发一次
   */
  async pollPair(
    pairId: string,
    identity: { extensionId: string; installationId: string },
  ): Promise<PairPollResult> {
    const session = this.requireSession(pairId);
    await this.expireIfNeeded(session);
    if (
      session.request &&
      (session.request.extensionId !== identity.extensionId ||
        session.request.installationId !== identity.installationId)
    ) {
      throw new BridgeError('extension-rejected', '配对请求身份不匹配', 403);
    }
    const base: PairPollResult = {
      pairId: session.pairId,
      status: session.phase,
      expiresAt: session.expiresAt,
      reason: session.reason,
    };
    if (session.phase !== 'approved' || !session.token || session.tokenDelivered) {
      return base;
    }
    const token = session.token;
    session.token = undefined;
    session.tokenDelivered = true;
    return { ...base, token, clientId: session.clientId };
  }

  /**
   * 撤销可信客户端
   * @param clientId 客户端标识
   * @returns 是否成功
   */
  async revokeClient(clientId: string): Promise<boolean> {
    const revoked = await this.store.revoke(clientId);
    if (this.session?.clientId === clientId) {
      this.session.token = undefined;
      this.session.tokenDelivered = true;
    }
    return revoked;
  }

  /**
   * 读取当前配对阶段
   * @returns 配对阶段或 idle
   */
  getPhase(): PairPhase | 'idle' {
    return this.session?.phase ?? 'idle';
  }

  /**
   * 获取必需会话
   * @param pairId 可选的配对会话 ID
   * @returns 配对会话
   */
  private requireSession(pairId?: string): PairSession {
    if (!this.session) {
      throw new BridgeError('invalid-code', '没有进行中的配对会话', 404);
    }
    if (pairId && this.session.pairId !== pairId) {
      throw new BridgeError('invalid-code', '配对会话不存在', 404);
    }
    return this.session;
  }

  /**
   * 处理会话超时
   * @param session 配对会话
   */
  private async expireIfNeeded(session: PairSession): Promise<void> {
    await expireSessionIfNeeded(session, this.store, this.now());
  }
}
