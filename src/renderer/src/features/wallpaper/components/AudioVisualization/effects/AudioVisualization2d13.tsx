import React, { useCallback, useEffect, useRef } from 'react';
import { useAudioFrequencyLoop } from '../hooks/useAudioFrequencyLoop';
import { useCanvasResize } from '../hooks/useCanvasResize';
import { Canvas, CanvasWrapper } from '../styles';
import type { CommonProps } from '../consts/types';
import { avgRange, clamp01, energy01, lerp, rand } from '../utils/audio';

const MAX_SPARKS = 300;

type Star = {
  x: number;
  y: number;
  r: number;
  tw: number;
  hue: number;
};

class Spark {
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  life = 0;
  maxLife = 0;
  hue = 0;
  active = false;
}

export const AudioVisualization2d13 = ({ className, style }: CommonProps) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const stateRef = useRef({
    dpr: window.devicePixelRatio || 1,
    t: 0,
    hue: 210,
    stars: [] as Star[],
    sparks: [] as Spark[],
    inited: false,
  });

  // Initialize sparks pool
  useEffect(() => {
    stateRef.current.sparks = Array.from(
      { length: MAX_SPARKS },
      () => new Spark(),
    );
  }, []);

  const initStars = useCallback((canvas: HTMLCanvasElement) => {
    const s = stateRef.current;
    const count = Math.min(
      240,
      Math.max(
        90,
        Math.floor((canvas.width * canvas.height) / (90000 * s.dpr * s.dpr)),
      ),
    );
    const stars: Star[] = [];
    for (let i = 0; i < count; i++) {
      stars.push({
        x: rand(0, canvas.width),
        y: rand(0, canvas.height),
        r: rand(1.0, 2.5) * s.dpr, // Increased size
        tw: rand(0.002, 0.012),
        hue: rand(0, 360),
      });
    }
    s.stars = stars;
    s.inited = true;
  }, []);

  useCanvasResize(
    wrapperRef,
    canvasRef,
    useCallback(
      (size) => {
        const s = stateRef.current;
        s.dpr = size.dpr;
        const canvas = canvasRef.current;
        if (!canvas) return;
        initStars(canvas);
      },
      [initStars],
    ),
  );

  const spawnSparks = useCallback(
    (canvas: HTMLCanvasElement, energy: number, high01: number) => {
      const s = stateRef.current;
      const count = Math.floor(lerp(0, 10, clamp01(high01 * 1.1)));
      if (count <= 0) return;
      s.hue = (s.hue + 0.6) % 360;

      let spawned = 0;
      for (let i = 0; i < s.sparks.length; i++) {
        if (spawned >= count) break;
        const sp = s.sparks[i];
        if (!sp.active) {
          const maxLife = Math.floor(lerp(14, 40, rand(0, 1)));
          const speed = lerp(0.9, 3.6, clamp01(energy * 1.3)) * s.dpr;
          const a = rand(0, Math.PI * 2);
          sp.x = rand(canvas.width * 0.15, canvas.width * 0.85);
          sp.y = rand(canvas.height * 0.15, canvas.height * 0.85);
          sp.vx = Math.cos(a) * speed;
          sp.vy = Math.sin(a) * speed;
          sp.life = maxLife;
          sp.maxLife = maxLife;
          sp.hue = (s.hue + rand(-60, 60)) % 360;
          sp.active = true;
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

        const s = stateRef.current;
        if (!s.inited) initStars(canvas);
        s.t += 1;
        s.hue = (s.hue + 0.25) % 360;

        const len = voiceHigh.length;
        const energy = energy01(avgRange(voiceHigh, 0, len));
        const high = avgRange(voiceHigh, Math.min(256, len), len);
        const high01 = energy01(high);

        // Always clear with fade for trails
        ctx.save();
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillStyle = `rgba(0, 0, 0, ${lerp(0.2, 0.1, clamp01(energy * 1.1))})`;
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        // Draw stars (Always visible)
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < s.stars.length; i++) {
          const st = s.stars[i];
          const tw =
            0.5 + 0.5 * Math.sin(s.t * 0.6 * (st.tw * 1000) + st.x * 0.01);
          // Significantly increased alpha
          const alpha = lerp(0.3, 0.8, tw) * lerp(0.8, 1, energy);
          const color = `hsla(${(st.hue + s.hue) % 360}, 100%, 75%, ${alpha})`;

          if (energy > 0.4) {
            ctx.shadowBlur = lerp(0, 8, tw) * s.dpr;
            ctx.shadowColor = color;
          } else {
            ctx.shadowBlur = 0;
          }
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
          ctx.fill();
        }

        // Only spawn if there is audio
        if (energy > 0.01) {
          spawnSparks(canvas, energy, high01);
        }

        // Update and draw sparks
        for (let i = 0; i < s.sparks.length; i++) {
          const sp = s.sparks[i];
          if (!sp.active) continue;

          sp.life -= 1;
          if (sp.life <= 0) {
            sp.active = false;
            continue;
          }
          const a = clamp01(sp.life / sp.maxLife);
          sp.x += sp.vx;
          sp.y += sp.vy;
          sp.vx *= 0.985;
          sp.vy *= 0.985;

          // Increased alpha for sparks
          const alpha = lerp(0.2, 0.8, a) * lerp(0.6, 1, high01);
          const color = `hsla(${sp.hue}, 100%, 65%, ${alpha})`;

          if (energy > 0.4) {
            ctx.shadowBlur = lerp(10, 22, a) * s.dpr;
            ctx.shadowColor = color;
          } else {
            ctx.shadowBlur = 0;
          }
          ctx.strokeStyle = color;
          ctx.lineWidth = Math.max(1.5 * s.dpr, lerp(1.5, 3.0, high01) * s.dpr); // Thicker lines
          ctx.beginPath();
          ctx.moveTo(sp.x, sp.y);
          ctx.lineTo(sp.x - sp.vx * 2, sp.y - sp.vy * 2);
          ctx.stroke();
        }

        ctx.restore();
      },
      [initStars, spawnSparks],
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
