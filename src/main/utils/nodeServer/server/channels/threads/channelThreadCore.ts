/**
 * channelThreadCore — 渠道线程绑定纯核心（无 IO、无 Electron 依赖）
 *
 * 职责：绑定 key 归一、聊天类型判定、工作区沙箱路径、过期与 LRU 淘汰策略，
 * 以及持久化数据的宽松解析。所有函数均可独立单测。
 */

import path from 'node:path';
import { normRootKey } from '../../../types/ide/workspaceFolders';

/** 聊天类型 */
export type ChannelChatKind = 'direct' | 'group' | 'channel' | 'unknown';

/** 绑定状态 */
export type ChannelThreadBindingStatus = 'active' | 'orphaned';

/** 渠道线程绑定 */
export interface ChannelThreadBinding {
  /** 归一后的绑定 key：channelType:accountId:externalChatId */
  key: string;
  /** 渠道类型 */
  channelType: string;
  /** 渠道账号 */
  accountId: string;
  /** 外部会话 id */
  externalChatId: string;
  /** 绑定的 yuna 线程 id */
  threadId: string;
  /** 渠道专用窗口 id（线程归属窗口） */
  yunaWinId: string;
  /** 线程工作区根 */
  workspaceRoot: string;
  /** 工作区身份键 */
  workspaceIdentity: string;
  /** 聊天类型 */
  chatKind: ChannelChatKind;
  /** 创建时间 */
  createdAt: number;
  /** 最后活跃时间 */
  lastActiveAt: number;
  /** 绑定状态 */
  status: ChannelThreadBindingStatus;
}

/** 绑定默认容量（超出按 LRU 淘汰） */
export const CHANNEL_THREAD_BINDING_MAX = 1000;

/** 绑定默认过期时长（30 天） */
export const CHANNEL_THREAD_BINDING_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** 渠道沙箱目录名 */
export const CHANNEL_WORKSPACE_SANDBOX_DIR = 'yuna-channel-workspaces';

/** 宽松字符串归一（trim） */
function normalizePart(value: string): string {
  return value.trim();
}

/** 宽松字符串读取（非字符串或空白返回空串） */
function readStr(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 宽松有限数字读取 */
function readFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** 生成绑定 key（渠道类型小写，账号与会话保留大小写） */
export function buildChannelThreadBindingKey(
  channelType: string,
  accountId: string,
  externalChatId: string,
): string {
  const type = normalizePart(channelType).toLowerCase();
  return `${type}:${normalizePart(accountId)}:${normalizePart(externalChatId)}`;
}

/** 生成渠道专用窗口 id */
export function buildChannelThreadWindowId(
  channelType: string,
  accountId: string,
): string {
  const type = normalizePart(channelType).toLowerCase();
  return `channel-win:${type}:${normalizePart(accountId)}`;
}

/** 判定聊天类型：显式类型优先，否则按渠道与会话 id 规则推断 */
export function resolveChannelThreadChatKind(
  channelType: string,
  externalChatId: string,
  explicit?: ChannelChatKind,
): ChannelChatKind {
  if (explicit) {
    return explicit;
  }
  const type = normalizePart(channelType).toLowerCase();
  const chatId = normalizePart(externalChatId);
  if (!chatId) {
    return 'unknown';
  }
  switch (type) {
    case 'telegram':
      // info Telegram 群组 chatId 为负数，私聊为正数
      return chatId.startsWith('-') ? 'group' : 'direct';
    case 'wechat':
      return 'direct';
    case 'feishu':
      // info 飞书 oc_ 为会话，ou_ 为用户
      if (chatId.startsWith('ou_')) {
        return 'direct';
      }
      return chatId.startsWith('oc_') ? 'group' : 'channel';
    case 'qq':
      if (chatId.startsWith('c2c:') || chatId.startsWith('dm:')) {
        return 'direct';
      }
      if (chatId.startsWith('group:')) {
        return 'group';
      }
      return chatId.startsWith('channel:') ? 'channel' : 'unknown';
    case 'onebot':
      // info OneBot 桥接：group: 前缀为群聊，其余为私聊
      return chatId.startsWith('group:') ? 'group' : 'direct';
    default:
      return 'unknown';
  }
}

/** 生成工作区身份键（与 IDE folder 身份同构） */
export function channelWorkspaceIdentityOf(workspaceRoot: string): string {
  return `folder:${normRootKey(workspaceRoot)}`;
}

/** 生成沙箱目录名（剔除路径分隔符与平台非法字符） */
export function buildChannelSandboxDirName(bindingKey: string): string {
  const sanitized = bindingKey
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return sanitized || 'binding';
}

/** 工作区根解析入参 */
export interface ResolveChannelWorkspaceRootInput {
  /** 渠道配置的默认工作区 */
  defaultWorkspaceRoot?: string;
  /** 渠道配置的工作区候选列表 */
  workspaceRoots?: readonly string[];
  /** 应用 userData 目录 */
  userDataDir: string;
  /** 绑定 key（用于派生沙箱目录） */
  bindingKey: string;
  /** 渠道类型（用于派生账号级控制室） */
  channelType?: string;
  /** 渠道账号（用于派生账号级控制室） */
  accountId?: string;
  /** 会话类型（direct=私聊控制室，group=独立群沙箱） */
  chatKind?: ChannelChatKind;
}

/**
 * 解析渠道线程工作区根。
 * 顺序：默认工作区 → 工作区列表首项 → userData 沙箱目录；
 * 明确禁止回落到 IDE 当前工作区。
 */
export function resolveChannelWorkspaceRoot(
  input: ResolveChannelWorkspaceRootInput,
): string {
  // info 群聊使用独立群沙箱，禁止继承私聊控制室或用户默认工作区
  if (input.chatKind === 'group') {
    const accountKey = buildChannelSandboxDirName(
      `${input.channelType ?? ''}:${input.accountId ?? ''}`,
    );
    return path.join(
      input.userDataDir,
      CHANNEL_WORKSPACE_SANDBOX_DIR,
      accountKey,
      'group',
      buildChannelSandboxDirName(input.bindingKey),
    );
  }

  const candidates = [
    input.defaultWorkspaceRoot ?? '',
    ...(input.workspaceRoots ?? []),
  ];
  for (const candidate of candidates) {
    const root = normalizePart(candidate);
    if (root) {
      return path.resolve(root);
    }
  }
  // info 私聊使用渠道账号级控制室，多个 peer 共享目录但各自持有线程
  if (input.chatKind === 'direct') {
    const accountKey = buildChannelSandboxDirName(
      `${input.channelType ?? ''}:${input.accountId ?? ''}`,
    );
    return path.join(
      input.userDataDir,
      CHANNEL_WORKSPACE_SANDBOX_DIR,
      accountKey,
      'supervisor',
    );
  }
  return path.join(
    input.userDataDir,
    CHANNEL_WORKSPACE_SANDBOX_DIR,
    buildChannelSandboxDirName(input.bindingKey),
  );
}

/** 判断绑定是否过期 */
export function isChannelBindingExpired(
  binding: ChannelThreadBinding,
  now: number,
  ttlMs: number = CHANNEL_THREAD_BINDING_TTL_MS,
): boolean {
  return now - binding.lastActiveAt > ttlMs;
}

/** 选出超出容量时需要淘汰的绑定 key（按最近活跃时间升序） */
export function pickLruEvictionKeys(
  bindings: readonly ChannelThreadBinding[],
  capacity: number,
): string[] {
  const excess = bindings.length - Math.max(0, capacity);
  if (excess <= 0) {
    return [];
  }
  return [...bindings]
    .sort((a, b) => a.lastActiveAt - b.lastActiveAt || a.createdAt - b.createdAt)
    .slice(0, excess)
    .map((binding) => binding.key);
}

/** 宽松解析持久化绑定；字段缺失或类型错误返回 null */
export function parseStoredChannelBinding(
  raw: unknown,
): ChannelThreadBinding | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const src = raw as Record<string, unknown>;
  const channelType = readStr(src.channelType);
  const accountId = readStr(src.accountId);
  const externalChatId = readStr(src.externalChatId);
  const threadId = readStr(src.threadId);
  const yunaWinId = readStr(src.yunaWinId);
  const workspaceRoot = readStr(src.workspaceRoot);
  const workspaceIdentity = readStr(src.workspaceIdentity);
  const chatKind = readStr(src.chatKind) as ChannelChatKind;
  const status = readStr(src.status) as ChannelThreadBindingStatus;
  const createdAt = readFiniteNumber(src.createdAt);
  const lastActiveAt = readFiniteNumber(src.lastActiveAt);

  if (
    !channelType ||
    !accountId ||
    !externalChatId ||
    !threadId ||
    !yunaWinId ||
    !workspaceRoot ||
    !workspaceIdentity ||
    !['direct', 'group', 'channel', 'unknown'].includes(chatKind) ||
    !['active', 'orphaned'].includes(status) ||
    createdAt === null ||
    lastActiveAt === null
  ) {
    return null;
  }

  return {
    key: buildChannelThreadBindingKey(channelType, accountId, externalChatId),
    channelType,
    accountId,
    externalChatId,
    threadId,
    yunaWinId,
    workspaceRoot,
    workspaceIdentity,
    chatKind,
    createdAt,
    lastActiveAt,
    status,
  };
}
