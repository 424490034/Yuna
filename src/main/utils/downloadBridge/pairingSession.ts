import { BridgeError } from './errors';
import { assertTrustedExtensionIdentity } from './extensionTrust';
import { formatPairingCode } from './pairingCode';
import type { TrustedClientStore } from './tokenStore';
import type {
  BridgeBrowser,
  PairClientInfo,
  PairPhase,
  PairRequestInfo,
  PairStatusResult,
} from './types';

/** 配对服务配置 */
export interface PairingServiceOptions {
  /** 可信客户端存储 */
  store: TrustedClientStore;
  /** 时钟 */
  now?: () => number;
  /** 配对码生成器 */
  generateCode?: () => string;
  /** 配对会话 ID生成器 */
  createPairId?: () => string;
  /** 受信扩展 ID 列表 */
  trustedExtensionIds?: readonly string[];
}

/** 配对会话 */
export interface PairSession {
  /** 配对会话 ID */
  pairId: string;
  /** 规范化配对码 */
  code: string;
  /** 创建时间 */
  createdAt: number;
  /** 过期时间 */
  expiresAt: number;
  /** 剩余尝试次数 */
  attemptsRemaining: number;
  /** 当前阶段 */
  phase: PairPhase;
  /** 扩展请求信息 */
  request?: PairRequestInfo;
  /** 已批准客户端标识 */
  clientId?: string;
  /** 待领取令牌 */
  token?: string;
  /** 令牌是否已领取 */
  tokenDelivered: boolean;
  /** 失败原因 */
  reason?: PairStatusResult['reason'];
}

/** 扩展提交配对请求参数 */
export interface SubmitPairRequestInput {
  /** 用户输入配对码 */
  code: string;
  /** 浏览器类型 */
  browser: BridgeBrowser;
  /** 扩展 ID */
  extensionId: string;
  /** 安装标识 */
  installationId: string;
  /** 已验证来源 */
  origin: string;
  /** 客户端信息 */
  client?: PairClientInfo;
}

/**
 * 校验配对请求的扩展身份与来源
 * @param input 配对请求
 * @param trusted 受信扩展 ID 列表
 */
export const assertPairRequestTrust = (
  identity: {
    origin: string;
    browser: BridgeBrowser;
    extensionId: string;
  },
  trusted: readonly string[] | undefined,
): void => {
  assertTrustedExtensionIdentity({ ...identity, trusted });
};

/**
 * 记录身份校验失败并返回拒绝原因
 * @param session 配对会话
 * @param error 校验错误
 * @returns 失败原因
 */
export const rejectPairRequest = (
  session: PairSession,
  error: unknown,
): PairStatusResult['reason'] => {
  const reason = error instanceof BridgeError ? error.reason : 'extension-rejected';
  session.phase = 'denied';
  session.reason = reason;
  return reason;
};

/**
 * 批准前再次校验来源，失败时标记拒绝并抛出
 * @param session 配对会话
 * @param request 配对请求
 * @param trusted 受信扩展 ID 列表
 */
export const assertApprovalTrust = (
  session: PairSession,
  request: PairRequestInfo,
  trusted: readonly string[],
): void => {
  try {
    assertPairRequestTrust(request, trusted);
  } catch (error) {
    rejectPairRequest(session, error);
    throw error;
  }
};

/**
 * 处理会话超时
 * @param session 配对会话
 * @param store 可信客户端存储
 * @param now 当前时间
 */
export const expireSessionIfNeeded = async (
  session: PairSession,
  store: TrustedClientStore,
  now: number,
): Promise<void> => {
  if (now <= session.expiresAt) {
    return;
  }
  if (session.phase === 'approved' && !session.tokenDelivered && session.clientId) {
    await store.revoke(session.clientId);
  }
  if (
    session.phase === 'pending' ||
    session.phase === 'awaiting-confirmation' ||
    session.phase === 'approved'
  ) {
    session.phase = 'expired';
    session.reason = 'timeout';
    session.token = undefined;
  }
};

/**
 * 消耗一次错误尝试
 * @param session 配对会话
 */
export const consumePairAttempt = (session: PairSession): void => {
  session.attemptsRemaining -= 1;
  if (session.attemptsRemaining <= 0) {
    session.phase = 'failed';
    session.reason = 'too-many-attempts';
  }
};

/**
 * 转换为应用侧状态
 * @param session 配对会话
 * @param store 可信客户端存储
 * @returns 配对状态
 */
export const toAppStatus = (
  session: PairSession,
  store: TrustedClientStore,
): PairStatusResult => {
  const client = session.clientId
    ? store.list().find((item) => item.id === session.clientId)
    : undefined;
  return {
    pairId: session.pairId,
    status: session.phase,
    code: session.phase === 'pending' ? session.code : undefined,
    formattedCode:
      session.phase === 'pending' ? formatPairingCode(session.code) : undefined,
    expiresAt: session.expiresAt,
    attemptsRemaining: session.attemptsRemaining,
    request: session.phase === 'awaiting-confirmation' ? session.request : undefined,
    client,
    reason: session.reason,
  };
};
