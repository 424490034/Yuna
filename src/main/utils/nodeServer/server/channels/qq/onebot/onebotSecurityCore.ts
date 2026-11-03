// src/main/utils/nodeServer/server/channels/qq/onebot/onebotSecurityCore.ts
// info OneBot 入站安全决策纯核心：白名单 fail-closed / @ 触发 / 角色 fail-closed / 脱敏（无 IO）

import type { OneBotEventFrame, OneBotMessageSegment } from './onebotProtocol';

// info 安全选项
export interface OneBotSecurityOptions {
  // info 私聊白名单（空即全拒）
  allowUsers: string[];
  // info 群聊白名单（空即全拒）
  allowGroups: string[];
  // info 群聊是否仅 @ 触发
  replyOnlyWhenMentioned: boolean;
  // info 纯文本 @ 别名（如机器人昵称）
  mentionAliases: string[];
  // info 机器人自身账号（at 段匹配用）
  selfAccountId: string;
  // info 是否绕过 @ 门禁（仅审批回复指令由适配器按待处理状态置位）
  bypassMentionGate?: boolean;
}

// info 入站决策结果
export type OneBotInboundDecision =
  | { allowed: true; isGroup: boolean }
  | { allowed: false; reason: string };

// info 入站角色：超管/管理员/访客
export type OneBotRole = 'owner' | 'admin' | 'guest';

// info 判别消息段是否 @ 机器人（账号命中或全体成员；data 缺失/畸形时安全返回 false）
function isMentionSegment(segment: OneBotMessageSegment, selfAccountId: string): boolean {
  if (segment?.type !== 'at') {
    return false;
  }
  const qq = segment.data?.qq;
  return qq === 'all' || String(qq ?? '') === selfAccountId;
}

// info 收集帧内可用于别名匹配的文本（字符串 message、各 text 段、raw_message）
function collectAliasTargets(frame: OneBotEventFrame): string[] {
  const targets: string[] = [];
  const message = frame.message;
  if (typeof message === 'string') {
    targets.push(message);
  } else if (Array.isArray(message)) {
    for (const segment of message) {
      const text = segment?.type === 'text' ? segment.data?.text : undefined;
      if (typeof text === 'string') {
        targets.push(text);
      }
    }
  }
  const raw = frame.raw_message;
  if (typeof raw === 'string') {
    targets.push(raw);
  }
  return targets;
}

// info 判定事件帧是否 @ 触发（at 段命中 / 纯文本别名开头命中）
export function isMentionedInText(frame: OneBotEventFrame, options: OneBotSecurityOptions): boolean {
  const message = frame.message;
  if (Array.isArray(message)) {
    if (message.some((segment) => isMentionSegment(segment, options.selfAccountId))) {
      return true;
    }
  }
  const targets = collectAliasTargets(frame);
  return options.mentionAliases.some((alias) => {
    const normalized = alias.trim();
    return normalized !== '' && targets.some((text) => text.trimStart().startsWith(normalized));
  });
}

// info 判定帧是否携带消息内容（空内容帧跳过 @ 门禁，仅白名单把关）
function hasMessageContent(frame: OneBotEventFrame): boolean {
  const message = frame.message;
  if (Array.isArray(message)) {
    return message.length > 0;
  }
  if (typeof message === 'string') {
    return message.trim().length > 0;
  }
  return (frame.raw_message ?? '').trim().length > 0;
}

// info 入站安全决策链：事件类型 → 白名单 → @ 触发
export function decideInbound(
  frame: OneBotEventFrame,
  options: OneBotSecurityOptions,
): OneBotInboundDecision {
  if (frame.post_type !== 'message') {
    return { allowed: false, reason: '非消息事件' };
  }
  const isGroup = frame.message_type === 'group' && typeof frame.group_id === 'number';
  if (isGroup) {
    const groupId = String(frame.group_id);
    if (!options.allowGroups.includes(groupId)) {
      return { allowed: false, reason: `群 ${groupId} 不在群白名单` };
    }
    if (
      options.replyOnlyWhenMentioned &&
      options.bypassMentionGate !== true &&
      hasMessageContent(frame) &&
      !isMentionedInText(frame, options)
    ) {
      return { allowed: false, reason: '群聊未 @ 机器人，不触发' };
    }
    return { allowed: true, isGroup: true };
  }
  const userId = String(frame.user_id);
  if (!options.allowUsers.includes(userId)) {
    return { allowed: false, reason: `用户 ${maskQqId(userId)} 不在私聊白名单` };
  }
  return { allowed: true, isGroup: false };
}

// info 角色判定 fail-closed：不在名单一律 guest
// info 角色名单由面板写入 onebot_config（模式 B）或 bot_meta（模式 A）
export function resolveRoles(params: {
  senderUserId: string;
  ownerIds: string[];
  adminIds: string[];
}): OneBotRole {
  if (params.ownerIds.includes(params.senderUserId)) {
    return 'owner';
  }
  if (params.adminIds.includes(params.senderUserId)) {
    return 'admin';
  }
  return 'guest';
}

// info QQ 号脱敏：保留前 3 后 2，过短全掩
export function maskQqId(id: string): string {
  if (id.length <= 5) {
    return '*'.repeat(id.length);
  }
  return `${id.slice(0, 3)}***${id.slice(-2)}`;
}
