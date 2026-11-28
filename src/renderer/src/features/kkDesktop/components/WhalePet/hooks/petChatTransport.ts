/**
 * petChatTransport — 桌宠对话传输编排（专属线程解析 / 人设策略 / 派发与回复收敛）。
 *
 * 与 React 解耦：入参为 RPC 调用器，便于单测与 hook 复用；hook 只持有状态与编排顺序。
 */
import type { AxiosRequestConfig } from 'axios';
import type {
  IdeChatRpcBody,
  PetChatMemoryBody,
  PetChatMemoryResponse,
  PetChatRpcResponse,
} from '../../../../../apis/ai/petDesktop';
import { buildSystemPrompt } from './petChatModel';

/** 记忆 RPC 调用器（与 useRequest 返回的 fetcher 同签名，仅消费 data） */
export type PetChatMemoryFetcher = (
  config?: AxiosRequestConfig<PetChatMemoryBody>,
) => Promise<{ data?: PetChatMemoryResponse } | undefined>;

/** 对话 RPC 调用器（与 useRequest 返回的 fetcher 同签名） */
export type PetChatFetcher = (
  config?: AxiosRequestConfig<IdeChatRpcBody>,
) => Promise<{ data?: PetChatRpcResponse } | undefined>;

/** 轮询会话历史的间隔与上限（等待流式轮次落库） */
export const PET_CHAT_POLL_MS = 400;
export const PET_CHAT_POLL_ATTEMPTS = 150;

/** 延时工具 */
const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** 读取会话助手消息数（回复落库判定基线） */
export const readAssistantCount = async (
  chatFetch: PetChatFetcher,
  threadId: string,
): Promise<number> => {
  const response = await chatFetch({
    data: { action: 'threads:messages', args: [threadId], yunaWinId: '' },
  });
  /** 历史消息 */
  const messages = response?.data?.messages ?? [];
  return messages.filter((item) => item.role === 'assistant').length;
};

/** 等待助手回复落库（轮询会话历史直至新增助手消息） */
export const waitAssistantReply = async (
  chatFetch: PetChatFetcher,
  threadId: string,
  baseline: number,
): Promise<string> => {
  for (let attempt = 0; attempt < PET_CHAT_POLL_ATTEMPTS; attempt += 1) {
    if (attempt > 0) {
      await sleep(PET_CHAT_POLL_MS);
    }
    const response = await chatFetch({
      data: { action: 'threads:messages', args: [threadId], yunaWinId: '' },
    });
    /** 历史消息 */
    const messages = response?.data?.messages ?? [];
    /** 助手消息列表 */
    const assistants = messages.filter((item) => item.role === 'assistant');
    if (assistants.length > baseline) {
      return assistants[assistants.length - 1]?.content ?? '';
    }
  }
  throw new Error('回复超时');
};

/** 注册人设策略（每次发送前刷新，环境行/记忆轮数变更即时生效） */
export const applyChatPolicy = async (
  memoryFetch: PetChatMemoryFetcher,
  params: {
    petId: string;
    threadId: string;
    persona: string;
    memoryRounds: number;
    envLine: string;
    actions?: readonly string[];
    animationEnabled: boolean;
  },
): Promise<void> => {
  /** 动作清单说明（chatAnimationEnabled 时才交给模型） */
  const actionLine =
    params.animationEnabled && params.actions && params.actions.length > 0
      ? `\n\n需要表演动作时，在回复末尾追加 [动作:名称]，可用名称：${params.actions.join('、')}。`
      : '';
  const systemPrompt = `${buildSystemPrompt(params.persona, params.memoryRounds, params.envLine)}${actionLine}`;
  await memoryFetch({
    data: {
      action: 'policy:set',
      petId: params.petId,
      threadId: params.threadId,
      systemPrompt,
    },
  });
};

/** 派发一轮对话（指定模型失败时回落当前对话模型重试一次） */
export const dispatchChatTurn = async (
  chatFetch: PetChatFetcher,
  params: {
    threadId: string;
    text: string;
    modelId?: string;
    parts?: unknown[];
  },
): Promise<void> => {
  /** 本轮载荷 */
  const payload: Record<string, unknown> = { threadId: params.threadId, text: params.text };
  if (params.parts && params.parts.length > 0) {
    payload.parts = params.parts;
  }
  if (params.modelId) {
    payload.modelId = params.modelId;
  }
  const first = await chatFetch({ data: { action: 'chat:send', args: [payload], yunaWinId: '' } });
  if (first?.data?.ok) {
    return;
  }
  // info 回落：去掉指定模型，跟随当前对话模型重试一次
  if (params.modelId) {
    const fallbackPayload = { ...payload };
    delete fallbackPayload.modelId;
    const retry = await chatFetch({
      data: { action: 'chat:send', args: [fallbackPayload], yunaWinId: '' },
    });
    if (!retry?.data?.ok) {
      throw new Error(String(retry?.data?.error ?? '对话发送失败'));
    }
    return;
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
