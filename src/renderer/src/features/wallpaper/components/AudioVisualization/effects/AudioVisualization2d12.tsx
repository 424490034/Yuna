import React, { useCallback, useEffect, useRef } from 'react';
import { useAudioFrequencyLoop } from '../hooks/useAudioFrequencyLoop';
import { useCanvasResize } from '../hooks/useCanvasResize';
import { Canvas, CanvasWrapper } from '../styles';
import type { CommonProps } from '../consts/types';
import { avgRange, energy01, lerp, rand } from '../utils/audio';

const MAX_BALLS = 50;

class Ball {
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  baseR = 0;
  phase = 0;
  hueOffset = 0;

  constructor(w: number, h: number) {
    this.init(w, h);
  }

  init(w: number, h: number) {
    this.x = rand(0, w);
    this.y = rand(0, h);
    this.vx = rand(-0.8, 0.8);
    this.vy = rand(-0.8, 0.8);
    this.baseR = rand(15, 40); // Base radius
    this.phase = rand(0, Math.PI * 2);
    this.hueOffset = rand(-20, 20);
  }

  update(w: number, h: number, energy: number, dpr: number) {
    const speed = lerp(1, 3, energy); // Speed up with music
    this.x += this.vx * speed * dpr;
    this.y += this.vy * speed * dpr;

    // Bounce off walls
    const r = this.baseR * dpr;
    if (this.x < r) {
      this.x = r;
      this.vx *= -1;
    } else if (this.x > w - r) {
      this.x = w - r;
      this.vx *= -1;
    }

    if (this.y < r) {
      this.y = r;
      this.vy *= -1;
    } else if (this.y > h - r) {
      this.y = h - r;
      this.vy *= -1;
    }

    this.phase += 0.03 + energy * 0.1;
  }
}

export const AudioVisualization2d12 = ({ className, style }: CommonProps) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const stateRef = useRef({
    dpr: Math.min(window.devicePixelRatio || 1, 1.5),
    balls: [] as Ball[],
    hue: 300,
    fadeFactor: 0, // Controls global opacity for fade in/out
  });

  // Initialize balls
  const initBalls = useCallback((w: number, h: number) => {
    const s = stateRef.current;
    if (s.balls.length === 0) {
      for (let i = 0; i < MAX_BALLS; i++) {
        s.balls.push(new Ball(w, h));
      }
    }
  }, []);

  useCanvasResize(
    wrapperRef,
    canvasRef,
    useCallback(
      (size) => {
        const s = stateRef.current;
        s.dpr = Math.min(size.dpr, 1.5);
        initBalls(size.width, size.height);
      },
      [initBalls],
    ),
  );

  useAudioFrequencyLoop(
    useCallback((voiceHigh) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const s = stateRef.current;
      const energy = energy01(avgRange(voiceHigh, 0, voiceHigh.length));

      // Update global hue
      s.hue = (s.hue + 0.2 + energy * 2) % 360;

      // Calculate fade factor
      if (energy > 0.01) {
        s.fadeFactor = lerp(s.fadeFactor, 1, 0.05);
      } else {
        s.fadeFactor = lerp(s.fadeFactor, 0, 0.02);
      }

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      if (s.fadeFactor < 0.005) {
        return;
      }

      // Use additive blending for "light" effect
      ctx.globalCompositeOperation = 'lighter';

      const dpr = s.dpr;

      // Update and draw balls
      s.balls.forEach((ball) => {
        ball.update(canvas.width, canvas.height, energy, dpr);

        // Breathing effect: radius fluctuates
        const breathing = Math.sin(ball.phase) * 0.3 + 1; // 0.7 to 1.3
        const r = ball.baseR * breathing * (1 + energy * 0.5) * dpr;

        const ballHue = (s.hue + ball.hueOffset) % 360;

        const g = ctx.createRadialGradient(
          ball.x,
          ball.y,
          0,
          ball.x,
          ball.y,
          r,
        );
        g.addColorStop(
          0,
          `hsla(${ballHue}, 80%, 70%, ${(0.8 + energy * 0.2) * s.fadeFactor})`,
        );
        g.addColorStop(
          0.4,
          `hsla(${ballHue}, 80%, 60%, ${0.3 * s.fadeFactor})`,
        );
        g.addColorStop(1, `hsla(${ballHue}, 80%, 50%, 0)`);

        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(ball.x, ball.y, r, 0, Math.PI * 2);
        ctx.fill();
      });

      // Draw connecting lines for nearby balls (constellation effect)
      ctx.lineWidth = 1 * dpr;
      const connectDist = 150 * dpr;

      for (let i = 0; i < s.balls.length; i++) {
        const b1 = s.balls[i];
        for (let j = i + 1; j < s.balls.length; j++) {
          const b2 = s.balls[j];
          const dx = b1.x - b2.x;
          const dy = b1.y - b2.y;
          const dist = Math.sqrt(dx * dx + dy * dy);

          if (dist < connectDist) {
            const alpha =
              (1 - dist / connectDist) * 0.5 * (0.5 + energy) * s.fadeFactor;
            ctx.strokeStyle = `hsla(${s.hue}, 70%, 80%, ${alpha})`;
            ctx.beginPath();
            ctx.moveTo(b1.x, b1.y);
            ctx.lineTo(b2.x, b2.y);
            ctx.stroke();
          }
        }
      }

      ctx.globalCompositeOperation = 'source-over';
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
