/**
 * onebotAgentTools：OneBot 渠道 agent 工具集。
 *
 * 按角色规则构建 qq_* 工具：默认 guest 只暴露只读工具，
 * member 及以上才获得撤回、表情、点赞等写工具。
 * 所有动作通过注入的 sendAction 调用 OneBot 协议，不直接持有适配器。
 */

import { tool as aiTool, type ToolSet } from 'ai';
import { z } from 'zod';

import type { OneBotAgentToolRole, OneBotConfig } from '../onebot.types';
import {
  DEFAULT_AGENT_TOOLS_ROLE,
  resolveFeatureAccess,
} from './onebotFeatureGateCore';
import { searchHistory } from './onebotHistorySearch';

/** OneBot 常用表情清单 */
export const ONEBOT_COMMON_FACES: ReadonlyArray<{ id: number; name: string }> = [
  { id: 0, name: '吃瓜' },
  { id: 1, name: '撇嘴' },
  { id: 2, name: '傻笑' },
  { id: 4, name: '心疼' },
  { id: 5, name: '鼓掌' },
  { id: 6, name: '恶心' },
  { id: 9, name: '攥拳' },
  { id: 10, name: '发愣' },
  { id: 13, name: '惊讶' },
  { id: 14, name: '哭着' },
  { id: 21, name: '可爱' },
  { id: 23, name: '愤怒' },
  { id: 27, name: '开心' },
  { id: 30, name: '赞同' },
  { id: 34, name: '疯狂' },
  { id: 63, name: '大哭' },
  { id: 66, name: '爱心' },
  { id: 79, name: '得意' },
  { id: 110, name: '累了' },
  { id: 128, name: '笑哭' },
];

/** 只读工具名，guest 可见 */
export const ONEBOT_AGENT_READONLY_TOOL_NAMES: readonly string[] = [
  'qq_member_info',
  'qq_recent_history',
  'qq_search_history',
  'qq_face_list',
];

/** 写工具名，member 及以上可见 */
export const ONEBOT_AGENT_WRITE_TOOL_NAMES: readonly string[] = [
  'qq_recall',
  'qq_react',
  'qq_face_send',
];

/** agent 工具工作层级 */
export type OneBotAgentToolTier = 'none' | 'readonly' | 'full';

/** agent 工具依赖 */
export interface OneBotAgentToolContext {
  /** 当前 OneBot 配置 */
  config: OneBotConfig;
  /** 当前账号 */
  accountId: string;
  /** 当前会话，group:xxx 或 private:xxx */
  chatId: string;
  /** 当前发言用户 */
  userId: string;
  /** OneBot 协议动作执行器 */
  sendAction: (
    action: string,
    params: Record<string, unknown>,
  ) => Promise<unknown>;
}

/** 成员资料参数 */
interface MemberInfoInput {
  /** QQ 号 */
  user_id: number;
  /** 群号，缺省时从当前群聊推断 */
  group_id?: number;
}

/** 最近消息参数 */
interface RecentHistoryInput {
  /** 取回数量，默认 10，最大 20 */
  count?: number;
}

/** 本地历史搜索参数 */
interface SearchHistoryInput {
  /** 关键词 */
  keyword: string;
  /** 回溯天数，默认 7 */
  days?: number;
  /** 返回条数，默认 10，最大 20 */
  limit?: number;
}

/** 撤回参数 */
interface RecallInput {
  /** 消息 ID */
  message_id: number;
}

/** 点赞参数 */
interface ReactInput {
  /** 消息 ID */
  message_id: number;
  /** 表情 ID */
  emoji_id: string;
}

/** 发表情参数 */
interface FaceSendInput {
  /** 表情 ID */
  face_id: number;
}

/** 按角色解析工具层级 */
export function resolveOneBotAgentToolTier(
  config: OneBotConfig,
  role: 'owner' | 'admin' | 'member',
): OneBotAgentToolTier {
  // 功能门与最低角色均不满足时不暴露任何工具
  const access = resolveFeatureAccess(config, role, 'agentTools');
  if (!access.allowed) {
    return 'none';
  }
  // 默认 guest 仅只读，提升到 member 才开放写工具
  const minimum: OneBotAgentToolRole =
    config.agentToolsRoleAccess ?? DEFAULT_AGENT_TOOLS_ROLE;
  return minimum === 'guest' ? 'readonly' : 'full';
}

/** 从会话 ID 或显式参数解析群号 */
function resolveGroupId(chatId: string, explicit?: number): number | null {
  // 显式群号优先，必须为正整数
  if (typeof explicit === 'number' && Number.isFinite(explicit) && explicit > 0) {
    return explicit;
  }
  // 群聊会话 ID 前缀为 group:
  if (!chatId.startsWith('group:')) {
    return null;
  }
  const parsed = Number(chatId.slice('group:'.length));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/** 从开放消息段取可读文本 */
function extractMessageText(message: unknown): string {
  // 字符串消息直接返回
  if (typeof message === 'string') {
    return message;
  }
  // 段数组按类型拼接 text、at、face
  if (!Array.isArray(message)) {
    return '';
  }
  const parts: string[] = [];
  for (const item of message) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const segment = item as { type?: unknown; data?: Record<string, unknown> };
    if (segment.type === 'text' && typeof segment.data?.text === 'string') {
      parts.push(segment.data.text);
    } else if (segment.type === 'at' && segment.data?.qq !== undefined) {
      parts.push(`@${String(segment.data.qq)}`);
    } else if (segment.type === 'face' && segment.data?.id !== undefined) {
      parts.push(`[表情 ${String(segment.data.id)}]`);
    }
  }
  return parts.join('');
}

/** 归一化历史动作响应为可读文本 */
function normalizeHistoryResponse(data: unknown): string {
  // 只接收带 messages 数组的响应
  const messages = (data as { messages?: unknown } | null)?.messages;
  if (!Array.isArray(messages)) {
    return JSON.stringify({ messages: [] });
  }
  const rows = messages.slice(-20).map((raw) => {
    const item = raw as {
      message_id?: unknown;
      time?: unknown;
      sender?: { nickname?: unknown; card?: unknown };
      raw_message?: unknown;
      message?: unknown;
    };
    const sender =
      typeof item.sender?.card === 'string' && item.sender.card.trim()
        ? item.sender.card
        : typeof item.sender?.nickname === 'string'
          ? item.sender.nickname
          : '未知';
    const text =
      typeof item.raw_message === 'string' && item.raw_message.trim()
        ? item.raw_message
        : extractMessageText(item.message);
    return {
      message_id: item.message_id ?? null,
      time: item.time ?? null,
      sender,
      text: text.slice(0, 200),
    };
  });
  return JSON.stringify({ messages: rows });
}

/** 执行 OneBot 动作并转为结果字符串 */
async function runAction(
  ctx: OneBotAgentToolContext,
  action: string,
  params: Record<string, unknown>,
): Promise<string> {
  try {
    const data = await ctx.sendAction(action, params);
    return JSON.stringify({ ok: true, data: data ?? null });
  } catch (error) {
    return JSON.stringify({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/** 构建只读工具 */
function createReadonlyTools(ctx: OneBotAgentToolContext): ToolSet {
  return {
    qq_member_info: aiTool({
      description: '获取群成员资料，包括昵称、群名片和身份。必须在群聊中使用。',
      inputSchema: z.object({
        user_id: z.number().int().positive().describe('QQ 号'),
        group_id: z.number().int().positive().optional().describe('群号，默认当前群'),
      }),
      execute: async (input: MemberInfoInput): Promise<string> => {
        const groupId = resolveGroupId(ctx.chatId, input.group_id);
        if (!groupId) {
          return JSON.stringify({ ok: false, error: '仅支持群聊查询成员' });
        }
        return runAction(ctx, 'get_group_member_info', {
          group_id: groupId,
          user_id: input.user_id,
          no_cache: false,
        });
      },
    }),
    qq_recent_history: aiTool({
      description: '获取当前会话最近消息，最多 20 条。',
      inputSchema: z.object({
        count: z.number().int().min(1).max(20).optional().describe('取回数量，默认 10'),
      }),
      execute: async (input: RecentHistoryInput): Promise<string> => {
        const count = input.count ?? 10;
        const groupId = resolveGroupId(ctx.chatId);
        const action = groupId ? 'get_group_msg_history' : 'get_friend_msg_history';
        const params: Record<string, unknown> = groupId
          ? { group_id: groupId, count }
          : { user_id: Number(ctx.userId), count };
        try {
          const data = await ctx.sendAction(action, params);
          return normalizeHistoryResponse(data);
        } catch (error) {
          return JSON.stringify({
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      },
    }),
    qq_search_history: aiTool({
      description: '在本地历史归档中搜索当前会话的关键词记录。',
      inputSchema: z.object({
        keyword: z.string().trim().min(1).describe('搜索关键词'),
        days: z.number().int().min(1).max(30).optional().describe('回溯天数，默认 7'),
        limit: z.number().int().min(1).max(20).optional().describe('返回条数，默认 10'),
      }),
      execute: async (input: SearchHistoryInput): Promise<string> => {
        const hits = await searchHistory({
          accountId: ctx.accountId,
          chatId: ctx.chatId,
          keyword: input.keyword,
          days: input.days ?? 7,
          limit: input.limit ?? 10,
        });
        return JSON.stringify({
          hits: hits.map((hit) => ({
            ts: hit.ts,
            sender: hit.senderName,
            text: hit.text,
          })),
        });
      },
    }),
    qq_face_list: aiTool({
      description: '列出常用 QQ 表情 ID，供 qq_face_send 使用。',
      inputSchema: z.object({}),
      execute: async (): Promise<string> => JSON.stringify(ONEBOT_COMMON_FACES),
    }),
  };
}

/** 构建写工具 */
function createWriteTools(ctx: OneBotAgentToolContext): ToolSet {
  return {
    qq_recall: aiTool({
      description: '撤回指定消息，需要机器人具备群成员或管理员权限。',
      inputSchema: z.object({
        message_id: z.number().int().positive().describe('要撤回的消息 ID'),
      }),
      execute: async (input: RecallInput): Promise<string> =>
        runAction(ctx, 'delete_msg', { message_id: input.message_id }),
    }),
    qq_react: aiTool({
      description: '给指定消息贴表情回应，使用 NapCat set_msg_emoji_like。',
      inputSchema: z.object({
        message_id: z.number().int().positive().describe('消息 ID'),
        emoji_id: z.string().trim().min(1).describe('表情 ID，例如 128077'),
      }),
      execute: async (input: ReactInput): Promise<string> =>
        runAction(ctx, 'set_msg_emoji_like', {
          message_id: input.message_id,
          emoji_id: input.emoji_id,
        }),
    }),
    qq_face_send: aiTool({
      description: '在当前会话发送一个 QQ 表情。',
      inputSchema: z.object({
        face_id: z.number().int().min(0).describe('表情 ID，可先调 qq_face_list'),
      }),
      execute: async (input: FaceSendInput): Promise<string> => {
        const groupId = resolveGroupId(ctx.chatId);
        const action = groupId ? 'send_group_msg' : 'send_private_msg';
        const params: Record<string, unknown> = groupId
          ? {
              group_id: groupId,
              message: [{ type: 'face', data: { id: String(input.face_id) } }],
            }
          : {
              user_id: Number(ctx.userId),
              message: [{ type: 'face', data: { id: String(input.face_id) } }],
            };
        return runAction(ctx, action, params);
      },
    }),
  };
}

/** 构建当前角色可用的 OneBot agent 工具集 */
export function createOneBotAgentToolSet(
  ctx: OneBotAgentToolContext,
  role: 'owner' | 'admin' | 'member',
): ToolSet {
  // 根据功能门和角色确定工具层级
  const tier = resolveOneBotAgentToolTier(ctx.config, role);
  if (tier === 'none') {
    return {};
  }
  const tools: ToolSet = { ...createReadonlyTools(ctx) };
  if (tier === 'full') {
    Object.assign(tools, createWriteTools(ctx));
  }
  return tools;
}
