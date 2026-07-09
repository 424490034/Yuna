import React, { useCallback, useEffect, useRef } from 'react';
import { useAudioFrequencyLoop } from '../hooks/useAudioFrequencyLoop';
import { useCanvasResize } from '../hooks/useCanvasResize';
import { Canvas, CanvasWrapper } from '../styles';
import { avgRange, clamp01, energy01, lerp, rand } from '../utils/audio';
import { CommonProps } from '../consts/types';
import qipaoSrc from '../../../../../assets/audio-visualization/qipao.png';

const MAX_BUBBLES = 100;

class Bubble {
  x = 0;
  y = 0;
  r = 0;
  maxR = 0;
  wind = 0;
  buoyant = 0;
  skew = 0;
  maxSkew = 0;
  skewSpeed = 0;
  active = false;
  alpha = 0;

  spawn(w: number, h: number, dpr: number, energy: number) {
    this.x = rand(0, w);
    this.y = h + rand(0, 50); // Start below or at bottom
    this.r = 1;
    this.maxR = rand(20, 60) * dpr * (1 + energy); // Energy affects max size
    this.wind = rand(-0.5, 0.5) * dpr;
    this.buoyant = rand(1, 3) * dpr * (1 + energy * 2); // Energy affects speed
    this.skew = rand(30, 110);
    this.maxSkew = rand(30, 110);
    this.skewSpeed = rand(-0.5, 1.2);
    this.alpha = 0;
    this.active = true;
  }

  update(w: number) {
    if (!this.active) return;

    // Movement
    this.x -= this.wind + this.skewSpeed;

    // Skew logic from reference
    if (this.skew <= 0) {
      this.skew = this.maxSkew;
      this.skewSpeed *= -1;
    } else {
      this.skew -= rand(0, 5);
    }

    this.y -= this.buoyant;

    // Growth
    if (this.r < this.maxR) {
      this.r += 0.5;
    }

    // Fade in
    if (this.alpha < 1) {
      this.alpha += 0.05;
    }

    // Bounds check
    if (this.y < -100 || this.x < -100 || this.x > w + 100) {
      this.active = false;
    }
  }
}

export const AudioVisualization2d20 = ({ className, style }: CommonProps) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const stateRef = useRef({
    dpr: window.devicePixelRatio || 1,
    bubbles: [] as Bubble[],
    img: new Image(),
    imgLoaded: false,
    lastSpawnMs: 0,
  });

  useEffect(() => {
    stateRef.current.img.src = qipaoSrc;
    stateRef.current.img.onload = () => {
      stateRef.current.imgLoaded = true;
    };
  }, []);

  if (stateRef.current.bubbles.length === 0) {
    for (let i = 0; i < MAX_BUBBLES; i++) {
      stateRef.current.bubbles.push(new Bubble());
    }
  }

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
      if (!s.imgLoaded) return;

      const w = canvas.width;
      const h = canvas.height;
      const energy = energy01(avgRange(voiceHigh, 0, voiceHigh.length));
      const nowMs = performance.now();

      // Clear
      ctx.clearRect(0, 0, w, h);

      // Spawn logic
      // Base spawn rate + energy boost
      // Only spawn if energy is significant enough to avoid clutter when silent
      if (energy > 0.05) {
        const spawnInterval = lerp(800, 30, clamp01(energy * 2));
        if (nowMs - s.lastSpawnMs > spawnInterval) {
          const bubble = s.bubbles.find((b) => !b.active);
          if (bubble) {
            bubble.spawn(w, h, s.dpr, energy);
            s.lastSpawnMs = nowMs;
          }
        }
      }

      // Update and Draw
      for (const bubble of s.bubbles) {
        if (bubble.active) {
          bubble.update(w);
          if (bubble.active) {
            ctx.globalAlpha = bubble.alpha;
            // Draw centered
            ctx.drawImage(
              s.img,
              bubble.x - bubble.r / 2,
              bubble.y - bubble.r / 2,
              bubble.r,
              bubble.r,
            );
          }
        }
      }
      ctx.globalAlpha = 1.0;
    }, []),
  );

  return (
    <CanvasWrapper ref={wrapperRef} className={className} style={style}>
      <Canvas ref={canvasRef} />
    </CanvasWrapper>
  );
};
