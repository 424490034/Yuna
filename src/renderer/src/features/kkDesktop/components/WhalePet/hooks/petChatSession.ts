/**
 * petChatSession — 桌宠单轮对话执行链路（线程解析 → 人设/续跑策略 → 派发 → 回复收敛 → 记忆写入）。
 *
 * 与 React 解耦：入参为 RPC 调用器与本轮快照，便于单测；hook 只负责状态与卸载防护。
 */
import type { PetChatMessage, PetChatReply } from './petChatModel';
import { buildHistoryDigest, parseActionTag, pickMeme, trimMemoryRounds } from './petChatModel';
import type { PetChatAttachment, PetMemeManifest } from './petChatModel';
import type { PetChatFetcher, PetChatMemoryFetcher } from './petChatRpc';
import {
  applyChatPolicy,
  applyContinuationSuppression,
  buildChatSendPayload,
  dispatchChatTurn,
  ensureChatThread,
} from './petChatTransport';
import { readAssistantCount, waitAssistantReply } from './petChatWait';

/** 单轮执行入参 */
export interface PetChatTurnParams {
  /** 实例 id（记忆与专属线程归属） */
  petId: string;
  /** 本轮正文（已归一化） */
  text: string;
  /** 本轮附件（可选） */
  attachment?: PetChatAttachment;
  /** 人设（三层合并结果；空=内置默认） */
  persona: string;
  /** 当下环境行（可空） */
  envLine: string;
  /** 记忆轮数 */
  memoryRounds: number;
  /** 允许的动作清单 */
  actions?: readonly string[];
  /** 是否把动作清单说明交给模型（chatAnimationEnabled） */
  animationEnabled: boolean;
  /** 指定的闲聊模型条目 id（空=跟随当前对话模型） */
  modelId?: string;
  /** 是否允许配表情包 */
  imageEnabled: boolean;
  /** 单轮配图上限（0=不限） */
  imageLimit: number;
  /** 表情包清单 */
  memes?: PetMemeManifest;
  /** 发送前记忆快照（主进程最新） */
  storedHistory: readonly PetChatMessage[];
  /** 专属线程 id 缓存读写（首轮解析后回填） */
  threadIdRef: { current: string };
  /** 记忆 RPC 调用器 */
  memoryFetch: PetChatMemoryFetcher;
  /** 对话 RPC 调用器 */
  chatFetch: PetChatFetcher;
}

/** 单轮执行结果 */
export interface PetChatTurnResult {
  /** 本轮结果（气泡/语音消费） */
  reply: PetChatReply;
  /** 本轮成对记忆（供 hook 追加本地快照） */
  messages: PetChatMessage[];
}

/** 执行一轮对话并返回本轮结果（失败抛错由调用方收敛） */
export const runPetChatTurn = async (
  params: PetChatTurnParams,
): Promise<PetChatTurnResult> => {
  const { petId, memoryFetch, chatFetch } = params;
  /** 本轮时间戳（user+assistant 共享，成对删除依据） */
  const ts = Date.now();
  if (!params.threadIdRef.current) {
    params.threadIdRef.current = await ensureChatThread(memoryFetch, petId);
  }
  const threadId = params.threadIdRef.current;
  /** 按 chatMemoryRounds 裁剪后的历史（0=不带历史） */
  const trimmedHistory = trimMemoryRounds(params.storedHistory, params.memoryRounds);
  // info 裁剪结果进入 systemPrompt 历史摘要，模型实际只看到 N 轮上下文
  const systemPrompt = await applyChatPolicy(memoryFetch, {
    petId,
    threadId,
    persona: params.persona,
    memoryRounds: params.memoryRounds,
    envLine: params.envLine,
    historyDigest: buildHistoryDigest(trimmedHistory),
    actions: params.actions,
    animationEnabled: params.animationEnabled,
  });
  // info 续跑抑制独立下发：桌宠专属线程不接收 goal/通用续跑插入消息
  await applyContinuationSuppression(memoryFetch, {
    petId,
    threadId,
    systemPrompt,
    historyRounds: params.memoryRounds,
  });
  /** 派发前助手消息基线（续跑插入消息不计入） */
  const baseline = await readAssistantCount(chatFetch, threadId);
  /** 附件引用 parts（随本轮派发） */
  const parts = params.attachment
    ? [
        {
          kind: params.attachment.kind,
          relPath: params.attachment.relPath,
          attachmentId: params.attachment.attachmentId,
        },
      ]
    : undefined;
  /** 本轮派发参数 */
  const sendParams: { threadId: string; text: string; modelId?: string; parts?: unknown[] } = {
    threadId,
    text: params.text,
  };
  if (params.modelId) {
    sendParams.modelId = params.modelId;
  }
  if (parts) {
    sendParams.parts = parts;
  }
  await dispatchChatTurn(chatFetch, sendParams);
  /** 助手回复正文（指定模型异步失败时回落一次并重新等待） */
  const rawReply = await waitAssistantReply(chatFetch, threadId, baseline, {
    modelId: params.modelId,
    redispatch: async () => {
      // info 回落重发：去掉指定模型，重新取基线后等待本轮真实回复
      await chatFetch({
        data: {
          action: 'chat:send',
          args: [buildChatSendPayload({ ...sendParams, modelId: undefined })],
          yunaWinId: '',
        },
      });
      return readAssistantCount(chatFetch, threadId);
    },
  });
  /** 动作解析（未给动作清单时标签原样保留） */
  const parsed = parseActionTag(rawReply, params.actions ?? []);
  /** 表情包配图 */
  const image =
    params.imageEnabled && params.memes
      ? pickMeme(params.memes, parsed.text, params.imageLimit)
      : null;
  /** 本轮两条记忆（同 ts 成对原子写入） */
  const userMessage: PetChatMessage = {
    ts,
    role: 'user',
    text: params.text,
    ...(params.attachment ? { attachmentId: params.attachment.attachmentId } : {}),
  };
  const assistantMessage: PetChatMessage = { ts, role: 'assistant', text: rawReply };
  await memoryFetch({
    data: { action: 'memory:appendTurn', petId, messages: [userMessage, assistantMessage] },
  });
  return {
    reply: {
      ok: true,
      text: parsed.text,
      ...(parsed.action ? { action: parsed.action } : {}),
      ...(image ? { image } : {}),
    },
    messages: [userMessage, assistantMessage],
  };
};
