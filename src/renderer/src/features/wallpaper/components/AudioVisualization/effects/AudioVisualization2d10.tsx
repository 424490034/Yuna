import React, { useCallback, useEffect, useRef } from 'react';
import { useAudioFrequencyLoop } from '../hooks/useAudioFrequencyLoop';
import { useCanvasResize } from '../hooks/useCanvasResize';
import { Canvas, CanvasWrapper } from '../styles';
import type { CommonProps } from '../consts/types';
import { avgRange, energy01, lerp, rand } from '../utils/audio';

const MAX_POINTS = 100;

class Bolt {
  points: { x: number; y: number }[] = [];
  edge: number = 0; // 0: Top, 1: Right, 2: Bottom, 3: Left
  count: number = MAX_POINTS;

  constructor(edge: number) {
    this.edge = edge;
    for (let i = 0; i < MAX_POINTS; i++) {
      this.points.push({ x: 0, y: 0 });
    }
  }

  update(w: number, h: number, jitter: number, inset: number) {
    // Define start and end points based on edge
    let startX = 0,
      startY = 0,
      endX = 0,
      endY = 0;

    if (this.edge === 0) {
      // Top
      startX = 0;
      startY = inset;
      endX = w;
      endY = inset;
    } else if (this.edge === 1) {
      // Right
      startX = w - inset;
      startY = 0;
      endX = w - inset;
      endY = h;
    } else if (this.edge === 2) {
      // Bottom
      startX = w;
      startY = h - inset;
      endX = 0;
      endY = h - inset;
    } else {
      // Left
      startX = inset;
      startY = h;
      endX = inset;
      endY = 0;
    }

    for (let i = 0; i < this.count; i++) {
      const t = i / (this.count - 1);

      // Interpolate main position
      const x = lerp(startX, endX, t);
      const y = lerp(startY, endY, t);

      if (jitter > 0.1) {
        const jx = rand(-jitter, jitter);
        const jy = rand(-jitter, jitter);
        this.points[i].x = x + jx;
        this.points[i].y = y + jy;
      } else {
        this.points[i].x = x;
        this.points[i].y = y;
      }
    }
  }
}

export const AudioVisualization2d10 = ({ className, style }: CommonProps) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const stateRef = useRef({
    dpr: window.devicePixelRatio || 1,
    bolts: [] as Bolt[],
    midSmooth: 0,
    lastSoundTime: 0, // Track last time sound was heard
    hue: 0,
  });

  // Initialize pool - 4 persistent bolts
  useEffect(() => {
    stateRef.current.bolts = [
      new Bolt(0), // Top
      new Bolt(1), // Right
      new Bolt(2), // Bottom
      new Bolt(3), // Left
    ];
  }, []);

  useCanvasResize(
    wrapperRef,
    canvasRef,
    useCallback((size) => {
      stateRef.current.dpr = size.dpr;
    }, []),
  );

  useAudioFrequencyLoop(
    useCallback((voiceHigh) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const s = stateRef.current;
      const len = voiceHigh.length;
      const mid = avgRange(voiceHigh, Math.min(32, len), Math.min(256, len));
      const energy = energy01(avgRange(voiceHigh, 0, len));
      const nowMs = performance.now();

      // Update last sound time if there is any significant energy
      if (energy > 0.01) {
        s.lastSoundTime = nowMs;
      }

      // Check if we should hide (3s silence)
      if (nowMs - s.lastSoundTime > 3000) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        return;
      }

      s.midSmooth = lerp(s.midSmooth, mid, 0.1);

      // Cycle hue
      s.hue = (s.hue + 2) % 360;

      // Determine jitter based on energy
      // If energy is low (< 0.05), jitter is 0 (straight line)
      // Otherwise jitter increases with energy
      let jitter = 0;
      if (energy > 0.05) {
        jitter = lerp(5, 40, energy) * s.dpr;
      }

      ctx.save();
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      ctx.globalCompositeOperation = 'lighter';

      // Update and draw all 4 bolts
      const inset = 30 * s.dpr; // 30px inset scaled by dpr

      for (const bolt of s.bolts) {
        bolt.update(canvas.width, canvas.height, jitter, inset);

        const color = `hsl(${s.hue}, 100%, 70%)`;

        ctx.lineWidth = 3 * s.dpr;
        ctx.strokeStyle = color;

        // Optional: Add glow
        if (energy > 0.1) {
          ctx.shadowBlur = 15 * s.dpr;
          ctx.shadowColor = color;
        } else {
          ctx.shadowBlur = 0;
        }

        ctx.beginPath();
        const pts = bolt.points;
        for (let p = 0; p < bolt.count; p++) {
          const pt = pts[p];
          if (p === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        }
        ctx.stroke();
      }

      ctx.restore();
    }, []),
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
