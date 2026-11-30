/**
 * 语音讨论录制 hook：麦克风采音 → VAD 分句 → 整段 PCM 编码 WAV base64 回调。
 *
 * 回调 ref 镜像避免 effect 重启；卸载自动 stop 并释放资源；
 * start 等待期间卸载时由 abort 守卫回收采集器，防止麦克风泄漏；
 * muted 时仍采音但 VAD 不产段且 onLevel 不上行；
 * AI 播报中（interruptMode）且有参考帧时先过 NLMS 消回声再喂 VAD（ref null 直通零破坏）。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createDiscussionCapture,
  DISCUSSION_SAMPLE_RATE,
  type DiscussionCapture,
} from '../utils/audioResampler';
import { createVadDetector, type VadDetector } from '../utils/vadDetector';
import { encodePcmToWavBase64 } from '../utils/wavEncoder';
import { DiscussionEchoCanceller, DISCUSSION_NLMS_MU } from '../../../../../../../../shared/ide/discussionEcho';

/** 录制 hook 返回 */
export interface DiscussionRecorderState {
  /** 是否录音中 */
  recording: boolean;
  /** 最近错误（媒体错误映射的提示键，null 表示无错误） */
  error: string | null;
  /** 当前静音状态 */
  muted: boolean;
  /** 开始录音 */
  start: () => Promise<void>;
  /** 停止录音（flush 尾段） */
  stop: () => void;
  /** 静音切换 */
  setMuted: (muted: boolean) => void;
  /** 打断模式切换 */
  setInterruptMode: (on: boolean) => void;
  /** 冲出打断模式期间挂起的完整段（收到 interrupted 事件时调用；打断语续采上行） */
  flushInterruptPending: () => void;
}

/** hook 入参 */
export interface UseDiscussionRecorderParams {
  /** 分句回调（整段 PCM → base64 WAV 编码后传出；muted=true 时不再触发） */
  onSegment: (wavBase64: string) => void;
  /** 能量回调（打断上行用；muted=true 时不回调） */
  onLevel: (rms: number) => void;
  /** 麦克风音量回调（每帧 64ms 粒度；muted 时回调 0，供 UI 音量感应条） */
  onVolume?: (rms: number) => void;
  /** 扬声器参考帧来源（AI 播报时的当前输出帧；无播放回 null，缺省直通不过 NLMS） */
  getRefFrame?: () => Float32Array | null;
}

/** 麦克风权限等媒体错误 → 提示键（与 voiceConversationSupport 映射一致的最小子集） */
function mapRecorderError(error: unknown): string {
  const name = error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'app.voiceErrPermission';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return 'app.voiceErrNoDevice';
  }
  return 'app.voiceErrUnavailable';
}

/** 语音讨论录制 hook */
export function useDiscussionRecorder({ onSegment, onLevel, onVolume, getRefFrame }: UseDiscussionRecorderParams): DiscussionRecorderState {
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [muted, setMutedState] = useState(false);
  /** 采集器实例 */
  const captureRef = useRef<DiscussionCapture | null>(null);
  /** VAD 检测器实例 */
  const vadRef = useRef<VadDetector | null>(null);
  /** 静音状态镜像（音频回调读取最新值） */
  const mutedRef = useRef(false);
  /** 打断模式镜像 */
  const interruptModeRef = useRef(false);
  /** 最新分句回调 */
  const onSegmentRef = useRef(onSegment);
  onSegmentRef.current = onSegment;
  /** 最新能量回调 */
  const onLevelRef = useRef(onLevel);
  onLevelRef.current = onLevel;
  /** 最新音量回调（UI 感应条驱动） */
  const onVolumeRef = useRef(onVolume);
  onVolumeRef.current = onVolume;
  /** 最新参考帧来源 */
  const getRefFrameRef = useRef(getRefFrame);
  getRefFrameRef.current = getRefFrame;
  /** NLMS 回声消除器（μ=0.2；VAD 判 hot 冻结、冷解冻，防双讲带偏权重） */
  const echoRef = useRef<DiscussionEchoCanceller | null>(null);
  /** 停止流程重入保护 */
  const stoppingRef = useRef(false);
  /** start 等待期间的卸载中止标记（完成路径据此回收采集器不回填 ref） */
  const startAbortedRef = useRef(false);

  /** 停止录音并释放资源（flush 尾段） */
  const stop = useCallback((): void => {
    if (!captureRef.current || stoppingRef.current) {
      return;
    }
    stoppingRef.current = true;
    const capture = captureRef.current;
    captureRef.current = null;
    const vad = vadRef.current;
    vadRef.current = null;
    setRecording(false);
    try {
      // info 尾段不足静音断句时长时冲出，保证最后一句话完整上传
      vad?.flush();
    } finally {
      void capture
        .stop()
        .catch(() => undefined)
        .finally(() => {
          stoppingRef.current = false;
        });
    }
  }, []);

  /** 开始录音 */
  const start = useCallback(async (): Promise<void> => {
    if (captureRef.current) {
      return;
    }
    setError(null);
    startAbortedRef.current = false;
    const capture = createDiscussionCapture();
    const vad = createVadDetector({
      sampleRate: DISCUSSION_SAMPLE_RATE,
      onSegment: (pcm) => {
        if (mutedRef.current) {
          return;
        }
        onSegmentRef.current(encodePcmToWavBase64(pcm, DISCUSSION_SAMPLE_RATE));
      },
      onLevel: (rms) => {
        if (mutedRef.current) {
          onVolumeRef.current?.(0);
          return;
        }
        onLevelRef.current(rms);
        onVolumeRef.current?.(rms);
      },
    });
    try {
      await capture.start({
        onFrame: (pcm) => {
          // info AI 播报中且有同时刻参考帧：先过 NLMS 消回声再喂 VAD（参考帧缺失直通零破坏）
          const refFrame = interruptModeRef.current ? getRefFrameRef.current?.() ?? null : null;
          if (refFrame) {
            if (!echoRef.current) {
              echoRef.current = new DiscussionEchoCanceller(256, DISCUSSION_NLMS_MU);
            }
            const cancelled = echoRef.current.process(pcm, refFrame);
            vad.feed(cancelled);
            // info 双讲保护：VAD 段打开（近端语音）冻结权重防带偏，段关（冷）解冻恢复自适应
            if (vad.isSpeaking()) {
              echoRef.current.freeze();
            } else {
              echoRef.current.unfreeze();
            }
            return;
          }
          vad.feed(pcm);
        },
      });
    } catch (err) {
      setError(mapRecorderError(err));
      void capture.stop().catch(() => undefined);
      return;
    }
    // info start 等待期间组件已卸载：直接回收采集器，不回填 ref 防止麦克风泄漏
    if (startAbortedRef.current) {
      void capture.stop().catch(() => undefined);
      return;
    }
    vad.setInterruptMode(interruptModeRef.current);
    captureRef.current = capture;
    vadRef.current = vad;
    setRecording(true);
  }, []);

  /** 静音切换（仍采音但不再产段上行） */
  const setMuted = useCallback((next: boolean): void => {
    mutedRef.current = next;
    setMutedState(next);
    // info muted 切入时冲出当前段，避免半句话悬挂在 VAD 缓冲里
    if (next) {
      vadRef.current?.flush();
    }
  }, []);

  /** 打断模式切换 */
  const setInterruptMode = useCallback((on: boolean): void => {
    interruptModeRef.current = on;
    // info 离开播报态清除 NLMS 状态（回声路径随播放会话变化，残留权重失真）
    if (!on) {
      echoRef.current = null;
    }
    vadRef.current?.setInterruptMode(on);
  }, []);

  /** 冲出打断模式期间挂起的完整段（interrupted 事件后调用；挂起段经 onSegment 正常上行转写） */
  const flushInterruptPending = useCallback((): void => {
    vadRef.current?.flushInterruptPending();
  }, []);

  /** 卸载清理：stop + 资源释放 + 中止未完成的 start */
  useEffect(() => {
    return () => {
      startAbortedRef.current = true;
      const capture = captureRef.current;
      const vad = vadRef.current;
      captureRef.current = null;
      vadRef.current = null;
      echoRef.current = null;
      try {
        vad?.flush();
      } catch {
        // info 卸载路径忽略 flush 异常
      }
      void capture?.stop().catch(() => undefined);
    };
  }, []);

  return { recording, error, muted, start, setMuted, setInterruptMode, flushInterruptPending, stop };
}
