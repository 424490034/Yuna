import { useCallback, useEffect, useRef } from 'react';
import type { MoodConfig } from '../types/types';

/** 心情过渡动画 Hook - 三阶段亮度脉冲过渡，遮掩 gradient 跳变 */
export function useMoodTransition(
  /** 流体层 DOM 引用 */
  fluidRef: React.RefObject<HTMLDivElement | null>,
  /** 流体层1 DOM 引用 */
  blob1Ref: React.RefObject<HTMLDivElement | null>,
  /** 流体层2 DOM 引用 */
  blob2Ref: React.RefObject<HTMLDivElement | null>,
  /** 玻璃外壳 DOM 引用 */
  glassShellRef: React.RefObject<HTMLDivElement | null>,
) {
  /** 阶段2过渡定时器引用 */
  const phase2TimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 阶段3过渡定时器引用 */
  const phase3TimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** 执行心情过渡 */
  const transitionTo = useCallback((moodConfig: MoodConfig) => {
    /** 清理所有未完成的过渡定时器 */
    if (phase2TimerRef.current) {
      clearTimeout(phase2TimerRef.current);
      phase2TimerRef.current = null;
    }
    if (phase3TimerRef.current) {
      clearTimeout(phase3TimerRef.current);
      phase3TimerRef.current = null;
    }

    /** 获取流体层 DOM */
    const fluid = fluidRef.current;
    if (!fluid) return;

    /** 阶段1: 亮起 + 模糊 */
    fluid.style.transition = 'filter 0.35s ease-in';
    fluid.style.filter = 'brightness(1.6) blur(2px)';

    phase2TimerRef.current = setTimeout(() => {
      /** 阶段2: 峰值时瞬间换色 */
      fluid.style.background = moodConfig.fluid;
      if (blob1Ref.current) blob1Ref.current.style.background = moodConfig.b1;
      if (blob2Ref.current) blob2Ref.current.style.background = moodConfig.b2;

      /** 应用光晕 */
      if (glassShellRef.current && moodConfig.glow) {
        glassShellRef.current.style.boxShadow =
          'inset -2px -2px 8px rgba(255,255,255,0.08), inset 2px 2px 8px rgba(255,255,255,0.35), ' +
          moodConfig.glow;
      }

      /** 阶段3: 淡出回正常 */
      fluid.style.transition = 'filter 0.5s ease-out';
      fluid.style.filter = 'brightness(1) blur(0px)';

      phase3TimerRef.current = setTimeout(() => {
        /** 清除过渡样式，恢复默认 */
        fluid.style.transition = '';
        fluid.style.filter = '';
        phase3TimerRef.current = null;
      }, 550);

      phase2TimerRef.current = null;
    }, 350);
  }, [fluidRef, blob1Ref, blob2Ref, glassShellRef]);

  /** 清理定时器 */
  useEffect(() => {
    return () => {
      if (phase2TimerRef.current) clearTimeout(phase2TimerRef.current);
      if (phase3TimerRef.current) clearTimeout(phase3TimerRef.current);
    };
  }, []);

  return { transitionTo };
}
