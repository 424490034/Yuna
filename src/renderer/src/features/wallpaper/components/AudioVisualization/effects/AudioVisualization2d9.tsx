import React, { useCallback, useEffect, useRef } from 'react';
import { useAudioFrequencyLoop } from '../hooks/useAudioFrequencyLoop';
import { useCanvasResize } from '../hooks/useCanvasResize';
import { Canvas, CanvasWrapper } from '../styles';
import type { CommonProps } from '../consts/types';
import { avgRange, clamp01, energy01, lerp, rand } from '../utils/audio';

interface Ripple {
  r: number;
  maxR: number;
  alpha: number;
  hue: number;
  width: number;
}

export const AudioVisualization2d9 = ({ className, style }: CommonProps) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const stateRef = useRef({
    dpr: Math.min(window.devicePixelRatio || 1, 1.5), // Cap DPR for performance
    t: 0,
    hue: 260,
    ripples: [] as Ripple[],
    rotation: 0,
    lastBeatMs: 0,
    bassSmooth: 0,
  });

  useCanvasResize(
    wrapperRef,
    canvasRef,
    useCallback((size) => {
      stateRef.current.dpr = Math.min(size.dpr, 1.5); // Cap DPR
    }, []),
  );

  const drawRing = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      cx: number,
      cy: number,
      baseR: number,
      amp: number,
      hue: number,
      alpha: number,
      voiceHigh: Uint8Array,
      segments: number,
      power: number,
      rotation: number,
    ) => {
      const len = voiceHigh.length;
      ctx.beginPath();
      for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        const idx = Math.min(len - 1, Math.max(0, Math.floor(t * len)));
        const v = len > 0 ? (voiceHigh[idx] ?? 0) : 0;
        const vv = Math.pow(v / 255, power);
        const r = baseR + vv * amp;
        const rad = t * Math.PI * 2 + rotation;
        const x = cx + Math.cos(rad) * r;
        const y = cy + Math.sin(rad) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      const color = `hsla(${hue}, 100%, 65%, ${alpha})`;
      ctx.strokeStyle = color;
      ctx.shadowColor = color;
      ctx.stroke();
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
        s.t += 1;
        s.hue = (s.hue + 0.5) % 360; // Slower hue cycle

        const len = voiceHigh.length;
        const low = avgRange(voiceHigh, 0, Math.min(64, len));
        const mid = avgRange(voiceHigh, Math.min(64, len), Math.min(256, len));
        const high = avgRange(voiceHigh, Math.min(256, len), len);
        const low01 = energy01(low);
        const mid01 = energy01(mid);
        const high01 = energy01(high);
        const energy = energy01(avgRange(voiceHigh, 0, len));

        // Beat detection
        s.bassSmooth = lerp(s.bassSmooth, low, 0.1);
        const threshold = s.bassSmooth * 1.4 + 15;
        const nowMs = performance.now();
        const isBeat = low > threshold && nowMs - s.lastBeatMs > 200;

        // Update rotation
        s.rotation += 0.002 + energy * 0.01;

        if (energy < 0.01) {
          ctx.globalCompositeOperation = 'destination-out';
          ctx.fillStyle = `rgba(0, 0, 0, 0.1)`;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          // Clear ripples if silent for too long? No, let them fade.
        } else {
          // Fade out background
          ctx.globalCompositeOperation = 'destination-out';
          ctx.fillStyle = `rgba(0, 0, 0, ${lerp(0.1, 0.05, energy)})`;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }

        const cx = canvas.width * 0.5;
        const cy = canvas.height * 0.5;
        const minDim = Math.min(canvas.width, canvas.height);

        // Spawn ripples
        if (
          s.ripples.length < 5 &&
          (isBeat || (energy > 0.3 && Math.random() < 0.05))
        ) {
          s.lastBeatMs = nowMs;
          s.ripples.push({
            r: minDim * 0.2, // Start from center-ish
            maxR: Math.max(canvas.width, canvas.height) * 0.9,
            alpha: 1.0,
            hue: s.hue + rand(-20, 20),
            width: (2 + energy * 10) * s.dpr,
          });
        }

        ctx.globalCompositeOperation = 'lighter';

        // Draw and update ripples
        for (let i = s.ripples.length - 1; i >= 0; i--) {
          const rip = s.ripples[i];
          rip.r += (2 + energy * 5) * s.dpr;
          rip.alpha -= 0.015;

          if (rip.alpha <= 0) {
            s.ripples.splice(i, 1);
            continue;
          }

          ctx.beginPath();
          ctx.arc(cx, cy, rip.r, 0, Math.PI * 2);
          ctx.lineWidth = rip.width;
          ctx.strokeStyle = `hsla(${rip.hue}, 80%, 60%, ${rip.alpha * 0.5})`;
          // Removed shadow for performance
          ctx.stroke();
        }

        const base = minDim * lerp(0.16, 0.22, low01);

        ctx.lineWidth = Math.max(1 * s.dpr, lerp(1.2, 2.6, high01) * s.dpr);

        if (energy > 0.5) {
          // Only shadow on high energy
          ctx.shadowBlur = lerp(4, 12, clamp01(energy * 1.1)) * s.dpr;
        } else {
          ctx.shadowBlur = 0;
        }

        // Inner Ring
        drawRing(
          ctx,
          cx,
          cy,
          base,
          minDim * lerp(0.05, 0.14, mid01),
          (s.hue + 0) % 360,
          lerp(0.3, 0.8, energy), // Increased alpha
          voiceHigh,
          180, // Reduced segments
          1.6,
          s.rotation,
        );

        // Outer Ring (Counter-rotating)
        drawRing(
          ctx,
          cx,
          cy,
          base * lerp(1.2, 1.4, clamp01(energy * 1.2)),
          minDim * lerp(0.03, 0.11, high01),
          (s.hue + 140) % 360,
          lerp(0.2, 0.6, energy),
          voiceHigh,
          256, // Reduced segments
          2.2,
          -s.rotation * 1.5,
        );

        // Extra Ring (Static rotation but reactive)
        if (energy > 0.25) {
          // Higher threshold
          drawRing(
            ctx,
            cx,
            cy,
            base * 1.8,
            minDim * 0.05 * energy,
            (s.hue + 200) % 360,
            lerp(0, 0.3, energy),
            voiceHigh,
            90, // Reduced segments
            1.0,
            Math.PI / 4,
          );
        }

        ctx.restore();
      },
      [drawRing],
    ),
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }, []);

  return (
    <CanvasWrapper ref={wrapperRef} className={className} style={style}>
      <Canvas ref={canvasRef} />
    </CanvasWrapper>
  );
};
