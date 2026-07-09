import React, { useCallback, useMemo, useRef } from 'react';
import type { CommonProps } from '../consts/types';
import { useAudioFrequencyLoop } from '../hooks/useAudioFrequencyLoop';
import { useCanvasResize } from '../hooks/useCanvasResize';
import { Canvas, CanvasWrapper } from '../styles';
import { createRenderState } from './AudioVisualization2d19.pool';
import { render } from './AudioVisualization2d19.renderer';
import './AudioVisualization2d19.css';

type Props = CommonProps;

/** 霓虹深渊节奏音轨可视化组件 */
export const AudioVisualization2d19 = ({ className, style }: Props) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  /* 渲染状态引用(含对象池) */
  const stateRef = useRef(createRenderState('high'));

  useCanvasResize(
    wrapperRef,
    canvasRef,
    useCallback((size) => {
      stateRef.current.dpr = size.dpr;
    }, []),
  );

  useAudioFrequencyLoop(
    useCallback((voiceHigh) => {
      if (!voiceHigh || !voiceHigh.length) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      render(ctx, stateRef.current, voiceHigh, canvas.width, canvas.height);
    }, []),
  );

  /* 组件类名拼接 */
  const stageClassName = useMemo(() => {
    const classNames = ['CircularSpectrum19'];
    if (className) classNames.push(className);
    return classNames.join(' ');
  }, [className]);

  return (
    <CanvasWrapper ref={wrapperRef} className={stageClassName} style={style}>
      <Canvas ref={canvasRef} />
    </CanvasWrapper>
  );
};
