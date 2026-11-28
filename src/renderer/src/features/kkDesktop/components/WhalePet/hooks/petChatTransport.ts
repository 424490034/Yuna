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
import {
  isStructuredAssistantMessage,
  parseAgentAssistantPayload,
  parseAgentAssistantPayloadRepaired,
} from '../../../../../../packages/ide/src/features/yuna/utils/agentStructuredMessage';
import { buildSystemPrompt } from './petChatModel';

/** 记忆 RPC 调用器（与 useRequest 返回的 fetcher 同签名，仅消费 data） */
export type PetChatMemoryFetcher = (
  config?: AxiosRequestConfig<PetChatMemoryBody>,
) => Promise<{ data?: PetChatMemoryResponse } | undefined>;

/** 对话 RPC 调用器（与 useRequest 返回的 fetcher 同签名） */
export type PetChatFetcher = (
  config?: AxiosRequestConfig<IdeChatRpcBody>,
) => Promise<{ data?: PetChatRpcResponse } | undefined>;

/** 轮询会话历史的间隔与上限（等待流式轮次落库；上限≈16s，失败轮由会话终态提前收口） */
export const PET_CHAT_POLL_MS = 400;
export const PET_CHAT_POLL_ATTEMPTS = 40;

/** 延时工具 */
const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** 折叠多余空行（段内换行保留，首尾空白裁掉） */
const normalizeFlattenedText = (text: string): string => text.replace(/\n[ \t]+\n/g, '\n\n').trim();

/** 递归展平任意内容节点（string / 文本块 / content 包裹 / 数组 / 结构化包络） */
const flattenContentNode = (value: unknown, depth: number): string => {
  if (depth > 8 || value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'string') {
    /** 文本原文 */
    const content = value.trim();
    if (!content) {
      return '';
    }
    // info 结构化包络（_asyncAssistant）逐块展平，工具块不产出正文
    if (isStructuredAssistantMessage(content)) {
      const payload =
        parseAgentAssistantPayload(content) ?? parseAgentAssistantPayloadRepaired(content);
      return payload ? flattenContentNode(payload.parts, depth + 1) : '';
    }
    return content;
  }
  if (Array.isArray(value)) {
    return value.map((item) => flattenContentNode(item, depth + 1)).join('');
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    // info 文本块 {type:'text', text}
    if (typeof record.text === 'string') {
      return record.text;
    }
    // info 结构化包络或 {content} 包裹形态
    if (record.parts !== undefined) {
      return flattenContentNode(record.parts, depth + 1);
    }
    if (record.content !== undefined) {
      return flattenContentNode(record.content, depth + 1);
    }
  }
  return '';
};

/** 助手内容扁平化为可读纯文本（结构化 JSON 包络不外泄，纯文本原样返回） */
export const flattenAssistantContent = (raw: unknown): string =>
  normalizeFlattenedText(flattenContentNode(raw, 0));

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

/** 读取本轮会话失败原因（running/waiting_input 返回 null；终态失败返回错误文案） */
const readSessionFailure = (response: { data?: PetChatRpcResponse } | undefined): string | null => {
  /** 会话快照代理表 */
  const agents = response?.data?.agentSession?.agents;
  if (!agents || typeof agents !== 'object') {
    return null;
  }
  for (const entry of Object.values(agents)) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }
    if (entry.status === 'failed' || entry.status === 'stopped') {
      return entry.lastError?.trim() || (entry.status === 'failed' ? '对话失败' : '对话已中止');
    }
  }
  return null;
};

/** 等待助手回复落库（轮询会话历史直至新增助手消息；失败终态立即返回真实原因） */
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
      /** 落库原文（结构化 JSON 包络或纯文本） */
      const raw = assistants[assistants.length - 1]?.content ?? '';
      // info 结构化载荷扁平化为可读正文（工具轨迹不进气泡），纯文本原样返回
      return flattenAssistantContent(raw);
    }
    /** 终态失败原因（失败/中止轮不会产出助手消息，立即上报不空等） */
    const failure = readSessionFailure(response);
    if (failure) {
      throw new Error(failure);
    }
  }
  throw new Error('回复超时');
};

/** 注册人设策略（每次发送前刷新，环境行/记忆轮数/历史摘要变更即时生效） */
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
): Promise<void> => {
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
