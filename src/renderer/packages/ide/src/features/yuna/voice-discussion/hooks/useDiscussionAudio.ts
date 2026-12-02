/**
 * 语音讨论 TTS 播放器 hook：薄壳封装播放核心（帧重组 + Web Audio 链式调度 + 降级），
 * 播放核心首次 pushFrame 时惰性创建，卸载时 dispose（stop + close）清理。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { DiscussionAudioPlayer } from '../utils/discussionAudioPlayer';
import type { DiscussionEvent } from '../../../../../../../../shared/ide/discussionSettings';

/** tts-frame 事件形状 */
type TtsFrameEvent = Extract<DiscussionEvent, { type: 'tts-frame' }>;

/** 播放器返回 */
export interface DiscussionAudioState {
  /** 是否播放中（含排队） */
  speaking: boolean;
  /** 当前播放/已播到的句子 id（字幕进度跟随；-1 表示未播） */
  progressSentenceId: number;
  /** 推入一帧（SSE tts-frame 事件） */
  pushFrame: (evt: TtsFrameEvent) => void;
  /** 立即停止并清空（interrupted / 会话结束） */
  stopAll: () => void;
  /** 更新世代（SSE interrupted 事件时由客户端调用；低于 currentEpoch 的帧丢弃） */
  setEpoch: (epoch: number) => void;
  /** 取指定延迟的扬声器参考帧（NLMS 回声消除用；无播放回 null） */
  getRefFrame: (delayMs?: number) => Float32Array | null;
  /** 当前是否处于播放链路（含解码/排队/降级） */
  getPlaybackActive: () => boolean;
  /** 当前是否真的在出声（Web Audio 播放窗口/降级播放） */
  getPlaybackAudible: () => boolean;
}

/** 语音讨论 TTS 播放器 hook */
export function useDiscussionAudio(): DiscussionAudioState {
  /** 是否播放中 */
  const [speaking, setSpeaking] = useState(false);
  /** 已播到的句子 id */
  const [progressSentenceId, setProgressSentenceId] = useState(-1);
  /** 播放核心实例（首次 pushFrame 惰性创建） */
  const playerRef = useRef<DiscussionAudioPlayer | null>(null);

  /** 取播放核心（不存在则创建） */
  const ensurePlayer = useCallback((): DiscussionAudioPlayer => {
    if (!playerRef.current) {
      playerRef.current = new DiscussionAudioPlayer({
        onSpeakingChange: setSpeaking,
        onProgressSentence: setProgressSentenceId,
      });
    }
    return playerRef.current;
  }, []);

  /** 推入一帧（SSE tts-frame 事件） */
  const pushFrame = useCallback(
    (evt: TtsFrameEvent): void => {
      ensurePlayer().pushFrame(evt);
    },
    [ensurePlayer],
  );

  /** 立即停止并清空（interrupted / 会话结束） */
  const stopAll = useCallback((): void => {
    ensurePlayer().stopAll();
  }, [ensurePlayer]);

  /** 更新世代（低于 currentEpoch 的帧丢弃） */
  const setEpoch = useCallback(
    (epoch: number): void => {
      ensurePlayer().setEpoch(epoch);
    },
    [ensurePlayer],
  );

  /** 取指定延迟的扬声器参考帧（未创建播放器回 null，不触发惰性创建） */
  const getRefFrame = useCallback((delayMs?: number): Float32Array | null => {
    return playerRef.current?.getRefFrame(delayMs) ?? null;
  }, []);

  /** 当前是否处于播放链路（未创建播放器回 false） */
  const getPlaybackActive = useCallback((): boolean => {
    return playerRef.current?.isActive() ?? false;
  }, []);

  /** 当前是否真的在出声（未创建播放器回 false） */
  const getPlaybackAudible = useCallback((): boolean => {
    return playerRef.current?.isAudible() ?? false;
  }, []);

  /** 卸载清理：dispose（stopAll + close AudioContext） */
  useEffect(() => {
    return () => {
      playerRef.current?.dispose();
      playerRef.current = null;
    };
  }, []);

  return {
    speaking,
    progressSentenceId,
    pushFrame,
    stopAll,
    setEpoch,
    getRefFrame,
    getPlaybackActive,
    getPlaybackAudible,
  };
}
