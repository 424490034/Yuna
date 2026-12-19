/**
 * bubbleVoiceHold — 气泡等待语音的状态机（合成中挂起、播完再收、失败留静音角标）。
 *
 * 以「气泡正文（剥离配图标记后的文本）」为键：聊天/碎碎念的念出文本与气泡正文同口径，
 * 因此气泡能判断当前这句是否正在合成/播放，从而推迟自动收起。
 */
import { useSyncExternalStore } from 'react';
import { splitMemeMarker } from './memeMarker';

/** 气泡语音阶段 */
export type BubbleVoicePhase = 'loading' | 'failed';

/** 当前挂起的语音（null=没有挂起） */
let current: { text: string; phase: BubbleVoicePhase } | null = null;

/** 订阅者集合 */
const listeners = new Set<() => void>();

/** 通知订阅者 */
const emit = (): void => {
  for (const listener of listeners) {
    listener();
  }
};

/** 归一化气泡正文（剥离「（配图：…）」标记并去空白） */
const normalize = (text: string): string => splitMemeMarker(text).text.trim();

/** 开始挂起（合成开始；气泡不自动收起） */
export const beginBubbleVoiceHold = (text: string): void => {
  const key = normalize(text);
  if (!key) {
    return;
  }
  current = { text: key, phase: 'loading' };
  emit();
};

/** 结束挂起（合成/播放完成；气泡恢复自动收起计时） */
export const endBubbleVoiceHold = (text: string): void => {
  const key = normalize(text);
  if (current && current.text === key) {
    current = null;
    emit();
  }
};

/** 失败挂起（留静音角标一小段时间后恢复收起） */
export const failBubbleVoiceHold = (text: string): void => {
  const key = normalize(text);
  if (!current || current.text !== key) {
    return;
  }
  current = { text: key, phase: 'failed' };
  emit();
  const timer = setTimeout(() => {
    if (current && current.text === key && current.phase === 'failed') {
      current = null;
      emit();
    }
  }, 1800);
  // info Node 测试环境下解除定时器对事件循环的保活（浏览器返回 number，无 unref）
  (timer as unknown as { unref?: () => void }).unref?.();
};

/** 订阅变化 */
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** 当前文本的语音阶段（无挂起返回 null） */
const readPhase = (key: string): BubbleVoicePhase | null =>
  current && current.text === key ? current.phase : null;

/** 气泡语音阶段 hook（按正文匹配当前挂起项） */
export const useBubbleVoicePhase = (text: string): BubbleVoicePhase | null => {
  const key = normalize(text);
  return useSyncExternalStore(
    subscribe,
    () => readPhase(key),
    () => null,
  );
};
