/**
 * usePetChatEntry — 桌宠对话入口接线（内核实例 + 一轮对话处理）。
 *
 * 从事件处理器中拆出以保持单文件职责单一：
 * 内核优先取宿主注入（`chat.send`），缺省用实例级 `usePetChat`；
 * 动作清单取 categories 语义池，表情包清单取 memes.json（目录空则无图）。
 */
import { useCallback, useMemo } from 'react';
import type { MutableRefObject } from 'react';
import type { PetSettings } from '../../../../../../../main/utils/petDesktop/petSettings';
import { DEFAULT_ANIMATIONS } from '../consts/animationConfig';
import { parseMemeManifest, resolvePetPersona, usePetChat, type PetMemeManifest } from './usePetChat';
import memeManifestRaw from '../../../assets/memes/memes.json';

/** 对话内核最小契约（宿主注入或内部实例同形） */
export interface PetChatEngine {
  /** 发送一条消息 */
  send: (
    text: string,
  ) => Promise<{ ok: boolean; text: string; action?: string; image?: string; error?: string }>;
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
  /** 宿主注入内核（缺省用内部实例级内核） */
  chat?: PetChatEngine;
  /** 对话归属实例 id（缺省 main） */
  petId?: string;
  /** 三层合并人设（空=内置默认） */
  persona?: string;
  /** 当下环境行（城市/天气；可空） */
  envLine?: string;
}

/** 对话入口接线（返回本轮处理入口） */
export const usePetChatEntry = (options: PetChatEntryOptions) => {
  const { animation, settingsRef, chat, petId = 'main', persona = '', envLine = '' } = options;

  /** 表情包清单（memes.json 名称→描述映射；目录空回落无图） */
  const memes = useMemo<PetMemeManifest>(() => parseMemeManifest(memeManifestRaw), []);

  /** 动作清单（categories 语义池去重；chatAnimationEnabled 时交给模型并解析回复标签） */
  const actions = useMemo<string[]>(() => {
    /** 动作名去重集合（保留声明顺序） */
    const merged = new Set<string>();
    for (const category of DEFAULT_ANIMATIONS.categories) {
      for (const item of category.items) {
        merged.add(item);
      }
    }
    return [...merged];
  }, []);

  /** 实例级人设（settings.pets[].whisperPrompt；缺省回落显式入参/内置默认） */
  const instancePersona = useMemo<string>(() => {
    /** 实例列表 */
    const pets = settingsRef.current?.pets ?? [];
    /** 目标实例配置 */
    const target = pets.find((item) => item.id === petId);
    // info 三层人设：实例级 whisperPrompt → 显式入参（pack 级由设置页合并后传入）→ 内置默认
    return resolvePetPersona({ instance: target?.whisperPrompt, pack: persona });
  }, [settingsRef, petId, persona]);

  /** 内置对话内核（宿主未注入时使用；回复/错误由本轮统一消费） */
  const innerChat = usePetChat({
    petId,
    persona: instancePersona,
    envLine,
    memoryRounds: settingsRef.current?.ai?.chatMemoryRounds ?? 10,
    actions,
    imageEnabled: settingsRef.current?.ai?.chatImageEnabled === true,
    imageLimit: settingsRef.current?.ai?.chatImageLimit ?? 20,
    memes,
  });
  /** 一轮对话框次：发送 → 回复进气泡 → 动作点播（失败给错误气泡，不静默） */
  const handleChatTurn = useCallback(
    async (text: string): Promise<void> => {
      /** 归一化正文 */
      const content = text.trim();
      if (!content) {
        return;
      }
      /** 本轮回复（宿主注入优先） */
      const reply = await (chat ?? innerChat).send(content);
      if (!reply.ok) {
        animation.showMessage(`对话出错了…${reply.error ? `\n${reply.error}` : ''}`);
        return;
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
    },
    [animation, chat, innerChat],
  );

  return { handleChatTurn };
};
