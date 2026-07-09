import React, { useCallback, useEffect, useRef } from 'react';
import { useAudioFrequencyLoop } from '../hooks/useAudioFrequencyLoop';
import { useCanvasResize } from '../hooks/useCanvasResize';
import { Canvas, CanvasWrapper } from '../styles';
import type { CommonProps } from '../consts/types';

// info 左右对称柱图
export const AudioVisualization2d3 = ({ className, style }: CommonProps) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const stateRef = useRef({
    dpr: window.devicePixelRatio || 1,
    rtLength: 75,
    nozokuRate: 3.5,
    bars: [] as Array<{ i: number; x: number; w: number }>,
    offset: 0,
    dots: [] as number[],
    dotDropSpeed: 2,
  });

  const setup = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const s = stateRef.current;
    s.bars = [];
    s.dots = [];
    const aw = canvas.width / s.rtLength / 2;
    const w = aw - 3 * s.dpr;
    for (let i = 0; i < s.rtLength; i++) {
      s.bars.push({ i, x: i * aw, w });
      s.dots.push(0);
    }
  }, []);

  useCanvasResize(
    wrapperRef,
    canvasRef,
    useCallback(
      (size) => {
        const s = stateRef.current;
        s.dpr = size.dpr;
        s.dotDropSpeed = 1.5 * size.dpr;
        const cssHeight = size.height / size.dpr;
        if (cssHeight >= 200) s.nozokuRate = 3.5;
        else if (cssHeight >= 170 && cssHeight < 200) s.nozokuRate = 4;
        else s.nozokuRate = 5;
        setup();
      },
      [setup],
    ),
  );

  const drawBar = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      canvas: HTMLCanvasElement,
      bar: { x: number; w: number },
      powerRaw: number,
      index: number,
    ) => {
      const s = stateRef.current;
      const h = 5 * s.dpr;
      const jg = 2 * s.dpr;
      const power = (5 * powerRaw * s.dpr) / s.nozokuRate;
      const num = ~~(power / h + 0.5 * s.dpr);
      const hh = ~~(power / (h + jg)) * (h + jg);
      const y = canvas.height / 2;
      const rightX = canvas.width / 2 + bar.x - bar.w / 2;
      const leftX = canvas.width / 2 - bar.x - bar.w / 2;
      const hue = (s.offset + bar.x * 0.5) % 360;
      const color = `hsla(${hue}, 100%, 60%, 0.85)`;

      ctx.save();
      ctx.fillStyle = color;
      ctx.shadowBlur = 8 * s.dpr;
      ctx.shadowColor = color;
      ctx.fillRect(rightX, y - hh, bar.w, hh);
      for (let i = 0; i < num; i++) {
        const yy = y - i * (h + jg);
        ctx.clearRect(rightX - s.dpr, yy, bar.w + 2 * s.dpr, jg);
      }

      ctx.fillRect(leftX, y - hh, bar.w, hh);
      for (let i = 0; i < num; i++) {
        const yy = y - i * (h + jg);
        ctx.clearRect(leftX - s.dpr, yy, bar.w + 2 * s.dpr, jg);
      }

      ctx.fillRect(rightX, canvas.height - y, bar.w, hh);
      for (let i = 0; i < num; i++) {
        const yy = y - i * (h + jg);
        ctx.clearRect(
          rightX - s.dpr,
          canvas.height - yy,
          bar.w + 2 * s.dpr,
          jg,
        );
      }

      ctx.fillRect(leftX, canvas.height - y, bar.w, hh);
      for (let i = 0; i < num; i++) {
        const yy = y - i * (h + jg);
        ctx.clearRect(leftX - s.dpr, canvas.height - yy, bar.w + 2 * s.dpr, jg);
      }
      ctx.restore();

      // --- Draw Dot ---
      let dotH = s.dots[index] - s.dotDropSpeed;
      if (hh > dotH) {
        dotH = hh;
      }
      if (dotH < 0) dotH = 0;
      s.dots[index] = dotH;

      if (dotH > 0 || hh > 0) {
        const dotColor = `hsla(${(hue + 180) % 360}, 100%, 85%, 0.95)`;
        const dotH2 = 4 * s.dpr; // Dot thickness

        ctx.save();
        ctx.fillStyle = dotColor;
        ctx.shadowBlur = 5 * s.dpr;
        ctx.shadowColor = dotColor;

        // Top Right
        ctx.fillRect(rightX, y - dotH - dotH2 - 2 * s.dpr, bar.w, dotH2);
        // Top Left
        ctx.fillRect(leftX, y - dotH - dotH2 - 2 * s.dpr, bar.w, dotH2);
        // Bottom Right
        ctx.fillRect(
          rightX,
          canvas.height - y + dotH + 2 * s.dpr,
          bar.w,
          dotH2,
        );
        // Bottom Left
        ctx.fillRect(leftX, canvas.height - y + dotH + 2 * s.dpr, bar.w, dotH2);

        ctx.restore();
      }
    },
    [],
  );

  useAudioFrequencyLoop(
    useCallback(
      (voiceHigh) => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const s = stateRef.current;
        s.offset = (s.offset + 1) % 360;

        ctx.clearRect(0, 0, canvas.width, canvas.height);

        // Initialize dots if needed (e.g. after hot reload or resize edge case)
        if (s.dots.length !== s.bars.length) {
          s.dots = new Array(s.bars.length).fill(0);
        }

        const step = Math.round(voiceHigh.length / s.rtLength);
        for (let i = 0; i < s.bars.length; i++) {
          const index = step * i;
          const raw =
            index >= 0 && index < voiceHigh.length ? voiceHigh[index] : 0;
          drawBar(ctx, canvas, s.bars[i], raw, i);
        }
      },
      [drawBar],
    ),
  );

  useEffect(() => {
    setup();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <CanvasWrapper ref={wrapperRef} className={className} style={style}>
      <Canvas ref={canvasRef} />
    </CanvasWrapper>
  );
};
