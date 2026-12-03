/**
 * 语音讨论录制 hook：麦克风采音 → VAD 分句 → 整段 PCM 编码 WAV base64 回调。
 *
 * 回调 ref 镜像避免 effect 重启；卸载自动 stop 并释放资源；
 * start 等待期间卸载时由 abort 守卫回收采集器，防止麦克风泄漏；
 * muted 时仍采音但 VAD 不产段且 onLevel 不上行；
 * AI 播报中（interruptMode）按延迟候选选参考帧，先过 NLMS 消回声再喂 VAD；
 * 回声占主导时压制打断能量上行，疑似双讲才放行并冻结自适应。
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
import {
  ECHO_DELAY_CANDIDATES_MS,
  ECHO_GATE_BALANCED,
  decideEchoGate,
  pickBestReferenceFrame,
  type EchoReferenceCandidate,
} from '../utils/echoGate';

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
  /** 扬声器参考帧来源（按延迟取 AI 播报输出帧；无播放回 null，缺省直通不过 NLMS） */
  getRefFrame?: (delayMs?: number) => Float32Array | null;
  /** 播放链路是否活跃（含解码/排队/降级） */
  getPlaybackActive?: () => boolean;
  /** 当前是否真的在出声（优先用它判断回声门控，缺省回落到播放链路） */
  getPlaybackAudible?: () => boolean;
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
export function useDiscussionRecorder({ onSegment, onLevel, onVolume, getRefFrame, getPlaybackActive, getPlaybackAudible }: UseDiscussionRecorderParams): DiscussionRecorderState {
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
  /** 最新播放链路状态来源 */
  const getPlaybackActiveRef = useRef(getPlaybackActive);
  getPlaybackActiveRef.current = getPlaybackActive;
  /** 最新出声状态来源 */
  const getPlaybackAudibleRef = useRef(getPlaybackAudible);
  getPlaybackAudibleRef.current = getPlaybackAudible;
  /** 回声门控压制标记（抑制打断能量上行，音量条仍更新） */
  const suppressLevelRef = useRef(false);
  /** NLMS 回声消除器（μ=0.2；疑似双讲冻结，纯回声期间持续自适应） */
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
        // info 回声门控压制：不上行打断能量（压制期间 VAD 只收到静音帧）
        if (suppressLevelRef.current) {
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
          // info 非播报/尚未出声：不做回声门控，保持正常打断语义
          const audible = getPlaybackAudibleRef.current?.() ?? getPlaybackActiveRef.current?.() ?? false;
          const playbackActive = interruptModeRef.current && audible;
          if (!playbackActive) {
            suppressLevelRef.current = false;
            vad.feed(pcm);
            return;
          }
          // info 多延迟候选取参考帧：互相关自动选择系统输出与声学路径延迟
          const candidates: EchoReferenceCandidate[] = ECHO_DELAY_CANDIDATES_MS.map((delayMs) => ({
            delayMs,
            frame: getRefFrameRef.current?.(delayMs) ?? null,
          }));
          const best = pickBestReferenceFrame(pcm, candidates);
          if (!best.frame) {
            // info 无参考帧（解码中/降级）：保守门控，仅明显高于兜底阈值才放行
            const decision = decideEchoGate({
              mic: pcm,
              ref: null,
              residual: pcm,
              playbackActive: true,
              profile: ECHO_GATE_BALANCED,
            });
            suppressLevelRef.current = !decision.emitLevel;
            // info 压制期间喂静音，避免回声残差进入 VAD 段缓冲污染打断语
            vad.feed(decision.emitLevel ? pcm : new Float32Array(pcm.length));
            return;
          }
          if (!echoRef.current) {
            echoRef.current = new DiscussionEchoCanceller(256, DISCUSSION_NLMS_MU);
          }
          const residual = echoRef.current.process(pcm, best.frame);
          const decision = decideEchoGate({
            mic: pcm,
            ref: best.frame,
            residual,
            playbackActive: true,
            profile: ECHO_GATE_BALANCED,
          });
          suppressLevelRef.current = !decision.emitLevel;
          // info 只在疑似双讲时冻结权重；纯回声期间继续自适应收敛
          if (decision.freeze) {
            echoRef.current.freeze();
          } else {
            echoRef.current.unfreeze();
          }
          // info 压制期间喂静音，避免回声残差进入 VAD 段缓冲污染打断语
          vad.feed(decision.emitLevel ? residual : new Float32Array(residual.length));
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
    // info 离开播报态清除 NLMS 状态与压制标记（回声路径随播放会话变化，残留权重失真）
    if (!on) {
      echoRef.current = null;
      suppressLevelRef.current = false;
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
      suppressLevelRef.current = false;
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
