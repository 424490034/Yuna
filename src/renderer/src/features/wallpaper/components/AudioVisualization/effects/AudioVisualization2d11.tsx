import React, { useCallback, useEffect, useRef } from 'react';
import { useAudioFrequencyLoop } from '../hooks/useAudioFrequencyLoop';
import { useCanvasResize } from '../hooks/useCanvasResize';
import { Canvas, CanvasWrapper } from '../styles';
import type { CommonProps } from '../consts/types';
import { avgRange, clamp01, energy01, lerp, rand } from '../utils/audio';

const MAX_DROPS = 400;
const MAX_RIPPLES = 80;

class Drop {
  x = 0;
  y = 0;
  vy = 0;
  len = 0;
  w = 0;
  active = false;
}

class Ripple {
  x = 0;
  y = 0;
  r = 0;
  vr = 0;
  alpha = 0;
  hue = 0;
  active = false;
}

export const AudioVisualization2d11 = ({ className, style }: CommonProps) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const stateRef = useRef({
    dpr: Math.min(window.devicePixelRatio || 1, 1.5),
    drops: [] as Drop[],
    ripples: [] as Ripple[],
    hue: 200,
  });

  // Initialize pools
  useEffect(() => {
    stateRef.current.drops = Array.from(
      { length: MAX_DROPS },
      () => new Drop(),
    );
    stateRef.current.ripples = Array.from(
      { length: MAX_RIPPLES },
      () => new Ripple(),
    );
  }, []);

  useCanvasResize(
    wrapperRef,
    canvasRef,
    useCallback((size) => {
      stateRef.current.dpr = Math.min(size.dpr, 1.5);
    }, []),
  );

  const spawnDrops = useCallback(
    (canvas: HTMLCanvasElement, energy: number) => {
      const s = stateRef.current;
      // Rain intensity depends on energy
      const count = Math.floor(lerp(1, 8, clamp01(energy * 2)));
      let spawned = 0;
      for (let i = 0; i < s.drops.length; i++) {
        if (spawned >= count) break;
        const d = s.drops[i];
        if (!d.active) {
          d.x = rand(0, canvas.width);
          d.y = rand(-100, -10); // Start above screen
          d.vy = lerp(15, 35, energy) * s.dpr * rand(0.8, 1.2); // Fast falling rain
          d.len = lerp(20, 60, energy) * s.dpr;
          d.w = lerp(1, 2.5, energy) * s.dpr;
          d.active = true;
          spawned++;
        }
      }
    },
    [],
  );

  const spawnRipple = useCallback((x: number, y: number, energy: number) => {
    const s = stateRef.current;

    for (let i = 0; i < s.ripples.length; i++) {
      const r = s.ripples[i];
      if (!r.active) {
        r.x = x;
        r.y = y;
        r.r = 0;
        r.vr = lerp(1, 3, energy) * s.dpr;
        r.alpha = lerp(0.3, 0.8, energy);
        r.hue = 200 + rand(-10, 10); // Water blue variants
        r.active = true;
        break;
      }
    }
  }, []);

  useAudioFrequencyLoop(
    useCallback(
      (voiceHigh) => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const energy = energy01(avgRange(voiceHigh, 0, voiceHigh.length));
        const s = stateRef.current;

        // Clear previous frame
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillStyle = `rgba(0, 0, 0, ${lerp(0.2, 0.4, energy)})`;
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        // Only spawn rain if there is audio
        if (energy > 0.02) {
          spawnDrops(canvas, energy);
        }

        ctx.globalCompositeOperation = 'lighter'; // Watery glow
        ctx.lineCap = 'round';

        // Draw Rain
        const waterHue = 210; // Cyan-Blue water color
        const alpha = lerp(0.3, 0.7, energy);
        const color = `hsla(${waterHue}, 80%, 70%, ${alpha})`;
        ctx.strokeStyle = color;

        // Batch draw rain
        ctx.beginPath();
        for (let i = 0; i < s.drops.length; i++) {
          const d = s.drops[i];
          if (!d.active) continue;

          d.y += d.vy;

          // Hit the "ground" (bottom of screen)
          if (d.y > canvas.height) {
            spawnRipple(d.x, canvas.height - 5, energy); // Ripple at bottom
            d.active = false;
            continue;
          }

          // Note: using varying width in single path is not possible in Canvas 2D without multiple strokes.
          // For performance, we skip d.w variation in the batched path or iterate.
          // Let's iterate properly to keep the width variation which looks nice, but remove shadow.
        }

        for (let i = 0; i < s.drops.length; i++) {
          const d = s.drops[i];
          if (!d.active) continue;

          ctx.lineWidth = d.w;
          ctx.beginPath();
          ctx.moveTo(d.x, d.y);
          ctx.lineTo(d.x, d.y - d.len);
          ctx.stroke();
        }

        // Draw Ripples
        ctx.lineWidth = 2 * s.dpr;
        for (let i = 0; i < s.ripples.length; i++) {
          const r = s.ripples[i];
          if (!r.active) continue;

          r.r += r.vr;
          r.alpha *= 0.95; // Fade out

          if (r.alpha < 0.01) {
            r.active = false;
            continue;
          }

          // Elliptical ripple to match perspective
          ctx.save();
          ctx.translate(r.x, r.y);
          ctx.scale(1, 0.3); // Flatten vertically

          const rippleColor = `hsla(${r.hue}, 90%, 75%, ${r.alpha})`;
          ctx.strokeStyle = rippleColor;
          // Removed expensive shadowBlur for performance

          ctx.beginPath();
          ctx.arc(0, 0, r.r, 0, Math.PI * 2);
          ctx.stroke();

          ctx.restore();
        }
      },
      [spawnDrops, spawnRipple],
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
