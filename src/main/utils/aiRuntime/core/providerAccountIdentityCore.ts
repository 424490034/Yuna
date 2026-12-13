/**
 * provider 账户身份（等价核，无 IO）
 *
 * 口径：
 * - 设备与账户身份由安装标识 + 服务账户键派生，同一账户稳定、不同账户隔离；
 * - 会话标识单独保留，轮换后只更换账户维度，缓存断点（会话）不漂移；
 * - 仅改写本进程生成的 JSON 形状元数据，外部 opaque / 旧伪装形状原样返回。
 */

import { createHash } from 'node:crypto';

/** Claude 元数据 user_id 的 JSON 形状 */
export interface ClaudeAccountMetadataIdentity {
  /** 设备标识（安装 + 账户派生） */
  deviceId: string;
  /** 会话标识（跨轮换稳定） */
  sessionId: string;
  /** 账户 UUID（服务账户派生） */
  accountUuid?: string;
}

/** 解析结果（外部形状返回 undefined） */
export interface ParsedClaudeAccountMetadata {
  /** 设备标识 */
  deviceId?: string;
  /** 会话标识 */
  sessionId?: string;
  /** 账户 UUID */
  accountUuid?: string;
}

/** 设备标识派生域 */
const DEVICE_ID_DOMAIN = 'yuna-provider-device-v1';
/** 账户 UUID 派生域 */
const ACCOUNT_UUID_DOMAIN = 'yuna-provider-account-v1';

/** 账户键规范化（去空白） */
function normalizeAccountKey(accountKey: string): string {
  return accountKey.trim();
}

/** 计算 sha256 摘要 */
function sha256Hex(...parts: string[]): string {
  const hash = createHash('sha256');
  for (const part of parts) {
    hash.update(part);
    hash.update('\u0000');
  }
  return hash.digest('hex');
}

/** 由 32 位十六进制摘要组装 UUID 形状 */
function formatUuid(digest: string): string {
  const hex = digest.slice(0, 32).toLowerCase();
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * 派生服务账户 UUID
 *
 * @param accountKey 服务账户键（凭证 / 账户标识）
 * @returns UUID 形状的稳定账户标识
 */
export function deriveProviderAccountUuid(accountKey: string): string {
  return formatUuid(sha256Hex(ACCOUNT_UUID_DOMAIN, normalizeAccountKey(accountKey)));
}

/**
 * 派生设备标识
 *
 * @param installId 安装标识
 * @param accountUuid 可选账户 UUID（账户维度隔离设备指纹）
 * @returns 十六进制设备标识
 */
export function deriveProviderDeviceId(installId: string, accountUuid?: string): string {
  const normalizedInstall = installId.trim();
  if (accountUuid && accountUuid.length > 0) {
    return sha256Hex(DEVICE_ID_DOMAIN, normalizedInstall, accountUuid);
  }
  return sha256Hex(DEVICE_ID_DOMAIN, normalizedInstall);
}

/**
 * 构造 Claude 元数据 user_id
 *
 * @param input 安装标识 / 服务账户键 / 会话标识
 * @returns JSON 形状元数据
 */
export function buildClaudeAccountMetadataUserId(input: {
  /** 安装标识 */
  installId: string;
  /** 服务账户键 */
  accountKey: string;
  /** 会话标识 */
  sessionId: string;
}): string {
  const accountUuid = deriveProviderAccountUuid(input.accountKey);
  const identity: ClaudeAccountMetadataIdentity = {
    deviceId: deriveProviderDeviceId(input.installId, accountUuid),
    sessionId: input.sessionId,
    accountUuid,
  };
  // info 键序与 Claude Code 一致：device_id → account_uuid → session_id
  return JSON.stringify({
    device_id: identity.deviceId,
    ...(identity.accountUuid ? { account_uuid: identity.accountUuid } : {}),
    session_id: identity.sessionId,
  });
}

/**
 * 解析 Claude 元数据 user_id（仅 JSON 形状）
 *
 * @param userId 元数据值
 * @returns 解析结果；非本进程 JSON 形状返回 undefined
 */
export function parseClaudeAccountMetadataUserId(userId: unknown): ParsedClaudeAccountMetadata | undefined {
  if (typeof userId !== 'string' || !userId.startsWith('{')) {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(userId);
  } catch {
    return undefined;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return undefined;
  }
  const record = parsed as Record<string, unknown>;
  const sessionId = typeof record.session_id === 'string' && record.session_id ? record.session_id : undefined;
  if (!sessionId) {
    return undefined;
  }
  return {
    sessionId,
    ...(typeof record.device_id === 'string' && record.device_id ? { deviceId: record.device_id } : {}),
    ...(typeof record.account_uuid === 'string' && record.account_uuid
      ? { accountUuid: record.account_uuid }
      : {}),
  };
}

/** 判断元数据值是否为本进程 JSON 形状 */
export function isClaudeAccountMetadataUserId(userId: unknown): boolean {
  return parseClaudeAccountMetadataUserId(userId) !== undefined;
}

/**
 * 把元数据 user_id 重绑到服务该请求的账户
 *
 * 会话标识优先保留原值（缓存断点稳定），账户维度随轮换更新；
 * 非 JSON 形状（外部 opaque / 旧伪装）原样返回，避免猜测外部内容。
 *
 * @param userId 现有元数据值
 * @param input 安装标识 / 服务账户键 / 可选会话覆盖
 * @returns 重绑后的元数据值（不可重绑时原值）
 */
export function rebindClaudeAccountMetadataUserId(
  userId: unknown,
  input: {
    /** 安装标识 */
    installId: string;
    /** 服务账户键 */
    accountKey: string;
    /** 可选会话覆盖（缺省保留原会话） */
    sessionId?: string;
  },
): unknown {
  const parsed = parseClaudeAccountMetadataUserId(userId);
  if (!parsed) {
    return userId;
  }
  const targetAccountUuid = deriveProviderAccountUuid(input.accountKey);
  if (parsed.accountUuid === targetAccountUuid) {
    return userId;
  }
  const sessionId = input.sessionId?.trim() || parsed.sessionId;
  if (!sessionId) {
    return userId;
  }
  return buildClaudeAccountMetadataUserId({
    installId: input.installId,
    accountKey: input.accountKey,
    sessionId,
  });
}

/**
 * 从元数据值提取会话标识（JSON 形状；旧伪装形状按 `_session_` 后缀）
 *
 * @param userId 元数据值
 * @returns 会话标识
 */
export function extractClaudeMetadataSessionId(userId: unknown): string | undefined {
  const parsed = parseClaudeAccountMetadataUserId(userId);
  if (parsed) {
    return parsed.sessionId;
  }
  if (typeof userId !== 'string') {
    return undefined;
  }
  const marker = '_session_';
  const index = userId.lastIndexOf(marker);
  if (index < 0) {
    return undefined;
  }
  const sessionId = userId.slice(index + marker.length);
  return sessionId || undefined;
}
