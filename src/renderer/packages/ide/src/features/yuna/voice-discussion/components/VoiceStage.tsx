/**
 * 语音讨论空态舞台：粒子球 + 状态文案 + 麦克风音量感应条（rAF 读 volumeRef 驱动 CSS 变量）。
 */

import { useEffect, useRef } from 'react';
import type { DiscussionPhase } from '../../../../../../../../shared/ide/discussionSettings';
import { useI18n } from '../../i18n';
import { ParticleSphere } from './ParticleSphere';

/** 舞台入参 */
interface VoiceStageProps {
  /** 当前会话阶段 */
  phase: DiscussionPhase | 'idle';
  /** TTS 播放中（律动加强） */
  speaking: boolean;
  /** 麦克风音量镜像 ref（每帧覆盖写入 0~1；rAF 读取驱动感应条） */
  volumeRef?: React.MutableRefObject<number>;
  /** 主对话 agent 工具调用中（状态条显示「正在查询…」） */
  agentWorking?: boolean;
}

/** 音量条平滑系数（帧间上冲直取、下落指数衰减，兼顾响应速度与视觉柔和） */
const VOLUME_SMOOTH_DOWN = 0.82;
/** 音量增益（RMS 典型语音 0.05~0.3，放大到感应条可感知幅度） */
const VOLUME_GAIN = 2.4;

/** 空态舞台组件 */
export function VoiceStage({ phase, speaking, volumeRef, agentWorking }: VoiceStageProps) {
  const { t } = useI18n();
  /** 音量条元素引用（rAF 直接写 CSS 变量，不走 React 状态避免重渲染风暴） */
  const meterRef = useRef<HTMLDivElement | null>(null);
  /** 平滑值镜像（rAF 帧间保持，下落指数衰减） */
  const smoothRef = useRef(0);

  // info rAF 循环：读 volumeRef 最新 RMS → 平滑后写 --vc-vol；卸载/依赖变化时取消
  useEffect(() => {
    let rafId = 0;
    const tick = (): void => {
      const el = meterRef.current;
      if (el) {
        const raw = Math.min(1, (volumeRef?.current ?? 0) * VOLUME_GAIN);
        // info 上冲直取保证跟手，下落衰减避免抖动
        smoothRef.current = raw > smoothRef.current ? raw : smoothRef.current * VOLUME_SMOOTH_DOWN;
        el.style.setProperty('--vc-vol', smoothRef.current.toFixed(3));
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [volumeRef]);

  /** 状态文案：工具调用中 → 正在查询；收音中 → 正在听；AI 播报 → 打断提示；默认 → 请说，我在听 */
  const statusText = agentWorking
    ? t('vc.agentWorking')
    : phase === 'finalizing'
      ? t('vc.hearing')
      : phase === 'agent-speaking'
        ? t('vc.canInterrupt')
        : t('vc.listening');
  return (
    <div className="ref-vc-stage">
      <ParticleSphere active={speaking} />
      <div className="ref-vc-stage-status">{statusText}</div>
      <div className="ref-vc-vmeter" ref={meterRef} aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
        <i />
      </div>
    </div>
  );
}
