import React, { useCallback, useEffect, useRef } from 'react';
import type { CommonProps } from '../../consts/types';
import { useAudioFrequencyLoop } from '../../hooks/useAudioFrequencyLoop';
import { useCanvasResize } from '../../hooks/useCanvasResize';
import { Canvas, CanvasWrapper } from '../../styles';
import { avgRange, clamp01, energy01, lerp } from '../../utils/audio';
import { applySpeakerTransform, drawSpeaker } from './drawSpeaker';

type RenderState = {
  dpr: number;
  t: number;
  lastSignalMs: number;
  bassSmooth: number;
  midSmooth: number;
  trebleSmooth: number;
  rotationDeg: number;
  lastFrameMs: number;
  lastBeatMs: number;
  ripplesLeft: Array<{ ageMs: number; seed: number }>;
  ripplesRight: Array<{ ageMs: number; seed: number }>;
};

type Props = CommonProps & {
  tiltDeg?: number;
};

export const AudioVisualization2d6 = ({
  className,
  style,
  tiltDeg = 45,
}: Props) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const stateRef = useRef<RenderState>({
    dpr: Math.min(window.devicePixelRatio || 1, 1.5),
    t: 0,
    lastSignalMs: Date.now(),
    bassSmooth: 0,
    midSmooth: 0,
    trebleSmooth: 0,
    rotationDeg: 0,
    lastFrameMs: performance.now(),
    lastBeatMs: 0,
    ripplesLeft: [],
    ripplesRight: [],
  });

  useCanvasResize(
    wrapperRef,
    canvasRef,
    useCallback((size) => {
      stateRef.current.dpr = Math.min(size.dpr, 1.5);
    }, []),
  );

  useAudioFrequencyLoop(
    useCallback(
      (voiceHigh) => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const s = stateRef.current;
        const nowPerf = performance.now();
        const dtMs = Math.max(0, Math.min(64, nowPerf - s.lastFrameMs));
        s.lastFrameMs = nowPerf;
        const len = voiceHigh.length;
        const energy = energy01(avgRange(voiceHigh, 0, len));
        const now = Date.now();

        if (energy > 0.01) s.lastSignalMs = now;
        if (now - s.lastSignalMs > 3000) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          return;
        }

        const bass = energy01(avgRange(voiceHigh, 0, Math.min(64, len)));
        const mid = energy01(
          avgRange(voiceHigh, Math.min(64, len), Math.min(256, len)),
        );
        const treble = energy01(avgRange(voiceHigh, Math.min(256, len), len));

        s.bassSmooth = lerp(s.bassSmooth, bass, 0.12);
        s.midSmooth = lerp(s.midSmooth, mid, 0.1);
        s.trebleSmooth = lerp(s.trebleSmooth, treble, 0.08);

        s.t += 1;

        const w = canvas.width;
        const h = canvas.height;

        const fade = clamp01((3000 - (now - s.lastSignalMs)) / 600);
        const alpha = energy > 0.01 ? 1 : 0.35;

        ctx.globalCompositeOperation = 'source-over';
        ctx.clearRect(0, 0, w, h);
        ctx.globalAlpha = alpha * (0.2 + 0.8 * fade);

        const baseR = Math.min(w, h) * 0.18;
        const padding = Math.max(24 * s.dpr, baseR * 0.35);
        const cxL = baseR + padding;
        const cxR = w - baseR - padding;
        const bottomMargin = 150 * s.dpr;
        const cy = Math.max(baseR + padding, h - baseR - bottomMargin);

        const rotationDegPerSec =
          6 + 24 * s.bassSmooth + 10 * s.trebleSmooth + 6 * s.midSmooth;
        s.rotationDeg += (rotationDegPerSec * dtMs) / 1000;

        const beatThreshold = 0.38;
        const beatCooldownMs = 180;
        const isBeat =
          s.bassSmooth > beatThreshold &&
          nowPerf - s.lastBeatMs > beatCooldownMs;
        if (isBeat) {
          s.lastBeatMs = nowPerf;
          s.ripplesLeft.push({ ageMs: 0, seed: nowPerf });
          s.ripplesRight.push({ ageMs: 0, seed: nowPerf + 7.13 });
          while (s.ripplesLeft.length > 2) s.ripplesLeft.shift();
          while (s.ripplesRight.length > 2) s.ripplesRight.shift();
        }

        const drawRingSpectrum = (
          cx: number,
          cy: number,
          radius: number,
          side: 'left' | 'right',
          rippleList: Array<{ ageMs: number; seed: number }>,
        ) => {
          const ringRadius = radius * 1.04;
          const bars = 120;
          const step = Math.max(1, Math.floor(len / bars));
          const maxBar = radius * 0.42;
          const rotationRad =
            ((s.rotationDeg + (side === 'left' ? 0 : 180)) * Math.PI) / 180;

          ctx.save();
          ctx.translate(cx, cy);
          applySpeakerTransform(ctx, side, tiltDeg);
          ctx.rotate(rotationRad);
          ctx.globalCompositeOperation = 'lighter';

          ctx.lineCap = 'round';
          ctx.lineWidth = 9 * s.dpr;
          for (let i = 0; i < bars; i++) {
            const dataIndex = i * step;
            const value = voiceHigh[dataIndex] ?? 0;
            const p = value / 255;
            const barH = Math.max(
              6 * s.dpr,
              p * maxBar * (0.8 + 1.2 * s.midSmooth),
            );
            const angle = (i / bars) * Math.PI * 2 - Math.PI / 2;

            const sx = Math.cos(angle) * ringRadius;
            const sy = Math.sin(angle) * ringRadius;
            const ex = Math.cos(angle) * (ringRadius + barH);
            const ey = Math.sin(angle) * (ringRadius + barH);

            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(ex, ey);

            const hueBase = side === 'left' ? 190 : 210;
            const hue = (hueBase + (i / bars) * 180 + s.t * 0.3) % 360;
            const a = 0.3 + 0.7 * clamp01(energy * 1.15);
            ctx.strokeStyle = `hsla(${hue}, 95%, 70%, ${a})`;
            ctx.stroke();

            if (barH > 10 * s.dpr) {
              const dotDist = ringRadius + barH + 8 * s.dpr;
              const dx = Math.cos(angle) * dotDist;
              const dy = Math.sin(angle) * dotDist;
              ctx.beginPath();
              ctx.fillStyle = `hsla(${hue}, 100%, 85%, ${Math.min(1, a + 0.15)})`;
              ctx.arc(dx, dy, 4.5 * s.dpr, 0, Math.PI * 2);
              ctx.fill();
            }
          }

          const nextRipples: Array<{ ageMs: number; seed: number }> = [];
          for (const r of rippleList) {
            const ageMs = r.ageMs + dtMs;
            const lifeMs = 1800;
            if (ageMs < lifeMs) {
              nextRipples.push({ ageMs, seed: r.seed });
              const t01 = ageMs / lifeMs;
              const jitter =
                Math.sin(r.seed * 0.001 + ageMs * 0.006) * radius * 0.015;
              const rr = ringRadius + radius * (0.2 + 0.9 * t01) + jitter;
              const a = (1 - t01) * (0.08 + 0.18 * s.bassSmooth);
              ctx.lineWidth = (1.6 + 1.8 * (1 - t01)) * s.dpr;
              ctx.strokeStyle = `rgba(255,255,255,${a})`;
              ctx.beginPath();
              ctx.arc(0, 0, rr, 0, Math.PI * 2);
              ctx.stroke();
            }
          }
          ctx.restore();

          return nextRipples;
        };

        s.ripplesLeft = drawRingSpectrum(cxL, cy, baseR, 'left', s.ripplesLeft);
        s.ripplesRight = drawRingSpectrum(
          cxR,
          cy,
          baseR,
          'right',
          s.ripplesRight,
        );

        drawSpeaker({
          ctx,
          cx: cxL,
          cy,
          radius: baseR,
          dpr: s.dpr,
          energy01: energy,
          bass01: s.bassSmooth,
          mid01: s.midSmooth,
          treble01: s.trebleSmooth,
          time: s.t,
          side: 'left',
          tiltDeg,
        });

        drawSpeaker({
          ctx,
          cx: cxR,
          cy,
          radius: baseR,
          dpr: s.dpr,
          energy01: energy,
          bass01: s.bassSmooth,
          mid01: s.midSmooth,
          treble01: s.trebleSmooth,
          time: s.t + 120,
          side: 'right',
          tiltDeg,
        });

        if (energy <= 0.01) {
          ctx.globalAlpha = 0.12;
          ctx.lineWidth = 1.5 * s.dpr;
          ctx.strokeStyle = 'rgba(255,255,255,0.16)';
          ctx.beginPath();
          ctx.moveTo(w * 0.18, h * 0.85);
          ctx.lineTo(w * 0.82, h * 0.85);
          ctx.stroke();
        }
      },
      [tiltDeg],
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
