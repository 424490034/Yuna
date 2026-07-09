import React, { useCallback, useEffect, useRef } from 'react';
import { useAudioFrequencyLoop } from '../hooks/useAudioFrequencyLoop';
import { useCanvasResize } from '../hooks/useCanvasResize';
import { Canvas, CanvasWrapper } from '../styles';
import type { CommonProps } from '../consts/types';
import { avgRange, clamp01, energy01, lerp, rand } from '../utils/audio';

const MAX_PARTICLES = 120; // Reduced from 200 for performance

class Particle {
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  life = 0;
  maxLife = 0;
  size = 0;
  hue = 0;
  active = false;

  spawn(
    w: number,
    h: number,
    energy: number,
    high01: number,
    sHue: number,
    dpr: number,
  ) {
    const speed = lerp(3.0, 12.0, energy) * dpr;
    // Spawn across the entire bottom edge - ensure w is correct canvas width
    this.x = rand(0, w);
    this.y = h;

    // Angle is mostly upward but slightly random
    const angle = -Math.PI / 2 + rand(-0.2, 0.2);

    this.vx = Math.cos(angle) * speed * rand(0.1, 0.3); // Reduced horizontal spread
    this.vy = Math.sin(angle) * speed;

    this.maxLife = Math.floor(lerp(60, 180, rand(0, 1)));
    this.life = this.maxLife;
    this.hue = (sHue + rand(-30, 30) + high01 * 90 + (this.x / w) * 60) % 360; // Hue related to position
    this.size = lerp(1.0, 3.5, rand(0, 1)) * dpr;
    this.active = true;
  }

  update(energy: number, dpr: number) {
    if (!this.active) return;
    this.life -= 1;
    if (this.life <= 0) {
      this.active = false;
      return;
    }
    // Gravity effect
    this.vy += lerp(0.1, 0.2, 1 - energy) * dpr;
    this.vx *= 0.98;
    this.x += this.vx;
    this.y += this.vy;
  }
}

export const AudioVisualization2d7 = ({ className, style }: CommonProps) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const stateRef = useRef({
    dpr: Math.min(window.devicePixelRatio || 1, 1.5), // Cap DPR
    particles: [] as Particle[],
    hue: 160,
    lastSignalMs: Date.now(),
  });

  if (stateRef.current.particles.length === 0) {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      stateRef.current.particles.push(new Particle());
    }
  }

  useCanvasResize(
    wrapperRef,
    canvasRef,
    useCallback((size) => {
      stateRef.current.dpr = Math.min(size.dpr, 1.5);
    }, []),
  );

  const spawn = useCallback(
    (canvas: HTMLCanvasElement, energy: number, high01: number) => {
      const s = stateRef.current;
      // Reduced spawn count
      const count = Math.max(1, Math.floor(lerp(1, 8, clamp01(energy * 1.2))));
      s.hue = (s.hue + 0.5) % 360;

      let spawned = 0;
      // Ensure we use the actual canvas width, not a scaled or offset value
      const w = canvas.width;
      const h = canvas.height;

      for (let i = 0; i < s.particles.length; i++) {
        if (spawned >= count) break;
        const p = s.particles[i];
        if (!p.active) {
          p.spawn(w, h, energy, high01, s.hue, s.dpr);
          spawned++;
        }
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

        const energy = energy01(avgRange(voiceHigh, 0, voiceHigh.length));
        const s = stateRef.current;
        const now = Date.now();

        // Update signal time if there is audio
        if (energy > 0.01) {
          s.lastSignalMs = now;
        }

        const timeSinceSignal = now - s.lastSignalMs;

        // If silent for more than 3s, clear and hide everything
        if (timeSinceSignal > 3000) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          return;
        }

        const high = avgRange(
          voiceHigh,
          Math.min(256, voiceHigh.length),
          voiceHigh.length,
        );
        const high01 = energy01(high);

        // Only spawn if there is significant energy
        if (energy > 0.05) {
          spawn(canvas, energy, high01);
        }

        ctx.save();
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillStyle = `rgba(0, 0, 0, ${lerp(0.18, 0.07, energy)})`;
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        ctx.globalCompositeOperation = 'lighter';

        // Draw particles
        for (const p of s.particles) {
          if (p.active) {
            p.update(energy, s.dpr);
            if (p.active) {
              const a = clamp01(p.life / p.maxLife);
              const alpha = a * a;
              const color = `hsla(${p.hue}, 100%, 65%, ${lerp(0.12, 0.85, alpha)})`;

              if (energy > 0.3) {
                ctx.shadowBlur = lerp(6, 18, alpha) * s.dpr;
                ctx.shadowColor = color;
              } else {
                ctx.shadowBlur = 0;
              }

              ctx.fillStyle = color;
              ctx.beginPath();
              ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }

        // Draw horizontal line at the bottom
        // "Before disappearing horizontal line without animation"
        // It stays visible during the 3s silence window.
        // When active, it can be dynamic (color/glow).
        // When silent, it is static.

        const isSilent = energy <= 0.05;
        const lineY = canvas.height - 2 * s.dpr;

        ctx.beginPath();
        ctx.moveTo(0, lineY);
        ctx.lineTo(canvas.width, lineY);

        ctx.lineWidth = 2 * s.dpr;

        if (isSilent) {
          // Static line without animation
          ctx.strokeStyle = `rgba(255, 255, 255, 0.3)`;
          ctx.shadowBlur = 0;
        } else {
          // Dynamic line
          const lineHue = (s.hue + 180) % 360;
          ctx.strokeStyle = `hsla(${lineHue}, 80%, 60%, ${0.5 + energy * 0.5})`;
          ctx.shadowColor = `hsla(${lineHue}, 80%, 60%, 0.8)`;
          ctx.shadowBlur = 10 * s.dpr * energy;
        }

        ctx.stroke();

        ctx.restore();
      },
      [spawn],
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
