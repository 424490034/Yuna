import React, { useCallback, useEffect, useRef } from 'react';
import { useAudioFrequencyLoop } from '../hooks/useAudioFrequencyLoop';
import { useCanvasResize } from '../hooks/useCanvasResize';
import { Canvas, CanvasWrapper } from '../styles';
import type { CommonProps } from '../consts/types';
import { avgRange, clamp01, energy01, lerp, rand } from '../utils/audio';

type FlowParticle = {
  x: number;
  y: number;
  px: number;
  py: number;
  life: number;
  maxLife: number;
  hue: number;
};

export const AudioVisualization2d8 = ({ className, style }: CommonProps) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const stateRef = useRef({
    dpr: Math.min(window.devicePixelRatio || 1, 1.5),
    t: 0,
    hue: 210,
    particles: [] as FlowParticle[],
    initialized: false,
    bassSmooth: 0,
  });

  const initParticles = useCallback((canvas: HTMLCanvasElement) => {
    const s = stateRef.current;
    // Reduce density slightly for performance
    const target = Math.floor(
      (canvas.width * canvas.height) / (60000 * s.dpr * s.dpr),
    );
    const count =
      clamp01(target / 1) > 0
        ? Math.min(600, Math.max(150, target * 150))
        : 200;
    const particles: FlowParticle[] = [];
    for (let i = 0; i < count; i++) {
      const maxLife = Math.floor(rand(100, 300));
      particles.push({
        x: rand(0, canvas.width),
        y: rand(0, canvas.height),
        px: 0,
        py: 0,
        life: maxLife,
        maxLife,
        hue: rand(0, 360),
      });
    }
    s.particles = particles;
    s.initialized = true;
  }, []);

  useCanvasResize(
    wrapperRef,
    canvasRef,
    useCallback(
      (size) => {
        const s = stateRef.current;
        s.dpr = Math.min(size.dpr, 1.5);
        const canvas = canvasRef.current;
        if (!canvas) return;
        initParticles(canvas);
      },
      [initParticles],
    ),
  );

  const fieldAngle = useCallback((x: number, y: number, t: number, energy: number) => {
    // Dynamic field affected by energy
    const scale = 0.002 + energy * 0.001;
    const v1 = Math.sin(x * scale + t * 0.02);
    const v2 = Math.cos(y * (scale * 1.1) - t * 0.015);
    const v3 = Math.sin((x + y) * 0.001 + t * (0.01 + energy * 0.05));
    return (v1 + v2 * 0.8 + v3 * 0.6) * Math.PI + energy * Math.PI;
  }, []);

  useAudioFrequencyLoop(
    useCallback(
      (voiceHigh) => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const s = stateRef.current;
        if (!s.initialized) initParticles(canvas);

        const len = voiceHigh.length;
        const energy = energy01(avgRange(voiceHigh, 0, len));
        const low = avgRange(voiceHigh, 0, Math.min(64, len));
        
        // Silence check
        if (energy < 0.01) {
             ctx.globalCompositeOperation = 'destination-out';
             ctx.fillStyle = `rgba(0, 0, 0, 0.1)`;
             ctx.fillRect(0, 0, canvas.width, canvas.height);
             return;
        }

        s.t += 1 + energy * 2; // Time moves faster with energy
        s.hue = (s.hue + 0.2 + energy * 0.5) % 360;
        
        s.bassSmooth = lerp(s.bassSmooth, low, 0.1);

        const mid = avgRange(
          voiceHigh,
          Math.min(64, len),
          Math.min(256, len),
        );
        const mid01 = energy01(mid);

        ctx.save();
        ctx.globalCompositeOperation = 'destination-out';
        // Slower fade for longer trails
        ctx.fillStyle = `rgba(0, 0, 0, ${lerp(0.15, 0.08, energy)})`;
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        ctx.globalCompositeOperation = 'lighter';
        // Thicker lines for visibility
        ctx.lineWidth = Math.max(1.5 * s.dpr, lerp(1.5, 4.0, mid01) * s.dpr);

        const speed = lerp(1.0, 4.0, clamp01(energy * 1.2)) * s.dpr;
        const jitter = lerp(0.0, 2.0, mid01) * s.dpr;

        for (let i = 0; i < s.particles.length; i++) {
          const p = s.particles[i];
          p.life -= 1 + energy; // Die faster when energetic
          if (p.life <= 0) {
            const maxLife = Math.floor(rand(100, 300));
            p.x = rand(0, canvas.width);
            p.y = rand(0, canvas.height);
            p.life = maxLife;
            p.maxLife = maxLife;
            p.hue = rand(0, 360);
          }

          p.px = p.x;
          p.py = p.y;

          const a = fieldAngle(p.x, p.y, s.t, energy);
          const vx = Math.cos(a);
          const vy = Math.sin(a);
          p.x += vx * speed + rand(-jitter, jitter);
          p.y += vy * speed + rand(-jitter, jitter);

          if (p.x < 0) p.x += canvas.width;
          if (p.x > canvas.width) p.x -= canvas.width;
          if (p.y < 0) p.y += canvas.height;
          if (p.y > canvas.height) p.y -= canvas.height;

          const life01 = clamp01(p.life / p.maxLife);
          // Significantly increased alpha
          const alpha = lerp(0.3, 0.9, energy) * lerp(0.2, 1, life01);
          // More vibrant colors
          const hue = (s.hue + p.hue * 0.3 + p.x * 0.1) % 360;
          const color = `hsla(${hue}, 90%, 60%, ${alpha})`;

          ctx.strokeStyle = color;
          
          // Removed expensive shadowBlur, rely on thickness and alpha
          
          ctx.beginPath();
          ctx.moveTo(p.px, p.py);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
        }
        ctx.restore();
      },
      [fieldAngle, initParticles],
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
