import React, {
  useCallback,
  useMemo,
  useRef,
  useEffect,
  useState,
} from 'react';
import type { CommonProps } from '../consts/types';
import { useAudioFrequencyLoop } from '../hooks/useAudioFrequencyLoop';
import { useCanvasResize } from '../hooks/useCanvasResize';
import { avgRange, energy01 } from '../utils/audio';
import { Canvas, CanvasWrapper } from '../styles';
import './AudioVisualization2d17.css';

import initBgcSrc from '../../../../../assets/audio-visualization/main_bgc.png';
import { useDesktopWallpaperDetail } from '../../../../videoDesktop/apis/list';
import { useWallpaperMediaConfigContext } from '../../../providers/useWallpaperMediaConfig';

type Props = CommonProps & {
  coverSrc?: string;
};

const ACTIVE_HOLD_MS = 450;

export const AudioVisualization2d17 = ({
  className,
  style,
  coverSrc: propCoverSrc,
}: Props) => {
  const { wallpaperId, control, refreshControl, wallpaperDataRef } =
    useWallpaperMediaConfigContext();

  const [{ data: wallpaperInfo }, getWallpaperInfo] =
    useDesktopWallpaperDetail();

  useEffect(() => {
    if (!propCoverSrc) {
      refreshControl();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propCoverSrc]);

  useEffect(() => {
    if (propCoverSrc) return;
    if (control) {
      const assignWallpaperId =
        wallpaperDataRef.current?.id ??
        control?.wallpaperAssignPlay?.[wallpaperId]?.playId ??
        control.playId;
      if (assignWallpaperId !== undefined) {
        getWallpaperInfo({ data: { id: assignWallpaperId } });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [control, wallpaperId, propCoverSrc, wallpaperDataRef.current?.id]);

  const coverSrc = useMemo(() => {
    if (propCoverSrc) return propCoverSrc;
    if (wallpaperInfo?.imagePath) return wallpaperInfo.imagePath;
    return initBgcSrc;
  }, [propCoverSrc, wallpaperInfo]);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isGlitching, setIsGlitching] = useState(false);

  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const coverRef = useRef<HTMLDivElement>(null);
  const coverImgRef = useRef<HTMLImageElement>(null);

  const stateRef = useRef({
    dpr: window.devicePixelRatio || 1,
    innerRotation: 0,
    outerRotation: 0,
    coverRotation: 0,
    lastFrameMs: 0,
    lastSoundMs: 0,
    playing: false,
    coverRadius: 100,
    glitchTimer: 0,
    bassSmooth: 0,
    midSmooth: 0,
    bobPhase: 0,
    coverScale: 1,
    coverBounce: 0,
    // Cached gradients and dimensions
    bgGrad: null as CanvasGradient | null,
    decorGrad: null as CanvasGradient | null,
    cachedWidth: 0,
    cachedHeight: 0,
  });

  const setPlaying = useCallback((nextPlaying: boolean) => {
    const s = stateRef.current;
    if (s.playing !== nextPlaying) {
      s.playing = nextPlaying;
      setIsPlaying(nextPlaying);
    }
  }, []);

  useCanvasResize(
    wrapperRef,
    canvasRef,
    useCallback((size) => {
      const wrapperEl = wrapperRef.current;
      if (!wrapperEl) return;
      stateRef.current.dpr = size.dpr;

      const cssW = size.width / size.dpr;
      const cssH = size.height / size.dpr;
      const minDim = Math.min(cssW, cssH);

      // Cover size ~ 35% of min dimension
      const coverSize = Math.max(100, minDim * 0.35);
      stateRef.current.coverRadius = (coverSize / 2) * size.dpr;

      wrapperEl.style.setProperty('--cover-size', `${coverSize}px`);

      // Invalidate gradients on resize
      stateRef.current.bgGrad = null;
      stateRef.current.decorGrad = null;
    }, []),
  );

  useAudioFrequencyLoop(
    useCallback(
      (voiceHigh) => {
        const canvas = canvasRef.current;
        const coverEl = coverRef.current;
        const coverImgEl = coverImgRef.current;
        if (!canvas || !coverEl || !coverImgEl) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const s = stateRef.current;
        const width = canvas.width;
        const height = canvas.height;
        const cx = width / 2;
        const cy = height / 2;

        // Check if gradients need update
        const innerRadius = s.coverRadius + 15 * s.dpr;
        const outerRadius = s.coverRadius + 55 * s.dpr;

        if (
          !s.bgGrad ||
          !s.decorGrad ||
          s.cachedWidth !== width ||
          s.cachedHeight !== height
        ) {
          s.cachedWidth = width;
          s.cachedHeight = height;

          // Background Gradient
          const bgGrad = ctx.createRadialGradient(
            cx,
            cy,
            innerRadius * 0.4,
            cx,
            cy,
            outerRadius + 140 * s.dpr,
          );
          bgGrad.addColorStop(0, 'rgba(0, 243, 255, 0.06)');
          bgGrad.addColorStop(0.45, 'rgba(255, 0, 85, 0.04)');
          bgGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          s.bgGrad = bgGrad;

          // Decor Gradient
          const decorGrad = ctx.createLinearGradient(
            cx - outerRadius,
            cy - outerRadius,
            cx + outerRadius,
            cy + outerRadius,
          );
          decorGrad.addColorStop(0, 'rgba(0, 243, 255, 0.25)');
          decorGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.12)');
          decorGrad.addColorStop(1, 'rgba(255, 0, 85, 0.18)');
          s.decorGrad = decorGrad;
        }

        // --- Analysis ---
        const len = voiceHigh.length;
        // Bass range (0-10%)
        const bassEnergy = energy01(
          avgRange(voiceHigh, 0, Math.floor(len * 0.1)),
        );
        // Mid-High range (10-60%)
        const midHighEnergy = energy01(
          avgRange(voiceHigh, Math.floor(len * 0.1), Math.floor(len * 0.6)),
        );
        const totalEnergy = (bassEnergy + midHighEnergy) / 2;

        const nowMs = performance.now();
        const dtSec =
          s.lastFrameMs > 0
            ? Math.min(0.05, (nowMs - s.lastFrameMs) / 1000)
            : 1 / 60;
        s.lastFrameMs = nowMs;

        const smoothA = 1 - Math.exp(-dtSec * 14);
        s.bassSmooth += (bassEnergy - s.bassSmooth) * smoothA;
        s.midSmooth += (midHighEnergy - s.midSmooth) * smoothA;

        if (totalEnergy > 0.02) {
          s.lastSoundMs = nowMs;
        }
        const hasRecentSound = nowMs - s.lastSoundMs < ACTIVE_HOLD_MS;
        setPlaying(hasRecentSound);

        // --- Glitch Logic ---
        // Trigger glitch if energy is very high
        if (bassEnergy > 0.8 && Math.random() > 0.7) {
          s.glitchTimer = 5; // Glitch for 5 frames
          setIsGlitching(true);
        } else if (s.glitchTimer > 0) {
          s.glitchTimer--;
          if (s.glitchTimer <= 0) setIsGlitching(false);
        }

        ctx.clearRect(0, 0, width, height);

        // Update Rotations
        // Inner: Fast, based on mid-high
        // Outer: Slow, Counter-clockwise, based on bass
        // Optimization: Stop rotation if not playing
        if (s.playing) {
          s.innerRotation += (0.9 + s.midSmooth * 3.6) * dtSec;
          s.outerRotation -= (0.35 + s.bassSmooth * 1.2) * dtSec;
          s.coverRotation += (0.55 + s.midSmooth * 2.8) * dtSec;
        }

        // Apply Glitch Offset to Context
        ctx.save();
        if (s.glitchTimer > 0) {
          const offsetX = (Math.random() - 0.5) * 20 * s.dpr;
          const offsetY = (Math.random() - 0.5) * 20 * s.dpr;
          ctx.translate(offsetX, offsetY);
        }

        // Draw Background Gradient
        if (s.bgGrad) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.fillStyle = s.bgGrad;
          ctx.fillRect(0, 0, width, height);
          ctx.restore();
        }

        // --- Inner Ring (High Freq Data) ---
        const innerBars = 60;
        const innerStep = Math.max(1, Math.floor(len / innerBars));

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(s.innerRotation);
        ctx.globalCompositeOperation = 'lighter';
        ctx.shadowBlur = 14 * s.dpr;
        ctx.shadowColor = 'rgba(0, 243, 255, 0.55)';

        for (let i = 0; i < innerBars; i++) {
          const idx = i * innerStep;
          const value = idx >= 0 && idx < len ? voiceHigh[idx] : 0;
          const percent = value / 255;
          if (percent < 0.1) continue;

          const barHeight = percent * percent * 34 * s.dpr;
          const barWidth = (1.5 + percent * 1.8) * s.dpr;

          ctx.rotate((Math.PI * 2) / innerBars);

          // Optimization: Use fillRect instead of stroke
          ctx.fillStyle = `hsla(186, 100%, 70%, ${0.25 + percent * 0.75})`;
          ctx.fillRect(innerRadius, -barWidth / 2, barHeight, barWidth);
        }
        ctx.restore();

        // --- Outer Ring (Bass Data) ---
        const outerBars = 32;
        const outerStep = Math.max(1, Math.floor((len * 0.5) / outerBars));

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(s.outerRotation);
        ctx.globalCompositeOperation = 'lighter';
        ctx.shadowBlur = 18 * s.dpr;
        ctx.shadowColor = 'rgba(255, 0, 85, 0.5)';

        for (let i = 0; i < outerBars; i++) {
          const idx = i * outerStep;
          const value = idx >= 0 && idx < len ? voiceHigh[idx] : 0;
          const percent = value / 255;
          // Non-linear boost for visual impact
          const boost = percent * percent;

          const barHeight = 10 * s.dpr + boost * 66 * s.dpr;
          const barWidth = ((Math.PI * 2 * outerRadius) / outerBars) * 0.6;

          ctx.rotate((Math.PI * 2) / outerBars);

          ctx.fillStyle = `hsla(330, 100%, 62%, ${0.16 + boost * 0.84})`;

          // Draw block
          ctx.fillRect(outerRadius, -barWidth / 2, barHeight, barWidth);
        }
        ctx.restore();

        // --- Decor Rings ---
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';

        if (s.decorGrad) {
          ctx.beginPath();
          ctx.arc(cx, cy, innerRadius - 5 * s.dpr, 0, Math.PI * 2);
          ctx.strokeStyle = s.decorGrad;
          ctx.lineWidth = 1 * s.dpr;
          ctx.stroke();
        }

        ctx.beginPath();
        ctx.arc(cx, cy, outerRadius + 80 * s.dpr, 0, Math.PI * 2);
        ctx.setLineDash([10 * s.dpr, 20 * s.dpr]);
        ctx.lineDashOffset = (s.outerRotation * 180) / Math.PI;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
        ctx.lineWidth = 1 * s.dpr;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineDashOffset = 0;

        const dotAngle = s.coverRotation * 1.8;
        const dotR = outerRadius + 78 * s.dpr;
        const dotX = cx + Math.cos(dotAngle) * dotR;
        const dotY = cy + Math.sin(dotAngle) * dotR;
        ctx.beginPath();
        ctx.fillStyle = 'rgba(0, 243, 255, 0.55)';
        ctx.shadowBlur = 18 * s.dpr;
        ctx.shadowColor = 'rgba(0, 243, 255, 0.85)';
        ctx.arc(
          dotX,
          dotY,
          2.2 * s.dpr + s.midSmooth * 2.2 * s.dpr,
          0,
          Math.PI * 2,
        );
        ctx.fill();

        ctx.restore();

        ctx.restore(); // Restore glitch context

        s.bobPhase += (1.2 + s.midSmooth * 4) * dtSec;
        const targetScale = 1 + s.bassSmooth * 0.12 + s.midSmooth * 0.05;
        const targetBounce =
          -s.bassSmooth * 10 + Math.sin(s.bobPhase) * (1.5 + s.midSmooth * 2.5);

        const animA = 1 - Math.exp(-dtSec * 18);
        s.coverScale += (targetScale - s.coverScale) * animA;
        s.coverBounce += (targetBounce - s.coverBounce) * animA;

        coverEl.style.transform = `translate3d(0, ${s.coverBounce.toFixed(2)}px, 0) scale(${s.coverScale.toFixed(4)})`;
        coverImgEl.style.transform = `rotate(${((s.coverRotation * 180) / Math.PI).toFixed(2)}deg)`;
      },
      [setPlaying],
    ),
  );

  const stageClassName = useMemo(() => {
    const classNames = ['CyberDualOrbit'];
    if (className) classNames.push(className);
    if (isPlaying) classNames.push('playing');
    if (isGlitching) classNames.push('glitch');
    return classNames.join(' ');
  }, [className, isPlaying, isGlitching]);

  return (
    <CanvasWrapper ref={wrapperRef} className={stageClassName} style={style}>
      <Canvas ref={canvasRef} />
      <div className="HudOverlay" />
      <div className="CoverContainer" ref={coverRef}>
        <img ref={coverImgRef} src={coverSrc} alt="cover" />
      </div>
    </CanvasWrapper>
  );
};
