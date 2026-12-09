/**
 * usePetChat — 桌宠对话内核编排（专属线程 + 人设注入 + 记忆 + 双模型回落）。
 *
 * 通道复用 ide 对话 RPC；人设经主进程 `policy:set`（setHeadlessTurnPolicy.systemPromptOverride）
 * 注入专属线程，记忆落主进程 electron-store（轮次 user+assistant 同 ts 成对原子写入）。
 * 纯函数见 petChatModel.ts，单轮执行链路见 petChatSession.ts。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePetChatMemoryRpc, usePetChatRpc } from '../../../../../apis/ai/petDesktop';
import { usePetSettings } from './usePetSettings';
import {
  type PetChatAttachment,
  type PetChatMessage,
  type PetChatReply,
  type PetMemeManifest,
} from './petChatModel';
import { runPetChatTurn } from './petChatSession';

/** 本地记忆快照上限（与主进程单实例消息上限同值，防长期运行无界增长） */
export const PET_CHAT_LOCAL_HISTORY_MAX = 400;

/** 追加本轮消息并按上限裁剪（只保留最近 N 条） */
export const trimLocalHistory = (messages: PetChatMessage[]): PetChatMessage[] =>
  messages.length > PET_CHAT_LOCAL_HISTORY_MAX
    ? messages.slice(-PET_CHAT_LOCAL_HISTORY_MAX)
    : messages;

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
  /** 挂载标记（卸载后不再 setState / 触发回调，防 in-flight 轮次回写已卸载组件） */
  const mountedRef = useRef(true);
  /** 记忆轮数（显式入参优先） */
  const memoryRounds = options.memoryRounds ?? settingsRef.current?.ai?.chatMemoryRounds ?? 10;
  /** 是否允许配图 */
  const imageEnabled = options.imageEnabled ?? settingsRef.current?.ai?.chatImageEnabled !== false;
  /** 单轮配图上限 */
  const imageLimit = options.imageLimit ?? settingsRef.current?.ai?.chatImageLimit ?? 20;

  /** 挂载生命周期标记（严格模式下卸载后置 false，禁止异步分支回写状态） */
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  /** 挂载拉取记忆（切换实例重取） */
  useEffect(() => {
    /** 作废标记（卸载后不再 setState） */
    let active = true;
    void memoryFetch({ data: { action: 'memory:list', petId } })
      .then((response) => {
        const payload = response?.data;
        if (active && mountedRef.current && payload?.ok) {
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
      try {
        /** 发送前记忆快照（取主进程最新，避免本地状态滞后） */
        const memoryResponse = await memoryFetch({ data: { action: 'memory:list', petId } });
        if (!mountedRef.current) {
          return { ok: false, text: '', error: 'unmounted' };
        }
        const storedHistory = memoryResponse?.data?.ok
          ? (memoryResponse.data.messages ?? [])
          : historyRef.current;
        /** 本轮执行（线程解析/策略/派发/收敛/成对记忆写入） */
        const { reply, messages } = await runPetChatTurn({
          petId,
          text: content,
          attachment,
          persona,
          envLine,
          memoryRounds,
          actions,
          animationEnabled: settingsRef.current?.ai?.chatAnimationEnabled !== false,
          modelId,
          imageEnabled,
          imageLimit,
          memes,
          storedHistory,
          threadIdRef,
          memoryFetch,
          chatFetch,
        });
        if (!mountedRef.current) {
          return reply;
        }
        setHistory((prev) => trimLocalHistory([...prev, ...messages]));
        onReply?.(reply);
        return reply;
      } catch (err) {
        /** 失败文案 */
        const message = err instanceof Error ? err.message : String(err);
        if (!mountedRef.current) {
          return { ok: false, text: '', error: message };
        }
        setError(message);
        onError?.(message);
        return { ok: false, text: '', error: message };
      } finally {
        sendingRef.current = false;
        if (mountedRef.current) {
          setLoading(false);
        }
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
      settingsRef,
    ],
  );

  return useMemo(() => ({ send, history, loading, error }), [send, history, loading, error]);
};
