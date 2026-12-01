/**
 * usePetChatEntry — 桌宠对话入口接线（按实例分派的内核 + 一轮对话处理）。
 *
 * 从事件处理器中拆出以保持单文件职责单一：
 * 宿主可注入 `chat.send`（单实例）或按实例分派的 `chat.sendTurn`，缺省用内部按 petId 惰性创建的执行链；
 * 动作清单取 categories 语义池，表情包清单取 memes.json（目录空则无图）。
 */
import { useCallback, useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';
import type { PetSettings } from '../../../../../../../main/utils/petDesktop/petSettings';
import { usePetChatMemoryRpc, usePetChatRpc } from '../../../../../apis/ai/petDesktop';
import { DEFAULT_ANIMATIONS, type PetAnimations } from '../consts/animationConfig';
import {
  parseMemeManifest,
  resolvePetPersona,
  type PetChatAttachment,
  type PetChatReply,
  type PetMemeManifest,
} from './petChatModel';
import { usePetChat } from './usePetChat';
import { runPetChatTurn } from './petChatSession';
import memeManifestRaw from '../../../assets/memes/memes.json';
import { PET_CHAT_REPLY_EVENT, type PetChatReplyDetail } from '../petMenuModel';

/** 忙态轻提示（上一句还没说完时再次触发，不渲染成错误气泡） */
export const PET_CHAT_BUSY_HINT = '还在说上一句呢～';

/** 对话内核最小契约（宿主注入或内部执行链同形） */
export interface PetChatEngine {
  /** 发送一条消息（单实例；可带附件） */
  send: (text: string, attachment?: PetChatAttachment) => Promise<PetChatReply>;
  /** 按实例分派发送（多实例注入优先消费；可带附件） */
  sendTurn?: (
    text: string,
    petId: string,
    attachment?: PetChatAttachment,
  ) => Promise<PetChatReply>;
}

/** 实例执行态（按 petId 惰性创建；互斥与专属线程缓存互不干扰） */
interface PetChatRuntime {
  /** 专属线程 id 缓存 */
  threadIdRef: { current: string };
  /** 发送互斥标记 */
  sending: boolean;
}

/** 入口接线入参 */
export interface PetChatEntryOptions {
  /** 气泡/动作出口（动画控制器切片） */
  animation: {
    /** 显示气泡文案 */
    showMessage: (text: string, threadId?: string) => void;
    /** 播放一段单次动画 */
    playSpecial: (name: string, bubble?: string) => void;
  };
  /** 设置引用（记忆轮数/配图开关兜底） */
  settingsRef: MutableRefObject<PetSettings>;
  /** 宿主注入内核（缺省用内部执行链） */
  chat?: PetChatEngine;
  /** 对话归属实例 id（缺省 main） */
  petId?: string;
  /** 显式传入的人设（pack 级来源由调用方提供时使用） */
  persona?: string;
  /** 主进程已扫出的包内贴纸索引（名称 → 描述；非空优先于静态表） */
  packMemes?: Record<string, string>;
  /** 包内动画清单（随皮肤接管动作池；缺省用内置动作清单） */
  packAnimations?: PetAnimations;
  /**
   * pack 条目级人设（三层人设第二层）。
   *
   * 来源：宿主传入设置页的 pack 级默认提示词 `ai.whisperPromptDefault`；
   * 实例级 `pets[].whisperPrompt` 在 activePersona 内优先取用。
   */
  packPersona?: string;
  /** 当下环境行（城市/天气；可空） */
  envLine?: string;
  /** 回复念出（缺省不念；由宿主按语音门禁注入） */
  onSpeak?: (text: string) => void;
}

/** 对话入口接线（返回本轮处理入口） */
export const usePetChatEntry = (options: PetChatEntryOptions) => {
  const {
    animation,
    settingsRef,
    chat,
    petId = 'main',
    persona = '',
    packMemes,
    packAnimations,
    packPersona,
    envLine = '',
    onSpeak,
  } = options;
  /** 记忆 RPC（记忆读写 + 专属线程 + 人设策略同路由） */
  const [, memoryFetch] = usePetChatMemoryRpc();
  /** 对话 RPC（线程派发/历史读取复用 ide 对话路由） */
  const [, chatFetch] = usePetChatRpc();
  /** 表情包清单（包内有 memes 索引时优先按包取；否则回落静态 memes.json） */
  const memes = useMemo<PetMemeManifest>(() => {
    /** 包内贴纸索引（名称 → 描述） */
    const packIndex = packMemes ?? {};
    return Object.keys(packIndex).length > 0
      ? parseMemeManifest(packIndex)
      : parseMemeManifest(memeManifestRaw);
  }, [packMemes]);
  /** 动作清单（categories 语义池去重；chatAnimationEnabled 时交给模型并解析回复标签） */
  const actions = useMemo<string[]>(() => {
    /** 动作名去重集合（保留声明顺序） */
    const merged = new Set<string>();
    // info 动作池随皮肤包接管：包内 categories 优先，缺省用内置清单
    for (const category of (packAnimations ?? DEFAULT_ANIMATIONS).categories) {
      for (const item of category.items) {
        merged.add(item);
      }
    }
    return [...merged];
  }, [packAnimations]);
  /** 实例运行态映射（petId → 互斥标记与专属线程缓存） */
  const runtimesRef = useRef<Map<string, PetChatRuntime>>(new Map());

  /** 当前活动实例人设（实例级 whisperPrompt → pack 条目级 → 显式入参 → 内置默认） */
  const activePersona = useMemo<string>(() => {
    /** 实例列表 */
    const pets = settingsRef.current?.pets ?? [];
    /** 目标实例配置 */
    const target = pets.find((item) => item.id === petId);
    return resolvePetPersona({
      instance: target?.whisperPrompt,
      pack: packPersona ?? persona,
    });
  }, [settingsRef, petId, packPersona, persona]);

  // info 受控实例：宿主未注入内核时，当前活动实例走顶层内核（其余实例由内部执行链按 petId 惰性创建）
  const activeChat = usePetChat({
    petId,
    persona: activePersona,
    envLine,
    memoryRounds: settingsRef.current?.ai?.chatMemoryRounds ?? 10,
    actions,
    imageEnabled: settingsRef.current?.ai?.chatImageEnabled === true,
    imageLimit: settingsRef.current?.ai?.chatImageLimit ?? 20,
    memes,
  });

  /** 取实例运行态（不存在时惰性创建） */
  const resolveRuntime = useCallback(
    (targetPetId: string): PetChatRuntime => {
      /** 已登记运行态 */
      const existing = runtimesRef.current.get(targetPetId);
      if (existing) {
        return existing;
      }
      /** 新建运行态 */
      const created: PetChatRuntime = { threadIdRef: { current: '' }, sending: false };
      runtimesRef.current.set(targetPetId, created);
      return created;
    },
    [],
  );

  /** 解析实例人设（实例级 whisperPrompt → pack 条目级 → 显式入参 → 内置默认） */
  const resolveInstancePersona = useCallback(
    (targetPetId: string): string => {
      /** 实例列表 */
      const pets = settingsRef.current?.pets ?? [];
      /** 目标实例配置 */
      const target = pets.find((item) => item.id === targetPetId);
      return resolvePetPersona({
        instance: target?.whisperPrompt,
        pack: packPersona ?? persona,
      });
    },
    [settingsRef, packPersona, persona],
  );

  /** 内部执行一轮（按 petId 使用各自实例/人设/专属线程） */
  const runInnerTurn = useCallback(
    async (
      content: string,
      targetPetId: string,
      attachment?: PetChatAttachment,
    ): Promise<PetChatReply> => {
      /** 实例运行态 */
      const runtime = resolveRuntime(targetPetId);
      if (runtime.sending) {
        return { ok: false, text: '', error: 'busy-or-empty' };
      }
      runtime.sending = true;
      try {
        /** 发送前记忆快照（取主进程最新） */
        const memoryResponse = await memoryFetch({
          data: { action: 'memory:list', petId: targetPetId },
        });
        const storedHistory = memoryResponse?.data?.ok
          ? (memoryResponse.data.messages ?? [])
          : [];
        const { reply } = await runPetChatTurn({
          petId: targetPetId,
          text: content,
          attachment,
          persona: resolveInstancePersona(targetPetId),
          envLine,
          memoryRounds: settingsRef.current?.ai?.chatMemoryRounds ?? 10,
          actions,
          animationEnabled: settingsRef.current?.ai?.chatAnimationEnabled !== false,
          imageEnabled: settingsRef.current?.ai?.chatImageEnabled === true,
          imageLimit: settingsRef.current?.ai?.chatImageLimit ?? 20,
          memes,
          storedHistory,
          threadIdRef: runtime.threadIdRef,
          memoryFetch,
          chatFetch,
        });
        return reply;
      } catch (err) {
        return { ok: false, text: '', error: err instanceof Error ? err.message : String(err) };
      } finally {
        runtime.sending = false;
      }
    },
    [
      resolveRuntime,
      resolveInstancePersona,
      memoryFetch,
      chatFetch,
      envLine,
      actions,
      memes,
      settingsRef,
    ],
  );

  /** 执行一轮：发送 → 回复进气泡 → 动作点播 → 念出（返回本轮结果，供调用方取正文） */
  const executeTurn = useCallback(
    async (
      text: string,
      targetPetId: string = petId,
      attachment?: PetChatAttachment,
    ): Promise<PetChatReply> => {
      /** 归一化正文 */
      const content = text.trim();
      if (!content) {
        return { ok: false, text: '', error: 'busy-or-empty' };
      }
      /** 本轮回复（宿主按实例分派优先，其次单实例注入，最后当前实例顶层内核 / 其余实例执行链） */
      let reply: PetChatReply;
      if (attachment) {
        reply = chat?.sendTurn
          ? await chat.sendTurn(content, targetPetId, attachment)
          : chat
            ? await chat.send(content, attachment)
            : targetPetId === petId
              ? await activeChat.send(content, attachment)
              : await runInnerTurn(content, targetPetId, attachment);
      } else {
        reply = chat?.sendTurn
          ? await chat.sendTurn(content, targetPetId)
          : chat
            ? await chat.send(content)
            : targetPetId === petId
              ? await activeChat.send(content)
              : await runInnerTurn(content, targetPetId);
      }
      if (!reply.ok) {
        // info 忙态不渲染成错误气泡：上一句仍在执行，轻微提示即可
        if (reply.error === 'busy-or-empty') {
          animation.showMessage(PET_CHAT_BUSY_HINT);
          return reply;
        }
        animation.showMessage(`对话出错了…${reply.error ? `\n${reply.error}` : ''}`);
        return reply;
      }
      /** 气泡文案（配表情包时带图名） */
      const bubbleText = reply.image ? `${reply.text}\n（配图：${reply.image}）` : reply.text;
      if (bubbleText.trim()) {
        animation.showMessage(bubbleText);
      }
      // info 动作联动：回复解析出的动作与 anim 同链路当场表演
      if (reply.action) {
        animation.playSpecial(reply.action);
      }
      // info 对话回复念出（门禁与音量由宿主注入的 announce 判定）
      if (reply.text.trim()) {
        onSpeak?.(reply.text);
      }
      return reply;
    },
    [animation, chat, petId, activeChat, runInnerTurn, onSpeak],
  );

  /** 一轮对话框次：执行一轮并按成功/失败派发收尾事件（对话窗刷新列表与忙态） */
  const handleChatTurn = useCallback(
    async (
      text: string,
      targetPetId: string = petId,
      attachment?: PetChatAttachment,
    ): Promise<void> => {
      /** 本轮结果标记（收尾事件负载；未执行到派发时按失败） */
      let ok = false;
      let error: string | undefined;
      try {
        const reply = await executeTurn(text, targetPetId, attachment);
        ok = reply.ok;
        if (!reply.ok && reply.error !== 'busy-or-empty') {
          error = reply.error;
        }
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
      } finally {
        // info 一轮收尾（成功/失败/忙态）：通知对话窗刷新列表并解除发送中态
        window.dispatchEvent(
          new CustomEvent<PetChatReplyDetail>(PET_CHAT_REPLY_EVENT, {
            detail: { petId: targetPetId, ok, ...(error ? { error } : {}) },
          }),
        );
      }
    },
    [executeTurn, petId],
  );

  return { handleChatTurn, executeTurn };
};
