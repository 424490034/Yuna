/**
 * petChatTransport — 桌宠对话传输编排（专属线程解析 / 人设策略 / 续跑抑制 / 派发）。
 *
 * 与 React 解耦：入参为 RPC 调用器，便于单测与 hook 复用；回复收敛见 petChatWait.ts，
 * 内容扁平化见 petChatFlatten.ts。
 */
import type { PetChatMemoryFetcher, PetChatFetcher } from './petChatRpc';
import { buildSystemPrompt } from './petChatModel';

/** 注册人设策略（每次发送前刷新，环境行/记忆轮数/历史摘要变更即时生效；返回系统提示词本体） */
export const applyChatPolicy = async (
  memoryFetch: PetChatMemoryFetcher,
  params: {
    petId: string;
    threadId: string;
    persona: string;
    memoryRounds: number;
    envLine: string;
    /** 裁剪后的历史摘要（按 chatMemoryRounds 截断；空=不带历史） */
    historyDigest?: string;
    actions?: readonly string[];
    animationEnabled: boolean;
  },
): Promise<string> => {
  /** 动作清单说明（chatAnimationEnabled 时才交给模型） */
  const actionLine =
    params.animationEnabled && params.actions && params.actions.length > 0
      ? `\n\n需要表演动作时，在回复末尾追加 [动作:名称]，可用名称：${params.actions.join('、')}。`
      : '';
  const systemPrompt = `${buildSystemPrompt(
    params.persona,
    params.memoryRounds,
    params.envLine,
    params.historyDigest ?? '',
  )}${actionLine}`;
  await memoryFetch({
    data: {
      action: 'policy:set',
      petId: params.petId,
      threadId: params.threadId,
      systemPrompt,
      // info 无头渠道历史窗口：主进程按最近 N 轮裁剪真正送入模型的历史（0=只带本轮）
      historyRounds: Math.max(0, Math.trunc(params.memoryRounds)),
    },
  });
  return systemPrompt;
};

/**
 * 额外下发续跑抑制（独立策略动作）。
 *
 * 人设策略只承载提示词与历史窗口，续跑抑制单独走一次策略动作，
 * 避免桌宠专属线程被 goal/通用自动续跑插入的消息误当作本轮回复。
 */
export const applyContinuationSuppression = async (
  memoryFetch: PetChatMemoryFetcher,
  params: {
    petId: string;
    threadId: string;
    /** 与 applyChatPolicy 同源的系统提示词（策略动作要求非空提示词） */
    systemPrompt: string;
    /** 与 applyChatPolicy 同源的历史窗口轮数（策略整条覆盖，须一并下发） */
    historyRounds: number;
  },
): Promise<void> => {
  if (!params.systemPrompt.trim()) {
    return;
  }
  await memoryFetch({
    data: {
      action: 'policy:set',
      petId: params.petId,
      threadId: params.threadId,
      systemPrompt: params.systemPrompt,
      historyRounds: Math.max(0, Math.trunc(params.historyRounds)),
      // info 无头渠道显式跳过 goal / 通用自动续跑（主进程透传到轮次策略）
      suppressAutoContinuation: true,
    },
  });
};

/** 构造一轮派发载荷（附件 parts 与模型可选） */
export const buildChatSendPayload = (params: {
  threadId: string;
  text: string;
  modelId?: string;
  parts?: unknown[];
}): Record<string, unknown> => {
  /** 本轮载荷 */
  const payload: Record<string, unknown> = { threadId: params.threadId, text: params.text };
  if (params.parts && params.parts.length > 0) {
    payload.parts = params.parts;
  }
  if (params.modelId) {
    payload.modelId = params.modelId;
  }
  return payload;
};

/** 派发一轮对话（指定模型同步失败时回落当前对话模型重试一次） */
export const dispatchChatTurn = async (
  chatFetch: PetChatFetcher,
  params: {
    threadId: string;
    text: string;
    modelId?: string;
    parts?: unknown[];
  },
): Promise<void> => {
  const payload = buildChatSendPayload(params);
  const first = await chatFetch({ data: { action: 'chat:send', args: [payload], yunaWinId: '' } });
  if (first?.data?.ok) {
    return;
  }
  // info 回落：去掉指定模型，跟随当前对话模型重试一次
  if (params.modelId) {
    /** 回落载荷（无指定模型） */
    const fallbackPayload = buildChatSendPayload({ ...params, modelId: undefined });
    const retry = await chatFetch({
      data: { action: 'chat:send', args: [fallbackPayload], yunaWinId: '' },
    });
    if (retry?.data?.ok) {
      return;
    }
    throw new Error(String(retry?.data?.error ?? first?.data?.error ?? '对话发送失败'));
  }
  throw new Error(String(first?.data?.error ?? '对话发送失败'));
};

/** 解析专属线程（已登记复用，否则新建并持久化映射） */
export const ensureChatThread = async (
  memoryFetch: PetChatMemoryFetcher,
  petId: string,
): Promise<string> => {
  const response = await memoryFetch({ data: { action: 'thread:ensure', petId } });
  /** 专属线程 id */
  const threadId = response?.data?.threadId ?? '';
  if (!threadId) {
    throw new Error(response?.data?.error ?? '专属会话创建失败');
  }
  return threadId;
};

export type { PetChatMemoryFetcher, PetChatFetcher } from './petChatRpc';
export { flattenAssistantContent } from './petChatFlatten';
export {
  readAssistantCount,
  readSessionFailure,
  waitAssistantReply,
  PET_CHAT_POLL_START_MS,
  PET_CHAT_POLL_STEP_MS,
  PET_CHAT_POLL_MAX_MS,
  PET_CHAT_POLL_TOTAL_MS,
  type WaitAssistantReplyOptions,
} from './petChatWait';
