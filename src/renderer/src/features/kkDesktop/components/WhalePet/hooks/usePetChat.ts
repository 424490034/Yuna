/**
 * usePetChat — 桌宠对话内核编排（专属线程 + 人设注入 + 记忆 + 双模型回落）。
 *
 * 通道复用 ide 对话 RPC；人设经主进程 `policy:set`（setHeadlessTurnPolicy.systemPromptOverride）
 * 注入专属线程，记忆落主进程 electron-store（轮次 user+assistant 共享 ts 成对）。
 * 纯函数见 petChatModel.ts，传输编排见 petChatTransport.ts。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePetChatMemoryRpc, usePetChatRpc } from '../../../../../apis/ai/petDesktop';
import { usePetSettings } from './usePetSettings';
import {
  buildHistoryDigest,
  trimMemoryRounds,
  parseActionTag,
  pickMeme,
  type PetChatAttachment,
  type PetChatMessage,
  type PetChatReply,
  type PetMemeManifest,
} from './petChatModel';
import {
  applyChatPolicy,
  dispatchChatTurn,
  ensureChatThread,
  readAssistantCount,
  waitAssistantReply,
} from './petChatTransport';

export {
  buildHistoryDigest,
  buildSystemPrompt,
  parseActionTag,
  parseMemeManifest,
  pickMeme,
  resolvePetPersona,
  trimMemoryRounds,
  PET_DEFAULT_PERSONA,
  type PetChatAttachment,
  type PetChatMessage,
  type PetChatReply,
  type PetMemeManifest,
  type PetPersonaLayers,
} from './petChatModel';

/** hook 入参 */
export interface UsePetChatOptions {
  /** 实例 id（记忆与专属线程归属） */
  petId: string;
  /** 人设（三层合并结果；空=内置默认） */
  persona?: string;
  /** 当下环境行（城市/天气；可空） */
  envLine?: string;
  /** 指定的闲聊模型条目 id（空=跟随当前对话模型） */
  modelId?: string;
  /** 记忆轮数（缺省取设置 chatMemoryRounds） */
  memoryRounds?: number;
  /** 允许的动作清单（chatAnimationEnabled 时随提示词交给模型） */
  actions?: readonly string[];
  /** 是否允许配表情包 */
  imageEnabled?: boolean;
  /** 单轮配图上限（0=不限） */
  imageLimit?: number;
  /** 表情包清单 */
  memes?: PetMemeManifest;
  /** 回复回调（气泡/语音消费） */
  onReply?: (reply: PetChatReply) => void;
  /** 错误回调（失败气泡消费；不静默） */
  onError?: (text: string) => void;
}

/** hook 返回值 */
export interface PetChatController {
  /** 发送一条消息（可带附件） */
  send: (text: string, attachment?: PetChatAttachment) => Promise<PetChatReply>;
  /** 当前记忆（按追加顺序） */
  history: PetChatMessage[];
  /** 发送中 */
  loading: boolean;
  /** 最近一次错误 */
  error: string | null;
}

/** 桌宠对话内核（专属线程 + 人设注入 + 记忆 + 双模型回落） */
export const usePetChat = (options: UsePetChatOptions): PetChatController => {
  const { petId, persona = '', envLine = '', modelId, actions, memes, onReply, onError } = options;
  /** 会话设置（记忆轮数/配图开关由全局设置兜底） */
  const { settingsRef } = usePetSettings();
  /** 记忆 RPC（记忆读写删 + 专属线程 + 人设策略同路由） */
  const [, memoryFetch] = usePetChatMemoryRpc();
  /** 对话 RPC（线程派发/历史读取复用 ide 对话路由） */
  const [, chatFetch] = usePetChatRpc();
  /** 记忆快照 */
  const [history, setHistory] = useState<PetChatMessage[]>([]);
  /** 记忆引用（发送时按最新快照裁剪，避免闭包过期） */
  const historyRef = useRef<PetChatMessage[]>([]);
  historyRef.current = history;
  /** 发送中标记 */
  const [loading, setLoading] = useState(false);
  /** 最近错误 */
  const [error, setError] = useState<string | null>(null);
  /** 专属线程 id（进程内缓存；首次发送前解析） */
  const threadIdRef = useRef('');
  /** 发送互斥（防重复提交） */
  const sendingRef = useRef(false);
  /** 记忆轮数（显式入参优先） */
  const memoryRounds = options.memoryRounds ?? settingsRef.current?.ai?.chatMemoryRounds ?? 10;
  /** 是否允许配图 */
  const imageEnabled = options.imageEnabled ?? settingsRef.current?.ai?.chatImageEnabled === true;
  /** 单轮配图上限 */
  const imageLimit = options.imageLimit ?? settingsRef.current?.ai?.chatImageLimit ?? 20;

  /** 挂载拉取记忆（切换实例重取） */
  useEffect(() => {
    /** 作废标记（卸载后不再 setState） */
    let active = true;
    void memoryFetch({ data: { action: 'memory:list', petId } })
      .then((response) => {
        const payload = response?.data;
        if (active && payload?.ok) {
          setHistory(payload.messages ?? []);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [memoryFetch, petId]);

  /** 发送一条消息 */
  const send = useCallback(
    async (text: string, attachment?: PetChatAttachment): Promise<PetChatReply> => {
      /** 归一化正文 */
      const content = text.trim();
      if (sendingRef.current || !content) {
        return { ok: false, text: '', error: 'busy-or-empty' };
      }
      sendingRef.current = true;
      setLoading(true);
      setError(null);
      /** 本轮时间戳（user+assistant 共享，成对删除依据） */
      const ts = Date.now();
      try {
        if (!threadIdRef.current) {
          threadIdRef.current = await ensureChatThread(memoryFetch, petId);
        }
        const threadId = threadIdRef.current;
        /** 发送前记忆快照（取主进程最新，避免本地状态滞后） */
        const memoryResponse = await memoryFetch({ data: { action: 'memory:list', petId } });
        const storedHistory = memoryResponse?.data?.ok
          ? (memoryResponse.data.messages ?? [])
          : historyRef.current;
        /** 按 chatMemoryRounds 裁剪后的历史（0=不带历史） */
        const trimmedHistory = trimMemoryRounds(storedHistory, memoryRounds);
        // info 裁剪结果进入 systemPrompt 历史摘要，模型实际只看到 N 轮上下文
        await applyChatPolicy(memoryFetch, {
          petId,
          threadId,
          persona,
          memoryRounds,
          envLine,
          historyDigest: buildHistoryDigest(trimmedHistory),
          actions,
          animationEnabled: settingsRef.current?.ai?.chatAnimationEnabled !== false,
        });
        /** 派发前助手消息基线 */
        const baseline = await readAssistantCount(chatFetch, threadId);
        await dispatchChatTurn(chatFetch, {
          threadId,
          text: content,
          modelId,
          ...(attachment
            ? {
                parts: [
                  {
                    kind: attachment.kind,
                    relPath: attachment.relPath,
                    attachmentId: attachment.attachmentId,
                  },
                ],
              }
            : {}),
        });
        /** 助手回复正文 */
        const rawReply = await waitAssistantReply(chatFetch, threadId, baseline);
        /** 动作解析（未给动作清单时标签原样保留） */
        const parsed = parseActionTag(rawReply, actions ?? []);
        /** 表情包配图 */
        const image = imageEnabled && memes ? pickMeme(memes, parsed.text, imageLimit) : null;
        /** 本轮两条记忆 */
        const userMessage: PetChatMessage = {
          ts,
          role: 'user',
          text: content,
          ...(attachment ? { attachmentId: attachment.attachmentId } : {}),
        };
        const assistantMessage: PetChatMessage = { ts, role: 'assistant', text: rawReply };
        await memoryFetch({ data: { action: 'memory:append', petId, message: userMessage } });
        await memoryFetch({ data: { action: 'memory:append', petId, message: assistantMessage } });
        setHistory((prev) => [...prev, userMessage, assistantMessage]);
        /** 本轮结果 */
        const reply: PetChatReply = {
          ok: true,
          text: parsed.text,
          ...(parsed.action ? { action: parsed.action } : {}),
          ...(image ? { image } : {}),
        };
        onReply?.(reply);
        return reply;
      } catch (err) {
        /** 失败文案 */
        const message = err instanceof Error ? err.message : String(err);
        setError(message);
        onError?.(message);
        return { ok: false, text: '', error: message };
      } finally {
        sendingRef.current = false;
        setLoading(false);
      }
    },
    [
      memoryFetch,
      chatFetch,
      petId,
      persona,
      memoryRounds,
      envLine,
      actions,
      modelId,
      imageEnabled,
      memes,
      imageLimit,
      onReply,
      onError,
    ],
  );

  return useMemo(() => ({ send, history, loading, error }), [send, history, loading, error]);
};
