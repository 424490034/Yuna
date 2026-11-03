/**
 * qqCommandView — QQ / OneBot 命令配置视图纯函数
 *
 * 负责从渠道配置解析角色、模型与白名单摘要，并生成状态 / 延迟文案；
 * 无 IO、无执行副作用，便于复用与单测。
 */

import type { ChannelConfig, ChannelHealth } from './types';
import { resolveRoles, type OneBotRole } from './qq/onebot/onebotSecurityCore';

// info 角色配置
export interface CommandRoleConfig {
  // info 超管 ID 列表
  ownerIds: string[];
  // info 管理员 ID 列表
  adminIds: string[];
}

// info 宽松对象读取
export function readObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

// info 宽松字符串数组读取
export function readStringList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    .map((item) => item.trim());
}

// info 解析 JSON 对象（非法内容回落空对象）
export function readJsonObject(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'string' || raw.trim() === '') {
    return {};
  }
  try {
    return readObject(JSON.parse(raw) as unknown);
  } catch {
    // info 配置损坏时按空对象降级，避免命令执行中断
    return {};
  }
}

// info 读取渠道自定义配置（仅保留字符串值）
export function readCustom(config: ChannelConfig | null): Record<string, string> {
  const custom = readObject(config?.custom);
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(custom)) {
    if (typeof value === 'string') {
      result[key] = value;
    }
  }
  return result;
}

// info 读取配置中的 accountId
export function readAccountId(raw: unknown): string {
  const config = readObject(raw);
  return typeof config.accountId === 'string' ? config.accountId : '';
}

// info 解析命令角色配置：OneBot 取 onebot_config，QQ 取 bot_meta
export function resolveCommandRoleConfig(
  channelType: string,
  config: ChannelConfig | null,
): CommandRoleConfig {
  const custom = readCustom(config);
  if (channelType === 'onebot') {
    const onebot = readJsonObject(custom.onebot_config);
    return {
      ownerIds: readStringList(onebot.ownerIds),
      adminIds: readStringList(onebot.adminIds),
    };
  }
  if (channelType === 'qq') {
    const meta = readJsonObject(custom.bot_meta);
    return {
      ownerIds: readStringList(meta.ownerIds ?? meta.owner_ids),
      adminIds: readStringList(meta.adminIds ?? meta.admin_ids),
    };
  }
  return { ownerIds: [], adminIds: [] };
}

// info 解析发送者角色（fail-closed：不在名单即 guest）
export function resolveCommandRole(
  channelType: string,
  config: ChannelConfig | null,
  senderUserId: string,
): OneBotRole {
  const roles = resolveCommandRoleConfig(channelType, config);
  return resolveRoles({ senderUserId, ...roles });
}

// info 读取当前 bot 模型（空串表示跟随全局默认）
export function readBotModel(config: ChannelConfig | null): string {
  const meta = readJsonObject(readCustom(config).bot_meta);
  return typeof meta.model === 'string' ? meta.model.trim() : '';
}

// info 读取 QQ 访问档位展示值
function readAccessMode(value: unknown): string {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : 'allowlist';
}

// info 构造白名单摘要行
function buildWhitelistLines(channelType: string, config: ChannelConfig | null): string[] {
  const custom = readCustom(config);
  if (channelType === 'onebot') {
    const onebot = readJsonObject(custom.onebot_config);
    return [
      `白名单: 私聊 ${readStringList(onebot.allowUsers).length} 个 / 群 ${readStringList(onebot.allowGroups).length} 个`,
      `群聊触发: ${onebot.replyOnlyWhenMentioned === false ? '全部消息' : '仅 @ 机器人'}`,
    ];
  }
  const access = readJsonObject(custom.qq_access);
  const meta = readJsonObject(custom.bot_meta);
  const chatIds = Array.isArray(config?.allowed_chat_ids) ? config.allowed_chat_ids : [];
  return [
    `白名单: 私聊 ${readAccessMode(access.c2c)} / 群 ${readAccessMode(access.group)}`,
    `会话白名单: ${chatIds.length} 个`,
    `用户白名单: ${readStringList(meta.allowed_user_ids).length} 个`,
  ];
}

// info 构造 bot 状态文案
export function buildBotStatusText(input: {
  channelType: string;
  config: ChannelConfig | null;
  health: ChannelHealth | null;
  bindingThreadId?: string;
}): string {
  const { channelType, config, health, bindingThreadId } = input;
  const model = readBotModel(config);
  const connection = health
    ? health.healthy
      ? '在线'
      : `离线${health.detail ? `（${health.detail}）` : ''}`
    : '未知';
  const roles = resolveCommandRoleConfig(channelType, config);
  return [
    `连接状态: ${connection}`,
    `当前模型: \`${model || '跟随全局默认'}\``,
    `线程 ID: ${bindingThreadId ? `\`${bindingThreadId}\`` : '未绑定'}`,
    ...buildWhitelistLines(channelType, config),
    `角色: 超管 ${roles.ownerIds.length} 人 / 管理员 ${roles.adminIds.length} 人`,
  ].join('\n');
}

// info 构造延迟文案
export function buildPingText(receivedAt: number | undefined, now: number): string {
  const received = typeof receivedAt === 'number' && Number.isFinite(receivedAt) ? receivedAt : now;
  const latency = Math.max(0, Math.round(now - received));
  return `Pong! 延迟 ${latency} ms。`;
}
