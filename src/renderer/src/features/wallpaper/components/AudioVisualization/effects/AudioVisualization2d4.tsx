import React, { useCallback, useRef } from 'react';
import { useAudioFrequencyLoop } from '../hooks/useAudioFrequencyLoop';
import { useCanvasResize } from '../hooks/useCanvasResize';
import { Canvas, CanvasWrapper } from '../styles';
import { avgRange, clamp01, energy01, lerp, rand } from '../utils/audio';
import { CommonProps } from '../consts/types';

// Simulation resolution (Lower resolution = larger ripples, seemingly slower relative motion)
const SIM_RESOLUTION = 128;
const UPDATE_INTERVAL_MS = 1000 / 30;
const SPAWN_INTERVAL_SCALE = 2;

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
    // x, y are in 0..1 range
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
            // Add to Previous buffer to affect Next calculation
            this.buffer2[j * this.cols + i] -= val * 500;
          }
        }
      }
    }
  }

  update() {
    const { cols, rows, damping } = this;

    // Swap buffers
    const temp = this.buffer2;
    this.buffer2 = this.buffer1;
    this.buffer1 = temp;

    // buffer1 is now Previous, buffer2 is Current (target)
    // Algorithm: buffer2[i] = (buffer1[neighbors]) / 2 - buffer2[i]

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

        // Calculate gradient for shading
        const xPrev = i > 0 ? buffer[idx - 1] : 0;
        const xNext = i < cols - 1 ? buffer[idx + 1] : 0;
        const yPrev = j > 0 ? buffer[idx - cols] : 0;
        const yNext = j < rows - 1 ? buffer[idx + cols] : 0;

        const xGrad = xNext - xPrev;
        const yGrad = yNext - yPrev;

        // Shading based on gradient (simulating refraction/reflection)
        let shade = xGrad - yGrad;

        // Reduced sensitivity for smoother, lighter look
        shade = shade * 0.02;

        const pixelIdx = idx * 4;

        // Base alpha threshold to keep it clean
        // Reduced alpha multipliers for transparency
        if (shade > 0.05) {
          data[pixelIdx] = 255;
          data[pixelIdx + 1] = 255;
          data[pixelIdx + 2] = 255;
          data[pixelIdx + 3] = Math.min(200, shade * 120); // Cap alpha at 200/255
        } else if (shade < -0.05) {
          data[pixelIdx] = 0;
          data[pixelIdx + 1] = 0;
          data[pixelIdx + 2] = 0;
          data[pixelIdx + 3] = Math.min(150, -shade * 120); // Lighter shadows
        } else {
          data[pixelIdx + 3] = 0;
        }
      }
    }

    this.auxCtx.putImageData(imageData, 0, 0);

    ctx.clearRect(0, 0, targetW, targetH);
    ctx.save();
    ctx.imageSmoothingEnabled = true; // Smooth upscaling
    ctx.globalAlpha = 0.6; // Overall lower opacity
    ctx.drawImage(this.auxCanvas, 0, 0, cols, rows, 0, 0, targetW, targetH);
    ctx.restore();
  }
}

export const AudioVisualization2d4 = ({ className, style }: CommonProps) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const stateRef = useRef({
    sim: new RippleSim(0.992), // Higher damping for longer, slower decay
    lastSpawnMs: 0,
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
      const nowMs = performance.now();

      // Drop logic
      if (energy > 0.05) {
        // Slower intervals
        const interval =
          lerp(600, 100, clamp01(energy * 1.5)) * SPAWN_INTERVAL_SCALE;

        if (nowMs - s.lastSpawnMs > interval) {
          // Random position
          const x = rand(0.1, 0.9);
          const y = rand(0.1, 0.9);
          // Radius and strength based on energy
          const radius = lerp(0.01, 0.04, energy); // Smaller radius relative to new grid
          const strength = lerp(0.2, 1.0, energy); // Reduced strength

          s.sim.drop(x, y, radius, strength);
          s.lastSpawnMs = nowMs;
        }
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
