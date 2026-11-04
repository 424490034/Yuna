/**
 * onebotGroupAdminCore — 群管命令解析与动作映射（纯函数）
 *
 * 负责命令别名归一、参数校验与 OneBot action 参数构造；无 IO，可独立单测。
 */

import type { OneBotGroupAdminItem } from './onebotFeatureGateCore';

/** 群管命令规范名 */
export type GroupAdminCommandName =
  | 'mute'
  | 'unmute'
  | 'kick'
  | 'clear'
  | 'notice'
  | 'essence'
  | 'card'
  | 'title'
  | 'setAdmin'
  | 'unsetAdmin';

/** 命令别名 → 规范名 */
const COMMAND_ALIASES: Record<string, GroupAdminCommandName> = {
  mute: 'mute',
  禁言: 'mute',
  unmute: 'unmute',
  解禁: 'unmute',
  解除禁言: 'unmute',
  kick: 'kick',
  踢: 'kick',
  踢人: 'kick',
  clear: 'clear',
  清屏: 'clear',
  notice: 'notice',
  公告: 'notice',
  essence: 'essence',
  精华: 'essence',
  card: 'card',
  名片: 'card',
  title: 'title',
  头衔: 'title',
  setadmin: 'setAdmin',
  设管理: 'setAdmin',
  设置管理: 'setAdmin',
  unsetadmin: 'unsetAdmin',
  撤管理: 'unsetAdmin',
  撤销管理: 'unsetAdmin',
};

/** 命令 → 子项开关 */
export const GROUP_ADMIN_ITEM_BY_COMMAND: Record<
  GroupAdminCommandName,
  OneBotGroupAdminItem
> = {
  mute: 'mute',
  unmute: 'unmute',
  kick: 'kick',
  clear: 'clear',
  notice: 'notice',
  essence: 'essence',
  card: 'card',
  title: 'title',
  setAdmin: 'setAdmin',
  unsetAdmin: 'unsetAdmin',
};

/** 解析后的命令 */
export interface ParsedGroupAdminCommand {
  /** 规范名 */
  name: GroupAdminCommandName;
  /** 原始参数 */
  args: string[];
}

/** 参数校验结果 */
export type GroupAdminValue =
  | { kind: 'mute'; userId: string; minutes: number }
  | { kind: 'unmute'; userId: string }
  | { kind: 'kick'; userId: string }
  | { kind: 'clear'; count: number }
  | { kind: 'notice'; content: string }
  | { kind: 'essence'; messageId: number }
  | { kind: 'card'; userId: string; card: string }
  | { kind: 'title'; userId: string; title: string }
  | { kind: 'setAdmin'; userId: string }
  | { kind: 'unsetAdmin'; userId: string };

/** 校验结果 */
export type GroupAdminValidation =
  | { ok: true; value: GroupAdminValue }
  | { ok: false; error: string };

/** 默认禁言分钟数 */
export const DEFAULT_MUTE_MINUTES = 10;

/** 最大禁言分钟数（24 小时） */
export const MAX_MUTE_MINUTES = 1440;

/** 默认清屏条数 */
export const DEFAULT_CLEAR_COUNT = 20;

/** 最大清屏条数 */
export const MAX_CLEAR_COUNT = 100;

/** 解析群管命令；非群管命令返回 null */
export function parseGroupAdminCommand(
  text: string,
): ParsedGroupAdminCommand | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith('/')) {
    return null;
  }
  const tokens = trimmed.slice(1).split(/\s+/).filter(Boolean);
  const head = tokens[0];
  if (!head) {
    return null;
  }
  const name = COMMAND_ALIASES[head.toLowerCase()];
  if (!name) {
    return null;
  }
  return { name, args: tokens.slice(1) };
}

/** 解析 QQ 号（5-12 位数字） */
function parseUserId(raw: string | undefined): string | null {
  const value = (raw ?? '').trim();
  return /^\d{5,12}$/.test(value) ? value : null;
}

/** 解析正整数并收敛区间 */
function parseIntInRange(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  const parsed = Number.parseInt(raw ?? '', 10);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(Math.max(parsed, min), max);
}

/** 校验命令参数并构造值 */
export function validateGroupAdminArgs(
  name: GroupAdminCommandName,
  args: readonly string[],
): GroupAdminValidation {
  switch (name) {
    case 'mute': {
      const userId = parseUserId(args[0]);
      if (!userId) {
        return { ok: false, error: '用法：/禁言 <QQ> [分钟]' };
      }
      return {
        ok: true,
        value: {
          kind: 'mute',
          userId,
          minutes: parseIntInRange(args[1], DEFAULT_MUTE_MINUTES, 1, MAX_MUTE_MINUTES),
        },
      };
    }
    case 'unmute':
    case 'kick':
    case 'setAdmin':
    case 'unsetAdmin': {
      const userId = parseUserId(args[0]);
      if (!userId) {
        return { ok: false, error: `用法：/${name} <QQ>` };
      }
      return { ok: true, value: { kind: name, userId } };
    }
    case 'clear':
      return {
        ok: true,
        value: {
          kind: 'clear',
          count: parseIntInRange(args[0], DEFAULT_CLEAR_COUNT, 1, MAX_CLEAR_COUNT),
        },
      };
    case 'notice': {
      const content = args.join(' ').trim();
      if (!content) {
        return { ok: false, error: '用法：/公告 <内容>' };
      }
      return { ok: true, value: { kind: 'notice', content: content.slice(0, 500) } };
    }
    case 'essence': {
      const messageId = Number.parseInt(args[0] ?? '', 10);
      if (!Number.isFinite(messageId) || messageId <= 0) {
        return { ok: false, error: '用法：/精华 <消息ID>' };
      }
      return { ok: true, value: { kind: 'essence', messageId } };
    }
    case 'card': {
      const userId = parseUserId(args[0]);
      const card = args.slice(1).join(' ').trim();
      if (!userId || !card) {
        return { ok: false, error: '用法：/名片 <QQ> <名片>' };
      }
      return { ok: true, value: { kind: 'card', userId, card: card.slice(0, 30) } };
    }
    case 'title': {
      const userId = parseUserId(args[0]);
      const title = args.slice(1).join(' ').trim();
      if (!userId || !title) {
        return { ok: false, error: '用法：/头衔 <QQ> <头衔>' };
      }
      return { ok: true, value: { kind: 'title', userId, title: title.slice(0, 18) } };
    }
    default:
      return { ok: false, error: '未知群管命令' };
  }
}

/** 动作构造结果 */
export interface GroupAdminAction {
  /** OneBot action 名 */
  action: string;
  /** 参数 */
  params: Record<string, unknown>;
}

/** 构造 OneBot action（clear 使用伪动作，由执行层展开） */
export function buildGroupAdminAction(
  value: GroupAdminValue,
  groupId: number,
): GroupAdminAction {
  switch (value.kind) {
    case 'mute':
      return {
        action: 'set_group_ban',
        params: {
          group_id: groupId,
          user_id: Number(value.userId),
          duration: value.minutes * 60,
        },
      };
    case 'unmute':
      return {
        action: 'set_group_ban',
        params: { group_id: groupId, user_id: Number(value.userId), duration: 0 },
      };
    case 'kick':
      return {
        action: 'set_group_kick',
        params: { group_id: groupId, user_id: Number(value.userId) },
      };
    case 'clear':
      return {
        action: 'clear_group_messages',
        params: { group_id: groupId, count: value.count },
      };
    case 'notice':
      return {
        action: '_send_group_notice',
        params: { group_id: groupId, content: value.content },
      };
    case 'essence':
      return { action: 'set_essence_msg', params: { message_id: value.messageId } };
    case 'card':
      return {
        action: 'set_group_card',
        params: {
          group_id: groupId,
          user_id: Number(value.userId),
          card: value.card,
        },
      };
    case 'title':
      return {
        action: 'set_group_special_title',
        params: {
          group_id: groupId,
          user_id: Number(value.userId),
          special_title: value.title,
        },
      };
    case 'setAdmin':
    case 'unsetAdmin':
      return {
        action: 'set_group_admin',
        params: {
          group_id: groupId,
          user_id: Number(value.userId),
          enable: value.kind === 'setAdmin',
        },
      };
    default:
      return { action: '', params: {} };
  }
}
