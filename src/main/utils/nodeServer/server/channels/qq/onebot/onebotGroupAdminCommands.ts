/**
 * onebotGroupAdminCommands — 群管命令执行层
 *
 * 负责权限判定、kick 二次确认、OneBot action 调用与结果回复；命中即拦截模型轮次。
 */

import type { OneBotConfig } from '../onebot.types';
import {
  GROUP_ADMIN_ITEM_BY_COMMAND,
  buildGroupAdminAction,
  parseGroupAdminCommand,
  validateGroupAdminArgs,
  type GroupAdminValue,
} from './onebotGroupAdminCore';
import { resolveFeatureAccess } from './onebotFeatureGateCore';

/** 执行依赖 */
export interface GroupAdminCommandDeps {
  /** 调用 OneBot action */
  sendAction: (
    action: string,
    params: Record<string, unknown>,
  ) => Promise<unknown>;
  /** 回复文本 */
  reply: (chatId: string, text: string) => Promise<void>;
  /** 时钟 */
  now: () => number;
}

/** 执行入参 */
export interface GroupAdminCommandInput {
  /** 原始文本 */
  text: string;
  /** 会话 id（group:<id>） */
  chatId: string;
  /** 群号 */
  groupId: number;
  /** 操作者 QQ */
  userId: string;
  /** 操作者角色 */
  role: 'owner' | 'admin' | 'member';
  /** OneBot 配置 */
  config: OneBotConfig;
  /** 依赖 */
  deps: GroupAdminCommandDeps;
  /** kick 确认存储（可注入） */
  kickStore?: KickConfirmationStore;
}

/** kick 二次确认存储（60 秒有效） */
export class KickConfirmationStore {
  /** 待确认 key → 过期时间 */
  private readonly pending = new Map<string, number>();

  constructor(
    private readonly ttlMs: number = 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  /** 登记待确认 */
  arm(key: string): void {
    this.pending.set(key, this.now() + this.ttlMs);
  }

  /** 消费确认；过期或不存在返回 false */
  consume(key: string): boolean {
    const expiresAt = this.pending.get(key);
    this.pending.delete(key);
    return expiresAt !== undefined && expiresAt >= this.now();
  }

  /** 清空 */
  clear(): void {
    this.pending.clear();
  }
}

/** 默认确认存储 */
const defaultKickStore = new KickConfirmationStore();

/** 成功回复文案 */
function successText(value: GroupAdminValue): string {
  switch (value.kind) {
    case 'mute':
      return `已禁言 ${value.userId} ${value.minutes} 分钟`;
    case 'unmute':
      return `已解除 ${value.userId} 的禁言`;
    case 'kick':
      return `已移出 ${value.userId}`;
    case 'clear':
      return `已清理 ${value.count} 条消息`;
    case 'notice':
      return '群公告已发布';
    case 'essence':
      return '已设为精华';
    case 'card':
      return `已更新 ${value.userId} 的群名片`;
    case 'title':
      return `已设置 ${value.userId} 的头衔`;
    case 'setAdmin':
      return `已设置 ${value.userId} 为管理员`;
    default:
      return `已撤销 ${value.userId} 的管理员`;
  }
}

/** 执行清屏：拉取最近消息并逐条撤回 */
async function clearGroupMessages(
  deps: GroupAdminCommandDeps,
  groupId: number,
  count: number,
): Promise<string> {
  const history = (await deps.sendAction('get_group_msg_history', {
    group_id: groupId,
    count,
  })) as { messages?: Array<{ message_id?: number }> } | null;
  const ids = (history?.messages ?? [])
    .map((item) => item.message_id)
    .filter((id): id is number => typeof id === 'number' && id > 0);
  for (const messageId of ids) {
    await deps.sendAction('delete_msg', { message_id: messageId });
  }
  return `已清理 ${ids.length} 条消息`;
}

/** 处理群管命令；非群管命令返回 false */
export async function maybeHandleGroupAdminCommand(
  input: GroupAdminCommandInput,
): Promise<boolean> {
  const parsed = parseGroupAdminCommand(input.text);
  if (!parsed) {
    return false;
  }
  const { deps } = input;
  if (!input.chatId.startsWith('group:')) {
    await deps.reply(input.chatId, '群管命令仅支持群聊');
    return true;
  }
  const access = resolveFeatureAccess(
    input.config,
    input.role,
    `groupAdmin.${GROUP_ADMIN_ITEM_BY_COMMAND[parsed.name]}`,
  );
  if (!access.allowed) {
    await deps.reply(input.chatId, access.reason ?? '无权限执行该命令');
    return true;
  }
  const validation = validateGroupAdminArgs(parsed.name, parsed.args);
  if (!validation.ok) {
    await deps.reply(input.chatId, validation.error);
    return true;
  }
  const value = validation.value;
  if (value.kind === 'kick') {
    const store = input.kickStore ?? defaultKickStore;
    const key = `${input.groupId}:${input.userId}:${value.userId}`;
    if (!store.consume(key)) {
      store.arm(key);
      await deps.reply(
        input.chatId,
        `再次发送 /kick ${value.userId} 以确认移出（60 秒内有效）`,
      );
      return true;
    }
  }
  try {
    if (value.kind === 'clear') {
      const text = await clearGroupMessages(deps, input.groupId, value.count);
      await deps.reply(input.chatId, text);
      return true;
    }
    const action = buildGroupAdminAction(value, input.groupId);
    await deps.sendAction(action.action, action.params);
    await deps.reply(input.chatId, successText(value));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await deps.reply(input.chatId, `群管操作失败：${message}`);
  }
  return true;
}
