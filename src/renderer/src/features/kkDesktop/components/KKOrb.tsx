import React, { forwardRef, useCallback, useEffect, useRef } from 'react';
import styled from 'styled-components';
import { Color } from '../../../styles/Color';
import { FluidOrb } from '../../wallpaper/components/kk/components/FluidOrb';
import type { MoodType, ToneType } from '../types';

/** 精灵球容器（可拖动区域 + 点击穿透隔离） */
const OrbButton = styled.button`
  width: 112px;
  height: 112px;
  border: none;
  padding: 0;
  background: transparent;
  cursor: pointer;
  -webkit-app-region: no-drag;

  &:focus-visible {
    outline: 2px solid ${Color.EdgeWhiteAlpha82};
    outline-offset: 8px;
    border-radius: 999px;
  }
`;

/** 原版精灵球缩放容器 */
const OrbScale = styled.div`
  width: 67px;
  height: 67px;
  transform: scale(1.45);
  transform-origin: center;
  pointer-events: none;
`;

/** 组件属性 */
interface KKOrbProps {
  /** 当前心情 */
  mood: MoodType;
  /** 检测到的语气（影响微表情） */
  detectedTone?: ToneType;
  /** 庆祝动画触发时间戳（变更即触发） */
  celebrateTrigger?: number;
  /** 鼠标进入回调 */
  onMouseEnter?: () => void;
  /** 鼠标离开回调 */
  onMouseLeave?: () => void;
  /** 单击回调 */
  onClick: () => void;
  /** 三击回调（超开心模式） */
  onTripleClick?: () => void;
}

/** KK 精灵球（支持拖动窗口、单击、三击） */
export const KKOrb = forwardRef<HTMLDivElement, KKOrbProps>(({
  mood,
  detectedTone,
  celebrateTrigger,
  onMouseEnter,
  onMouseLeave,
  onClick,
  onTripleClick,
}, ref) => {
  /** 按下坐标引用 */
  const pointerDownRef = useRef<{ x: number; y: number; time: number } | null>(null);
  /** 点击计数引用 */
  const clickCountRef = useRef(0);
  /** 点击计时器引用 */
  const clickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** 组件卸载时清理点击计时器 */
  useEffect(() => {
    return () => {
      if (clickTimerRef.current) {
        clearTimeout(clickTimerRef.current);
        clickTimerRef.current = null;
      }
    };
  }, []);

  /** 鼠标进入 */
  const handleMouseEnter = useCallback(() => {
    onMouseEnter?.();
  }, [onMouseEnter]);

  /** 鼠标离开 */
  const handleMouseLeave = useCallback(() => {
    onMouseLeave?.();
  }, [onMouseLeave]);

  /** 指针按下 */
  const handlePointerDown = useCallback((event: React.PointerEvent<HTMLButtonElement>) => {
    pointerDownRef.current = {
      x: event.clientX,
      y: event.clientY,
      time: Date.now(),
    };
  }, []);

  /** 指针抬起 */
  const handlePointerUp = useCallback((event: React.PointerEvent<HTMLButtonElement>) => {
    const down = pointerDownRef.current;
    pointerDownRef.current = null;
    if (!down) {
      return;
    }
    const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
    const elapsed = Date.now() - down.time;
    if (moved > 6 || elapsed > 320) {
      return;
    }
    clickCountRef.current += 1;
    if (clickTimerRef.current) {
      clearTimeout(clickTimerRef.current);
    }
    clickTimerRef.current = setTimeout(() => {
      if (clickCountRef.current >= 3) {
        onTripleClick?.();
      } else {
        onClick();
      }
      clickCountRef.current = 0;
      clickTimerRef.current = null;
    }, 220);
  }, [onClick, onTripleClick]);

  return (
    <OrbButton
      aria-label="打开 KK 对话输入框（可拖动移动窗口）"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
    >
      <OrbScale ref={ref}>
        <FluidOrb
          mood={mood}
          mouseTracking
          showBubbles
          enableDeepBreath
          enableIdleExpression
          detectedTone={detectedTone}
          celebrateTrigger={celebrateTrigger}
        />
      </OrbScale>
    </OrbButton>
  );
});

/** 组件显示名称 */
KKOrb.displayName = 'KKOrb';
