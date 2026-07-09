import React, { useCallback, useRef } from 'react';
import { useAudioFrequencyLoop } from '../hooks/useAudioFrequencyLoop';
import { useCanvasResize } from '../hooks/useCanvasResize';
import { Canvas, CanvasWrapper } from '../styles';
import { avgRange, clamp01, energy01, lerp, rand } from '../utils/audio';
import { CommonProps } from '../consts/types';

// Simulation resolution (Lower resolution = larger ripples, seemingly slower relative motion)
const SIM_RESOLUTION = 128;
const UPDATE_INTERVAL_MS = 1000 / 30;
const BEAT_INTERVAL_SCALE = 2;

class RippleSim {
  cols: number = 0;
  rows: number = 0;
  buffer1: Float32Array; // Current State
  buffer2: Float32Array; // Previous State
  damping: number;
  auxCanvas: HTMLCanvasElement;
  auxCtx: CanvasRenderingContext2D;
  imageData: ImageData | null = null;

  constructor(damping = 0.995) {
    this.damping = damping;
    this.buffer1 = new Float32Array(0);
    this.buffer2 = new Float32Array(0);
    this.auxCanvas = document.createElement('canvas');
    const ctx = this.auxCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Could not create aux context');
    this.auxCtx = ctx;
  }

  resize(w: number, h: number) {
    const aspect = w / h;
    if (aspect > 1) {
      this.cols = SIM_RESOLUTION;
      this.rows = Math.floor(SIM_RESOLUTION / aspect);
    } else {
      this.rows = SIM_RESOLUTION;
      this.cols = Math.floor(SIM_RESOLUTION * aspect);
    }

    this.buffer1 = new Float32Array(this.cols * this.rows);
    this.buffer2 = new Float32Array(this.cols * this.rows);
    this.auxCanvas.width = this.cols;
    this.auxCanvas.height = this.rows;
    this.imageData = this.auxCtx.createImageData(this.cols, this.rows);
  }

  drop(x: number, y: number, radius: number, strength: number) {
    const cx = Math.floor(x * this.cols);
    const cy = Math.floor(y * this.rows);
    const r = Math.floor(radius * this.cols);

    const r2 = r * r;

    for (let j = cy - r; j <= cy + r; j++) {
      for (let i = cx - r; i <= cx + r; i++) {
        if (i >= 0 && i < this.cols && j >= 0 && j < this.rows) {
          const dx = i - cx;
          const dy = j - cy;
          const d2 = dx * dx + dy * dy;
          if (d2 <= r2) {
            const val = strength * (1 - d2 / r2);
            this.buffer2[j * this.cols + i] -= val * 500;
          }
        }
      }
    }
  }

  update() {
    const { cols, rows, damping } = this;
    const temp = this.buffer2;
    this.buffer2 = this.buffer1;
    this.buffer1 = temp;

    for (let i = 1; i < cols - 1; i++) {
      for (let j = 1; j < rows - 1; j++) {
        const idx = j * cols + i;
        const val =
          (this.buffer1[idx - 1] +
            this.buffer1[idx + 1] +
            this.buffer1[idx - cols] +
            this.buffer1[idx + cols]) /
            2 -
          this.buffer2[idx];

        this.buffer2[idx] = val * damping;
      }
    }
  }

  draw(ctx: CanvasRenderingContext2D, targetW: number, targetH: number) {
    const { cols, rows, imageData } = this;
    if (!imageData) return;

    const data = imageData.data;
    const buffer = this.buffer2;

    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const idx = j * cols + i;

        const xPrev = i > 0 ? buffer[idx - 1] : 0;
        const xNext = i < cols - 1 ? buffer[idx + 1] : 0;
        const yPrev = j > 0 ? buffer[idx - cols] : 0;
        const yNext = j < rows - 1 ? buffer[idx + cols] : 0;

        const xGrad = xNext - xPrev;
        const yGrad = yNext - yPrev;

        let shade = xGrad - yGrad;
        shade = shade * 0.02;

        const pixelIdx = idx * 4;

        if (shade > 0.05) {
          data[pixelIdx] = 255;
          data[pixelIdx + 1] = 255;
          data[pixelIdx + 2] = 255;
          data[pixelIdx + 3] = Math.min(200, shade * 120);
        } else if (shade < -0.05) {
          data[pixelIdx] = 0;
          data[pixelIdx + 1] = 0;
          data[pixelIdx + 2] = 0;
          data[pixelIdx + 3] = Math.min(150, -shade * 120);
        } else {
          data[pixelIdx + 3] = 0;
        }
      }
    }

    this.auxCtx.putImageData(imageData, 0, 0);

    ctx.clearRect(0, 0, targetW, targetH);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha = 0.6;
    ctx.drawImage(this.auxCanvas, 0, 0, cols, rows, 0, 0, targetW, targetH);
    ctx.restore();
  }
}

export const AudioVisualization2d5 = ({ className, style }: CommonProps) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const stateRef = useRef({
    sim: new RippleSim(0.992),
    bassSmooth: 0,
    lastBeatMs: 0,
    lastUpdateMs: 0,
    width: 0,
    height: 0,
  });

  useCanvasResize(
    wrapperRef,
    canvasRef,
    useCallback((size) => {
      stateRef.current.width = size.width;
      stateRef.current.height = size.height;
      stateRef.current.sim.resize(size.width, size.height);
    }, []),
  );

  useAudioFrequencyLoop(
    useCallback((voiceHigh) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const s = stateRef.current;
      const energy = energy01(avgRange(voiceHigh, 0, voiceHigh.length));

      const bassEnd = Math.min(64, voiceHigh.length);
      const bass = avgRange(voiceHigh, 0, bassEnd);
      s.bassSmooth = lerp(s.bassSmooth, bass, 0.12);

      const threshold = s.bassSmooth * 1.3 + 12;
      const nowMs = performance.now();

      const isBeat =
        bass > threshold && nowMs - s.lastBeatMs > 120 * BEAT_INTERVAL_SCALE;
      const isFallback =
        energy > 0.15 && nowMs - s.lastBeatMs > 600 * BEAT_INTERVAL_SCALE;

      if ((isBeat || isFallback) && energy > 0.05) {
        let strength01 = 0;
        if (isBeat) {
          strength01 = clamp01((bass - threshold) / 100);
        } else {
          strength01 = clamp01(energy * 0.5);
        }

        // Drop ripple
        const x = rand(0.1, 0.9);
        const y = rand(0.1, 0.9);
        // Slightly larger ripples for bass hits
        const radius = lerp(0.01, 0.06, strength01); // Smaller radius
        const strength = lerp(0.5, 2.0, strength01); // Reduced strength

        s.sim.drop(x, y, radius, strength);
        s.lastBeatMs = nowMs;
      }

      // Always update and draw
      if (nowMs - s.lastUpdateMs >= UPDATE_INTERVAL_MS) {
        s.sim.update();
        s.lastUpdateMs = nowMs;
      }
      s.sim.draw(ctx, s.width, s.height);
    }, []),
  );

  return (
    <CanvasWrapper ref={wrapperRef} className={className} style={style}>
      <Canvas ref={canvasRef} />
    </CanvasWrapper>
  );
};
