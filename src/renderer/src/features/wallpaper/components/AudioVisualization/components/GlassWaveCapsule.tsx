import React, { forwardRef, useImperativeHandle, useRef } from 'react';
import { drawCapsuleWave, syncCapsuleCanvasSize } from '../utils/suiteDraw';
import type { ResolvedThemeColor } from '../utils/themeColor';
import './GlassWaveCapsule.css';

// info 磨玻璃胶囊波形对外控制句柄
export type GlassWaveCapsuleHandle = {
  resize: (dpr: number) => void;
  draw: (
    voiceHigh: Uint8Array,
    energy: number,
    color: ResolvedThemeColor,
    colorAlt?: ResolvedThemeColor,
  ) => void;
};

// info 磨玻璃胶囊波形属性
type Props = {
  className?: string;
};

// info 组装胶囊根节点类名
const buildCapsuleClassName = (className?: string) =>
  className ? `AudioSuiteCapsule ${className}` : 'AudioSuiteCapsule';

// info 磨玻璃胶囊波形公共组件，由外层音频循环通过句柄驱动绘制
export const GlassWaveCapsule = forwardRef<GlassWaveCapsuleHandle, Props>(
  ({ className }, ref) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const smoothRef = useRef<number[]>([]);

    useImperativeHandle(
      ref,
      () => ({
        resize: (dpr: number) => {
          syncCapsuleCanvasSize(canvasRef.current, dpr);
        },
        draw: (
          voiceHigh: Uint8Array,
          energy: number,
          color: ResolvedThemeColor,
          colorAlt?: ResolvedThemeColor,
        ) => {
          drawCapsuleWave({
            canvas: canvasRef.current,
            voiceHigh,
            energy,
            smooth: smoothRef.current,
            color,
            colorAlt,
          });
        },
      }),
      [],
    );

    return (
      <div className={buildCapsuleClassName(className)} aria-hidden="true">
        <canvas ref={canvasRef} className="AudioSuiteCapsuleCanvas" />
      </div>
    );
  },
);

// info 设置组件显示名称
GlassWaveCapsule.displayName = 'GlassWaveCapsule';
