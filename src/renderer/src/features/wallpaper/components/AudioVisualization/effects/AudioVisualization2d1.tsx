import React, { useCallback, useEffect, useRef } from 'react';
import { useAudioFrequencyLoop } from '../hooks/useAudioFrequencyLoop';
import { useCanvasResize } from '../hooks/useCanvasResize';
import { Canvas, CanvasWrapper } from '../styles';
import type { CommonProps } from '../consts/types';

// info 底部柱状图
export const AudioVisualization2d1 = ({ className, style }: CommonProps) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const stateRef = useRef({
    dpr: window.devicePixelRatio || 1,
    widthRate: 0.85 * (window.devicePixelRatio || 1),
    heightRate: (window.innerHeight * (window.devicePixelRatio || 1)) / 2 / 272,
    dotDropSpeed: 0.375 * (window.devicePixelRatio || 1),
    rate: 0.95,
    num: (window.innerWidth / 10) * 0.95,
    dots: [] as Array<{ cap: number; bottom: number; height: number }>,
    addHeight: 0,
    isEffectEnhance: true,
    color: undefined as CanvasGradient | undefined,
    hue: 0,
  });

  const setDots = useCallback(() => {
    const s = stateRef.current;
    s.dots = [];
    for (let i = 0; i < s.num; i++) {
      s.dots.push({ cap: 0, bottom: 10 * s.dpr, height: 2 * s.dpr });
    }
  }, []);

  const setColor = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const s = stateRef.current;
    const hue = s.hue % 360;
    const g = ctx.createLinearGradient(
      canvas.width * 0.5,
      canvas.height - 300 * s.heightRate,
      canvas.width * 0.5,
      canvas.height,
    );
    g.addColorStop(0, `hsl(${hue}, 100%, 55%)`);
    g.addColorStop(0.33, `hsl(${(hue + 120) % 360}, 100%, 55%)`);
    g.addColorStop(0.66, `hsl(${(hue + 240) % 360}, 100%, 55%)`);
    g.addColorStop(1, `hsl(${(hue + 300) % 360}, 100%, 55%)`);
    s.color = g;
  }, []);

  useCanvasResize(
    wrapperRef,
    canvasRef,
    useCallback(
      (size) => {
        const s = stateRef.current;
        s.dpr = size.dpr;
        s.widthRate = 0.85 * s.dpr;
        s.heightRate = size.height / 2 / 272;
        s.dotDropSpeed = 2.5 * s.dpr;
        const cssWidth = size.width / size.dpr;
        s.num = (cssWidth / 10) * s.rate;
        setColor();
        setDots();
      },
      [setColor, setDots],
    ),
  );

  useAudioFrequencyLoop(
    useCallback(
      (voiceHigh) => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const s = stateRef.current;
        s.hue = (s.hue + 1) % 360;
        setColor();

        const num = s.num;
        if (num <= 1) return;
        const step = Math.round(voiceHigh.length / num);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.shadowBlur = 15 * s.dpr;
        ctx.shadowColor = `hsla(${s.hue}, 100%, 60%, 0.45)`;
        ctx.beginPath();
        if (s.color) ctx.fillStyle = s.color;
        const rectWidth = 7 * s.widthRate;
        for (let i = 1; i < num; i++) {
          const index = step * i;
          const raw =
            index >= 0 && index < voiceHigh.length ? voiceHigh[index] : 0;
          let value = raw + s.addHeight;
          if (s.isEffectEnhance) {
            value = Math.pow(value, 1.25);
            value = value / 3.75;
          }
          const leftX = canvas.width * 0.5 - i * 10 * s.widthRate;
          const rightX = (i - 1) * 10 * s.widthRate + canvas.width * 0.5;
          const rectHeight = (-value + 1) * s.heightRate;
          ctx.fillRect(leftX, canvas.height, rectWidth, rectHeight);
          ctx.fillRect(rightX, canvas.height, rectWidth, rectHeight);

          const dot = s.dots[i];
          if (!dot) continue;
          if (value === 0 && dot.cap === 0) continue;
          const dotY = canvas.height - dot.cap;
          const dotColor = `hsla(${(s.hue + 180) % 360}, 100%, 85%, 0.95)`;
          ctx.save();
          ctx.fillStyle = dotColor;
          ctx.shadowBlur = 10 * s.dpr;
          ctx.shadowColor = dotColor;
          ctx.fillRect(leftX, dotY, rectWidth, dot.height);
          ctx.fillRect(rightX, dotY, rectWidth, dot.height);
          ctx.restore();
          dot.cap = dot.cap - s.dotDropSpeed;
          if (value !== 0 && dot.cap <= -rectHeight + dot.bottom) {
            dot.cap = -rectHeight + dot.bottom;
          }
        }
        ctx.stroke();
      },
      [setColor],
    ),
  );

  useEffect(() => {
    setDots();
    setColor();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <CanvasWrapper ref={wrapperRef} className={className} style={style}>
      <Canvas ref={canvasRef} />
    </CanvasWrapper>
  );
};
