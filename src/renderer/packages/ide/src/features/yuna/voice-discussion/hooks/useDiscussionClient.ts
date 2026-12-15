/**
 * 语音讨论会话客户端 hook：SSE 订阅 + 会话指令 + 事件分发编排。
 * 整合采音（useDiscussionRecorder）与 TTS 播放（useDiscussionAudio），
 * 事件归约与订阅通道见 useDiscussionClientEvents.ts，指令见 useDiscussionClientActions.ts，
 * 音频上行见 useDiscussionUpload.ts，模态 UI（Task 13）消费全量状态与指令。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DiscussionEvent, DiscussionPhase, PendingFrameChange } from '../../../../../../../../shared/ide/discussionSettings';
import { useDiscussionAudio } from './useDiscussionAudio';
import { useDiscussionRecorder, type DiscussionRecorderState } from './useDiscussionRecorder';
import {
  useDiscussionChannel,
  INITIAL_CORE_STATE,
  type DiscussionCoreState,
} from './useDiscussionClientEvents';
import { useDiscussionUpload } from './useDiscussionUpload';
import { useDiscussionClientActions, type DiscussionActionsContext } from './useDiscussionClientActions';
import type { DiscussionClientActions, DiscussionClientState } from '../types/discussionClient';
import { ERROR_CLEAR_MS } from '../types/discussionClient';

/** 语音讨论会话客户端 hook */
export function useDiscussionClient(): DiscussionClientState & DiscussionClientActions {
  /** 核心聚合状态（SSE 事件 reducer 维护） */
  const [core, setCore] = useState<DiscussionCoreState>(INITIAL_CORE_STATE);
  /** 是否最小化 */
  const [minimized, setMinimized] = useState(false);
  /** 麦克风静音 */
  const [muted, setMutedState] = useState(false);
  /** 最近错误提示 */
  const [error, setError] = useState<string | null>(null);

  /** 当前会话 id 镜像（指令与音频上行读取） */
  const sessionIdRef = useRef('');
  /** 静音状态镜像（同步去重守卫） */
  const mutedRef = useRef(false);
  /** 当前阶段镜像（onLevel 回调读取判断打断模式） */
  const phaseRef = useRef<DiscussionPhase | 'idle'>('idle');
  /** 发言即打断开关镜像（onLevel 回调读取；关闭时不上行打断能量） */
  const interruptOnRef = useRef(true);
  /** 最新 pending 变更镜像（restore 返回值读取） */
  const pendingRef = useRef<PendingFrameChange | null>(null);
  /** 错误提示自动清除定时器 */
  const errorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  phaseRef.current = core.phase;
  interruptOnRef.current = core.snapshot?.interruptOn ?? true;
  pendingRef.current = core.pending;

  /** 设置错误提示（3s 自动清除，新提示重置计时） */
  const showError = useCallback((message: string): void => {
    setError(message);
    if (errorTimerRef.current) {
      clearTimeout(errorTimerRef.current);
    }
    errorTimerRef.current = setTimeout(() => {
      errorTimerRef.current = null;
      setError(null);
    }, ERROR_CLEAR_MS);
  }, []);

  /** 清除错误提示与自动清除定时器 */
  const clearError = useCallback((): void => {
    if (errorTimerRef.current) {
      clearTimeout(errorTimerRef.current);
      errorTimerRef.current = null;
    }
    setError(null);
  }, []);

  /** 静音本地置位（不 POST；同步采音镜像，去重守卫避免快照回环） */
  const syncMuted = useCallback(
    (next: boolean): void => {
      if (mutedRef.current === next) {
        return;
      }
      mutedRef.current = next;
      setMutedState(next);
      recorderRef.current.setMuted(next);
    },
    [],
  );

  /** 音频上行 API（段上传 / VAD / 静音 / 缓存重置） */
  const upload = useDiscussionUpload({ sessionIdRef, showError });

  /** 采音分句回调 → 段上传 */
  const onSegment = useCallback(
    (wavBase64: string): void => {
      upload.uploadSegment(wavBase64);
    },
    [upload],
  );

  /** 采音能量回调 → 仅 agent-speaking 且发言即打断开启时上行打断能量 */
  const onLevel = useCallback(
    (rms: number): void => {
      if (phaseRef.current === 'agent-speaking' && interruptOnRef.current) {
        upload.sendVad(rms);
      }
    },
    [upload],
  );

  /** 用户转写到达 → 记录最近文本（vad 上行附带给主进程 backchannel 让位裁决） */
  const onAsrFinal = useCallback(
    (evt: DiscussionEvent): void => {
      if (evt.type === 'asr-final') {
        upload.setLastText(evt.text);
      }
    },
    [upload],
  );

  /** TTS 播放器（薄壳，副作用转发；参考帧与播放态供采音链回声门控） */
  const {
    speaking,
    progressSentenceId,
    pushFrame,
    stopAll,
    setEpoch,
    getRefFrame,
    getPlaybackActive,
    getPlaybackAudible,
  } = useDiscussionAudio();

  /** 麦克风音量镜像（每帧覆盖写入，UI 经 rAF 读取驱动感应条，避免 setState 重渲染风暴） */
  const volumeRef = useRef(0);
  /** 音量回调（recorder 每帧透传；停止采音后最后一次回落 0 由 VoiceStage 兜底处理） */
  const onVolume = useCallback((rms: number): void => {
    volumeRef.current = rms;
  }, []);

  /** 采音 hook（组合，不重复实现其逻辑；注入播放侧参考帧与播放态供回声门控） */
  const recorder = useDiscussionRecorder({
    onSegment,
    onLevel,
    onVolume,
    getRefFrame,
    getPlaybackActive,
    getPlaybackAudible,
  });
  /** 采音 hook 最新实例镜像（指令/静音同步读取） */
  const recorderRef = useRef<DiscussionRecorderState>(recorder);
  recorderRef.current = recorder;
  /** 打断模式切换（稳定引用，effect 依赖） */
  const { setInterruptMode } = recorder;

  /** 核心状态重置为 idle 全空（start 清旧 / close 全清共用） */
  const resetCore = useCallback((): void => {
    setCore(INITIAL_CORE_STATE);
  }, []);

  /** SSE 订阅通道（客户端实例 + 事件分发 + 快照应用；onAsrFinal 旁路记录最近用户转写，onInterrupted 冲出打断语挂起段） */
  const channel = useDiscussionChannel({
    setCore,
    sessionIdRef,
    syncMuted,
    pushFrame,
    setEpoch,
    stopAll,
    showError,
    onAsrFinal,
    onInterrupted: () => recorderRef.current.flushInterruptPending(),
  });

  /** 指令 hook 上下文（状态与通道能力注入） */
  const actionsContext = useMemo<DiscussionActionsContext>(
    () => ({
      sessionIdRef,
      pendingRef,
      applySnapshot: channel.applySnapshot,
      syncMuted,
      recorderRef,
      stopAll,
      showError,
      clearError,
      resetCore,
      connectSse: channel.connectSse,
      disconnectSse: channel.disconnectSse,
      setMinimized,
      upload,
    }),
    [channel, syncMuted, stopAll, showError, clearError, resetCore, upload],
  );

  /** 会话指令集合 */
  const actions = useDiscussionClientActions(actionsContext);

  /** 卸载清理：断开 SSE + 清错误定时器（采音/播放 hook 自清理） */
  useEffect(() => {
    return () => {
      channel.disconnectSse();
      clearError();
    };
  }, [channel, clearError]);

  /** 发言即打断开关（旧快照缺省视为开启） */
  const interruptOn = core.snapshot?.interruptOn ?? true;

  /** 打断模式联动：仅 agent-speaking 且允许打断时开启能量上行 */
  useEffect(() => {
    setInterruptMode(core.phase === 'agent-speaking' && interruptOn);
  }, [core.phase, interruptOn, setInterruptMode]);

  /** 已过秒数本地兜底：活跃阶段每秒 +1（快照/state 事件直接覆盖基准） */
  const activePhase =
    core.phase !== 'idle' && core.phase !== 'converging' && core.phase !== 'brief-ready' && core.phase !== 'closed';
  useEffect(() => {
    if (!activePhase) {
      return undefined;
    }
    const timer = setInterval(() => {
      setCore((prev) => ({ ...prev, elapsedSec: prev.elapsedSec + 1 }));
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, [activePhase]);

  return {
    snapshot: core.snapshot,
    phase: core.phase,
    elapsedSec: core.elapsedSec,
    messages: core.messages,
    streamingText: core.streamingText,
    agentWorking: core.agentWorking,
    agentWorkingSpeaker: core.agentWorkingSpeaker,
    moderatorRoster: core.moderatorRoster,
    moderatorOn: core.snapshot?.moderatorOn ?? false,
    interruptOn,
    rail: core.rail,
    pending: core.pending,
    brief: core.brief,
    minimized,
    hasPendingScrollTarget: minimized && core.pending !== null,
    muted,
    error,
    recording: recorder.recording,
    volumeRef,
    speaking,
    progressSentenceId,
    ...actions,
  };
}
