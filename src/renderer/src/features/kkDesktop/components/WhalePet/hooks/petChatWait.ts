/**
 * petChatWait — 桌宠对话回复收敛（退避轮询 + 终态提前收口 + 指定模型异步失败回落一次）。
 *
 * 轮次在无头渠道内异步执行，渲染层只能轮询会话历史判定回复落库；
 * 失败/中止轮不会产出助手消息，必须依据会话终态立即上报真实原因，避免空等满时长。
 */
import type { PetChatRpcResponse } from '../../../../../apis/ai/petDesktop';
import type { PetChatFetcher } from './petChatRpc';
import { flattenAssistantContent } from './petChatFlatten';

/** 轮询起始间隔（毫秒） */
export const PET_CHAT_POLL_START_MS = 300;
/** 每次轮询间隔增量（毫秒） */
export const PET_CHAT_POLL_STEP_MS = 150;
/** 轮询间隔上限（毫秒） */
export const PET_CHAT_POLL_MAX_MS = 1200;
/** 单轮等待总上限（毫秒） */
export const PET_CHAT_POLL_TOTAL_MS = 16_000;

/** 延时工具 */
const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** 历史消息条目（对话 RPC 返回；续跑轮带标记时需排除） */
interface PetChatHistoryMessage {
  /** 角色 */
  role: string;
  /** 正文（结构化包络或纯文本） */
  content?: string;
  /** 续跑轮标记（无头渠道自动续跑插入的消息不参与回复判定） */
  continuation?: boolean;
  /** 旁注标记（续跑轮也可能挂在 meta 上） */
  meta?: { continuation?: boolean };
}

/** 判定是否为无头续跑的插入消息（不当作本轮回复） */
const isContinuationMessage = (message: PetChatHistoryMessage): boolean =>
  message.continuation === true || message.meta?.continuation === true;

/** 读取本次响应中的助手消息（排除续跑插入消息） */
const readAssistantMessages = (
  response: { data?: PetChatRpcResponse } | undefined,
): PetChatHistoryMessage[] => {
  /** 历史消息 */
  const messages = response?.data?.messages ?? [];
  return messages.filter((item) => item.role === 'assistant' && !isContinuationMessage(item));
};

/** 读取会话助手消息数（回复落库判定基线；续跑插入消息不计入） */
export const readAssistantCount = async (
  chatFetch: PetChatFetcher,
  threadId: string,
): Promise<number> => {
  const response = await chatFetch({
    data: { action: 'threads:messages', args: [threadId], yunaWinId: '' },
  });
  return readAssistantMessages(response).length;
};

/** 会话快照代理条目（仅保留失败态识别所需字段） */
interface PetChatAgentEntry {
  /** 运行状态（failed/stopped 为终态失败） */
  status?: string;
  /** 最近错误 */
  lastError?: string | null;
  /** 是否后台子任务条目（子 agent 不决定本轮对话成败） */
  background?: boolean;
}

/**
 * 读取本轮会话失败原因（running/waiting_input 返回 null；终态失败返回错误文案）。
 *
 * 会话快照的 agents 表同时容纳宿主条目与历史子 agent 条目，历史子任务失败不代表本轮失败，
 * 因此只按宿主条目判定；宿主条目按 background 非 true 识别，缺失时退回首个条目。
 */
export const readSessionFailure = (
  response: { data?: PetChatRpcResponse } | undefined,
): string | null => {
  /** 会话快照代理表 */
  const agents = response?.data?.agentSession?.agents;
  if (!agents || typeof agents !== 'object') {
    return null;
  }
  /** 全部条目 */
  const entries = Object.values(agents) as PetChatAgentEntry[];
  // info 宿主条目优先（后台子 agent 条目不得参与本轮失败判定）
  const host = entries.find((entry) => entry && entry.background !== true) ?? entries[0];
  if (!host || typeof host !== 'object') {
    return null;
  }
  if (host.status === 'failed' || host.status === 'stopped') {
    return host.lastError?.trim() || (host.status === 'failed' ? '对话失败' : '对话已中止');
  }
  return null;
};

/** 等待助手回复落库的可选参数 */
export interface WaitAssistantReplyOptions {
  /** 本轮指定的模型（有值且轮次终态失败时回落一次） */
  modelId?: string;
  /** 回落重发（去掉模型派发并返回新的助手消息基线；不提供则不回落） */
  redispatch?: () => Promise<number>;
}

/**
 * 等待助手回复落库（退避轮询会话历史直至新增助手消息）。
 *
 * - 失败/中止终态立即上报真实原因，不再等满次数；
 * - 本轮指定模型且终态失败时回落一次（去掉 modelId 重发并重新等待，仅一次防循环）。
 */
export const waitAssistantReply = async (
  chatFetch: PetChatFetcher,
  threadId: string,
  baseline: number,
  options: WaitAssistantReplyOptions = {},
): Promise<string> => {
  /** 当前基线（回落重发后更新） */
  let currentBaseline = baseline;
  /** 已等待时长（毫秒） */
  let elapsed = 0;
  /** 当前轮询间隔（毫秒） */
  let interval = PET_CHAT_POLL_START_MS;
  /** 是否已回落过（仅一次） */
  let fallenBack = false;
  while (elapsed < PET_CHAT_POLL_TOTAL_MS) {
    const response = await chatFetch({
      data: { action: 'threads:messages', args: [threadId], yunaWinId: '' },
    });
    /** 终态失败原因（失败/中止轮不会产出助手消息，且模型错误可能已写入助手消息，必须先于回复判定） */
    const failure = readSessionFailure(response);
    if (failure) {
      if (options.modelId && options.redispatch && !fallenBack) {
        fallenBack = true;
        currentBaseline = await options.redispatch();
        continue;
      }
      throw new Error(failure);
    }
    /** 本轮新增助手消息 */
    const assistants = readAssistantMessages(response);
    if (assistants.length > currentBaseline) {
      /** 落库原文（结构化 JSON 包络或纯文本） */
      const raw = assistants[assistants.length - 1]?.content ?? '';
      // info 结构化载荷扁平化为可读正文（工具轨迹不进气泡），纯文本原样返回
      return flattenAssistantContent(raw);
    }
    await sleep(interval);
    elapsed += interval;
    interval = Math.min(interval + PET_CHAT_POLL_STEP_MS, PET_CHAT_POLL_MAX_MS);
  }
  throw new Error('回复超时');
};
