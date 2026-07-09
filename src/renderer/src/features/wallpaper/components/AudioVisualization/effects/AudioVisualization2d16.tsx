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
import './AudioVisualization2d16.css';

import initBgcSrc from '../../../../../assets/audio-visualization/main_bgc.png';
import discBackgroundSrc from '../../../../../assets/audio-visualization/ic_disc_blackground.png';
import discSrc from '../../../../../assets/audio-visualization/ic_disc.png';
import { useDesktopWallpaperDetail } from '../../../../videoDesktop/apis/list';
import { useWallpaperMediaConfigContext } from '../../../providers/useWallpaperMediaConfig';

type Props = CommonProps & {
  coverSrc?: string;
};

const ACTIVE_HOLD_MS = 450;

export const AudioVisualization2d16 = ({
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
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const coverRef = useRef<HTMLDivElement>(null);

  const stateRef = useRef({
    dpr: window.devicePixelRatio || 1,
    hue: 0,
    coverRadius: 100,
    dots: [] as number[],
    dotDropSpeed: 2,
    rotation: 0,
    lastSoundMs: 0,
    playing: false,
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
      stateRef.current.dotDropSpeed = 1.5 * size.dpr;

      const cssW = size.width / size.dpr;
      const cssH = size.height / size.dpr;
      const minDim = Math.min(cssW, cssH);

      // Calculate cover size (about 40% of the smallest dimension)
      const coverSize = Math.max(120, minDim * 0.4);
      stateRef.current.coverRadius = (coverSize / 2) * size.dpr;

      wrapperEl.style.setProperty('--cover-size', `${coverSize}px`);
    }, []),
  );

  useAudioFrequencyLoop(
    useCallback(
      (voiceHigh) => {
        const canvas = canvasRef.current;
        const coverEl = coverRef.current;
        if (!canvas || !coverEl) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const s = stateRef.current;
        const width = canvas.width;
        const height = canvas.height;
        const cx = width / 2;
        const cy = height / 2;

        // Clear canvas
        ctx.clearRect(0, 0, width, height);

        // Update hue
        s.hue = (s.hue + 0.5) % 360;

        // Analyze audio
        const len = voiceHigh.length;
        const bassEnergy = energy01(
          avgRange(voiceHigh, 0, Math.floor(len * 0.1)),
        );

        const nowMs = performance.now();
        if (bassEnergy > 0.02) {
          s.lastSoundMs = nowMs;
        }
        const hasRecentSound = nowMs - s.lastSoundMs < ACTIVE_HOLD_MS;
        setPlaying(hasRecentSound);

        // Update Rotation
        // Base rotation speed + bass boost (Slowed down significantly)
        // Accumulate rotation indefinitely to avoid backward snapping when resetting to 0
        s.rotation += 0.05 + bassEnergy * 0.2;

        // Scale cover based on bass
        const scale = 1 + bassEnergy * 0.15;
        coverEl.style.transform = `scale(${scale}) rotate(${s.rotation}deg)`;

        // Convert rotation to radians for canvas drawing
        const rotationRad = (s.rotation * Math.PI) / 180;

        // Draw Spectrum
        const radius = s.coverRadius + 20 * s.dpr; // Start slightly outside cover
        const bars = 180; // Number of bars
        const step = Math.floor(len / bars);
        const maxBarHeight = Math.min(width, height) * 0.12; // Reduced max height

        // Initialize dots if needed
        if (s.dots.length !== bars) {
          s.dots = new Array(bars).fill(0);
        }

        ctx.lineWidth = 8 * s.dpr;
        ctx.lineCap = 'round';

        for (let i = 0; i < bars; i++) {
          const dataIndex = i * step;
          const value = voiceHigh[dataIndex] || 0;
          const percent = value / 255;
          const barHeight = Math.max(
            8 * s.dpr,
            percent * maxBarHeight * (1 + bassEnergy),
          );

          // Update Dot Position
          let dotH = s.dots[i] - s.dotDropSpeed;
          // If bar pushes dot up
          if (barHeight > dotH) {
            dotH = barHeight;
          }
          // Clamp
          if (dotH < 8 * s.dpr) dotH = 8 * s.dpr;
          s.dots[i] = dotH;

          const angle = (i / bars) * Math.PI * 2 - Math.PI / 2 + rotationRad;

          // --- Draw Bar ---
          // Start point
          const sx = cx + Math.cos(angle) * radius;
          const sy = cy + Math.sin(angle) * radius;

          // End point
          const ex = cx + Math.cos(angle) * (radius + barHeight);
          const ey = cy + Math.sin(angle) * (radius + barHeight);

          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(ex, ey);

          const hue = (s.hue + (i / bars) * 180) % 360;
          ctx.strokeStyle = `hsl(${hue}, 80%, 60%)`;
          ctx.stroke();

          // --- Draw Dot ---
          // Dot sits slightly above the current dotH
          if (dotH > 8 * s.dpr || barHeight > 8 * s.dpr) {
            const dotDist = radius + dotH + 6 * s.dpr;
            const dx = cx + Math.cos(angle) * dotDist;
            const dy = cy + Math.sin(angle) * dotDist;

            ctx.beginPath();
            ctx.fillStyle = `hsl(${hue}, 100%, 85%)`;
            // Draw a small circle for the dot
            ctx.arc(dx, dy, 4 * s.dpr, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      },
      [setPlaying],
    ),
  );

  const stageClassName = useMemo(() => {
    const classNames = ['CircularSpectrum16'];
    if (className) classNames.push(className);
    return classNames.join(' ');
  }, [className]);

  return (
    <CanvasWrapper ref={wrapperRef} className={stageClassName} style={style}>
      <Canvas ref={canvasRef} />
      <div className="DiscArea">
        <div
          className={`CoverContainer ${isPlaying ? 'playing' : ''}`}
          ref={coverRef}
        >
          <img className="DiscBg" src={discBackgroundSrc} alt="" />
          <div className="RippleEffect" />
          <img className="DiscImg" src={discSrc} alt="" />
          <div className="CoverRing">
            <img src={coverSrc} alt="cover" />
          </div>
        </div>
      </div>
    </CanvasWrapper>
  );
};
