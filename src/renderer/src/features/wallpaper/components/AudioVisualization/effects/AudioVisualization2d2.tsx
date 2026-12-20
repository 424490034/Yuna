import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  useMemo,
} from 'react';
import { useAudioFrequencyLoop } from '../hooks/useAudioFrequencyLoop';
import { useCanvasResize } from '../hooks/useCanvasResize';
import { Canvas, CanvasWrapper } from '../styles';
import type { CommonProps } from '../consts/types';
import type { CanvasSize } from '../utils/canvas';
import { avgRange, energy01 } from '../utils/audio';
import {
  applyThemeColorVars,
  resolveThemeColor,
} from '../utils/themeColor';
import initBgcSrc from '../../../../../assets/audio-visualization/main_bgc.png';
import { useDesktopWallpaperDetail } from '../../../../videoDesktop/apis/list';
import { useWallpaperMediaConfigContext } from '../../../providers/useWallpaperMediaConfig';
import './AudioVisualization2d2.css';

type Props = CommonProps & {
  coverSrc?: string;
  themeColor?: string;
  themeGradientColor?: string;
};

const ACTIVE_HOLD_MS = 450;
const ACTIVE_FPS = 60;
const SILENT_FPS = 20;
const TAU = Math.PI * 2;

// info 环绕柱状图
export const AudioVisualization2d2 = ({
  className,
  style,
  coverSrc: propCoverSrc,
  themeColor,
  themeGradientColor,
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
    rate: 5,
    all: 360,
    du: 1,
    r: 100,
    w: 2 * (window.devicePixelRatio || 1),
    color: undefined as CanvasGradient | undefined,
    isEffectEnhance: true,
    // info 动画时间（秒）
    time: 0,
    dots: [] as number[],
    dotDropSpeed: 2,
    rotation: 0,
    lastSoundMs: 0,
    playing: false,
    lastRenderMs: 0,
    lastCoverTransform: '',
    ctx: null as CanvasRenderingContext2D | null,
    sinLut: [] as number[],
    cosLut: [] as number[],
    trigDu: 1,
  });

  const setPlaying = useCallback((nextPlaying: boolean) => {
    const s = stateRef.current;
    if (s.playing !== nextPlaying) {
      s.playing = nextPlaying;
      setIsPlaying(nextPlaying);
    }
  }, []);

  const setColor = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = stateRef.current.ctx ?? canvas.getContext('2d');
    if (!ctx) return;
    const s = stateRef.current;
    const c0 = resolveThemeColor(themeColor, s.time, 0, themeGradientColor);
    const c1 = resolveThemeColor(themeColor, s.time, 180, themeGradientColor);
    const c2 = resolveThemeColor(themeColor, s.time, 90, themeGradientColor);
    const g = ctx.createLinearGradient(
      canvas.width / 2,
      canvas.height / 2 - 10,
      canvas.width / 2,
      canvas.height / 2 - 150,
    );
    g.addColorStop(0, `rgba(${c0.rgb}, 1)`);
    g.addColorStop(0.5, `rgba(${c1.rgb}, 1)`);
    g.addColorStop(1, `rgba(${c2.rgb}, 1)`);
    s.color = g;
  }, [themeColor, themeGradientColor]);

  const onResize = useCallback(
    (size: CanvasSize) => {
      const s = stateRef.current;
      s.dpr = size.dpr;
      s.dotDropSpeed = 1.5 * size.dpr;
      const canvas = canvasRef.current;
      const wrapperEl = wrapperRef.current;
      if (!canvas) return;

      if (wrapperEl) {
        const cssW = size.width / size.dpr;
        const cssH = size.height / size.dpr;
        const minDim = Math.min(cssW, cssH);
        const coverSize = Math.max(120, minDim * 0.4);
        wrapperEl.style.setProperty('--cover-size', `${coverSize}px`);
      }

      const sa = canvas.width / canvas.height;
      if (sa > 1.25) s.rate = 5.5;
      if (sa > 1.125 && sa <= 1.25) s.rate = 5.25;
      if (sa > 0.875 && sa <= 1.125) s.rate = 5;
      if (sa > 0.75 && sa < 0.875) s.rate = 5.25;
      if (sa <= 0.75) s.rate = 5.5;
      if (canvas.width < canvas.height) {
        s.r = (canvas.width / 2) * 0.725;
      } else {
        s.r = (canvas.height / 2) * 0.725;
      }
      s.w = 2 * s.dpr;
      setColor();
    },
    [setColor],
  );

  useCanvasResize(wrapperRef, canvasRef, onResize);

  useAudioFrequencyLoop(
    useCallback(
      (voiceHigh) => {
        const canvas = canvasRef.current;
        const coverEl = coverRef.current;
        if (!canvas) return;
        const ctx = stateRef.current.ctx ?? canvas.getContext('2d');
        if (!ctx) return;
        const s = stateRef.current;
        if (!s.ctx) s.ctx = ctx;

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

        const targetFps = hasRecentSound ? ACTIVE_FPS : SILENT_FPS;
        if (nowMs - s.lastRenderMs < 1000 / targetFps) return;
        s.lastRenderMs = nowMs;

        s.time = nowMs / 1000;
        setColor();
        const themeStyle = resolveThemeColor(
          themeColor,
          s.time,
          0,
          themeGradientColor,
        );
        applyThemeColorVars(wrapperRef.current, themeStyle);

        s.rotation += 0.05 + bassEnergy * 0.2;
        const scale = 1 + bassEnergy * 0.15;
        if (coverEl) {
          const nextTransform = `translateZ(0) scale(${scale}) rotate(${s.rotation}deg)`;
          if (s.lastCoverTransform !== nextTransform) {
            s.lastCoverTransform = nextTransform;
            coverEl.style.transform = nextTransform;
          }
        }

        ctx.clearRect(0, 0, canvas.width, canvas.height);

        ctx.beginPath();
        ctx.lineWidth = s.w;
        if (s.color) ctx.strokeStyle = s.color;

        if (hasRecentSound) {
          ctx.shadowBlur = 10;
          ctx.shadowColor = `rgba(${themeStyle.rgb}, 0.55)`;
        } else {
          ctx.shadowBlur = 0;
        }

        const all = s.all;
        if (s.dots.length !== all) {
          s.dots = new Array(all).fill(0);
        }

        if (
          s.sinLut.length !== all ||
          s.cosLut.length !== all ||
          s.trigDu !== s.du
        ) {
          s.sinLut = new Array(all);
          s.cosLut = new Array(all);
          for (let i = 0; i < all; i++) {
            const rad = ((i * s.du) / 180) * Math.PI;
            s.sinLut[i] = Math.sin(rad);
            s.cosLut[i] = Math.cos(rad);
          }
          s.trigDu = s.du;
        }

        const cx = canvas.width / 2;
        const cy = canvas.height / 2;
        const rDiv = s.rate * 50;
        const valueScale = (s.dpr / rDiv) * (s.isEffectEnhance ? 2 : 1);

        for (let i = 0; i < all; i++) {
          const raw = i < voiceHigh.length ? voiceHigh[i] : 0;
          const v = Math.pow(raw, 1.75) * valueScale;
          const value = v;
          const rv1 = s.r - value;
          const rv2 = s.r + value;
          const sin = s.sinLut[i];
          const cos = s.cosLut[i];

          ctx.moveTo(sin * rv1 + cx, -cos * rv1 + cy);
          ctx.lineTo(sin * rv2 + cx, -cos * rv2 + cy);

          let dotH = s.dots[i] - s.dotDropSpeed;
          if (value > dotH) {
            dotH = value;
          }
          if (dotH < 0) dotH = 0;
          s.dots[i] = dotH;
        }

        ctx.stroke();

        const dotColor = resolveThemeColor(
          themeColor,
          s.time,
          180,
          themeGradientColor,
        );
        const dotStyle = `rgba(${dotColor.rgb}, 0.95)`;
        ctx.beginPath();
        ctx.fillStyle = dotStyle;
        if (hasRecentSound) {
          ctx.shadowBlur = 5 * s.dpr;
          ctx.shadowColor = dotStyle;
        } else {
          ctx.shadowBlur = 0;
        }

        const dotR = 1.5 * s.dpr;
        const dotOffset = 4 * s.dpr;
        for (let i = 0; i < all; i++) {
          const dotH = s.dots[i];
          if (dotH <= 0) continue;
          const sin = s.sinLut[i];
          const cos = s.cosLut[i];
          const pr = s.r + dotH + dotOffset;
          const dx = sin * pr + cx;
          const dy = -cos * pr + cy;
          ctx.moveTo(dx, dy);
          ctx.arc(dx, dy, dotR, 0, TAU);
        }
        ctx.fill();
      },
      [setColor, setPlaying, themeColor, themeGradientColor],
    ),
  );

  useEffect(() => {
    setColor();
  }, [setColor]);

  const stageClassName = useMemo(() => {
    const classNames = ['AudioVisualization2d2'];
    if (className) classNames.push(className);
    return classNames.join(' ');
  }, [className]);

  return (
    <CanvasWrapper ref={wrapperRef} className={stageClassName} style={style}>
      <Canvas ref={canvasRef} />
      <div
        className={`CoverContainer ${isPlaying ? 'playing' : ''}`}
        ref={coverRef}
      >
        <div className="RippleEffect" />
        <div className="CoverImage">
          <img src={coverSrc} alt="cover" />
        </div>
      </div>
    </CanvasWrapper>
  );
};
