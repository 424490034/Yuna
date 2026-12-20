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
import { avgRange, energy01, lerp } from '../utils/audio';
import {
  applyThemeColorVars,
  resolveThemeColor,
} from '../utils/themeColor';
import type { CanvasSize } from '../utils/canvas';
import { Canvas, CanvasWrapper } from '../styles';
import { drawRingSpectrum, RING_DOT_COUNT } from './AudioVisualization2d16.draw';
import './AudioVisualization2d16.css';

import initBgcSrc from '../../../../../assets/audio-visualization/main_bgc.png';
import discBackgroundSrc from '../../../../../assets/audio-visualization/ic_disc_blackground.png';
import discSrc from '../../../../../assets/audio-visualization/ic_disc.png';
import { useDesktopWallpaperDetail } from '../../../../videoDesktop/apis/list';
import { useWallpaperMediaConfigContext } from '../../../providers/useWallpaperMediaConfig';

// info 环形频谱属性
type Props = CommonProps & {
  coverSrc?: string;
  themeColor?: string;
  themeGradientColor?: string;
};

// info 声音活跃保持时长
const ACTIVE_HOLD_MS = 450;
// info 停靠左下角时与边缘的间距
const DOCK_MARGIN = 28;

// info 环形频谱：发光圆点频谱环绕黑胶唱片，播放时移动停靠左下角
export const AudioVisualization2d16 = ({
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

  // info 未传入封面时刷新播放控制数据
  useEffect(() => {
    if (!propCoverSrc) {
      refreshControl();
    }
  }, [propCoverSrc, refreshControl]);

  // info 根据播放控制中的壁纸标识拉取壁纸详情
  useEffect(() => {
    if (propCoverSrc || !control) return;
    const assignWallpaperId =
      wallpaperDataRef.current?.id ??
      control?.wallpaperAssignPlay?.[wallpaperId]?.playId ??
      control.playId;
    if (assignWallpaperId !== undefined) {
      getWallpaperInfo({ data: { id: assignWallpaperId } });
    }
  }, [control, wallpaperId, propCoverSrc, wallpaperDataRef, getWallpaperInfo]);

  // info 计算最终封面地址
  const coverSrc = useMemo(() => {
    if (propCoverSrc) return propCoverSrc;
    if (wallpaperInfo?.imagePath) return wallpaperInfo.imagePath;
    return initBgcSrc;
  }, [propCoverSrc, wallpaperInfo]);

  const [isPlaying, setIsPlaying] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const coverRef = useRef<HTMLDivElement>(null);
  const discAreaRef = useRef<HTMLDivElement>(null);

  const stateRef = useRef({
    dpr: window.devicePixelRatio || 1,
    time: 0,
    lastFrameMs: 0,
    coverRadius: 100,
    coverSizeCss: 200,
    cssWidth: 0,
    cssHeight: 0,
    dots: [] as number[],
    rotation: 0,
    dockProgress: 0,
    lastSoundMs: -Number.MAX_SAFE_INTEGER,
    playing: false,
  });

  // info 同步播放态到组件状态
  const setPlaying = useCallback((nextPlaying: boolean) => {
    const s = stateRef.current;
    if (s.playing !== nextPlaying) {
      s.playing = nextPlaying;
      setIsPlaying(nextPlaying);
    }
  }, []);

  // info 画布尺寸变化时更新唱片尺寸与频谱半径
  const handleResize = useCallback(
    (size: CanvasSize) => {
      const s = stateRef.current;
      s.dpr = size.dpr;
      const cssW = size.width / size.dpr;
      const cssH = size.height / size.dpr;
      const minDim = Math.min(cssW, cssH);
      // info 唱片直径按最短边比例缩放
      const coverSize = Math.max(120, minDim * 0.4);
      s.cssWidth = cssW;
      s.cssHeight = cssH;
      s.coverSizeCss = coverSize;
      s.coverRadius = (coverSize / 2) * size.dpr;
      s.dots = new Array(RING_DOT_COUNT).fill(0);
      wrapperRef.current?.style.setProperty('--cover-size', `${coverSize}px`);
    },
    [],
  );

  useCanvasResize(wrapperRef, canvasRef, handleResize);

  useAudioFrequencyLoop(
    useCallback(
      (voiceHigh) => {
        const canvas = canvasRef.current;
        const coverEl = coverRef.current;
        if (!canvas || !coverEl) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const s = stateRef.current;
        const nowMs = performance.now();
        const dt =
          s.lastFrameMs > 0
            ? Math.min(0.05, (nowMs - s.lastFrameMs) / 1000)
            : 1 / 60;
        s.lastFrameMs = nowMs;
        s.time = nowMs / 1000;

        const len = voiceHigh.length;
        const bassEnergy = energy01(
          avgRange(voiceHigh, 0, Math.floor(len * 0.1)),
        );
        const totalEnergy = energy01(avgRange(voiceHigh, 0, Math.floor(len * 0.6)));
        if (totalEnergy > 0.02) {
          s.lastSoundMs = nowMs;
        }
        const hasRecentSound = nowMs - s.lastSoundMs < ACTIVE_HOLD_MS;
        setPlaying(hasRecentSound);

        // info 播放时平滑移动到左下角，静默后回到画面中心
        const dockTarget = hasRecentSound ? 1 : 0;
        s.dockProgress +=
          (dockTarget - s.dockProgress) * (1 - Math.exp(-dt * 5.5));
        const dockCenterX = s.coverSizeCss / 2 + DOCK_MARGIN;
        const dockCenterY = s.cssHeight - s.coverSizeCss / 2 - DOCK_MARGIN;
        const centerXCss = lerp(s.cssWidth / 2, dockCenterX, s.dockProgress);
        const centerYCss = lerp(s.cssHeight / 2, dockCenterY, s.dockProgress);
        if (discAreaRef.current) {
          const offsetX = centerXCss - s.cssWidth / 2;
          const offsetY = centerYCss - s.cssHeight / 2;
          discAreaRef.current.style.transform = `translate3d(${offsetX.toFixed(2)}px, ${offsetY.toFixed(2)}px, 0)`;
        }

        const theme = resolveThemeColor(
          themeColor,
          s.time,
          0,
          themeGradientColor,
        );
        const themeAlt = resolveThemeColor(
          themeColor,
          s.time,
          180,
          themeGradientColor,
        );
        applyThemeColorVars(wrapperRef.current, theme);

        const cx = centerXCss * s.dpr;
        const cy = centerYCss * s.dpr;
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        // info 唱片旋转与低频缩放
        s.rotation += (0.05 + bassEnergy * 0.2) * (dt * 60);
        const scale = 1 + bassEnergy * 0.15;
        coverEl.style.transform = `scale(${scale.toFixed(3)}) rotate(${s.rotation.toFixed(2)}deg)`;
        const rotationRad = (s.rotation * Math.PI) / 180;
        const scaleRadius = 1 + bassEnergy * 0.15;
        const innerRadius = s.coverRadius * scaleRadius + 12 * s.dpr;

        // info 绘制环形频谱圆点与高光弧
        drawRingSpectrum({
          ctx,
          cx,
          cy,
          dpr: s.dpr,
          dt,
          rotationRad,
          innerRadius,
          bassEnergy,
          dots: s.dots,
          voiceHigh,
          theme,
          themeAlt,
        });
      },
      [setPlaying, themeColor, themeGradientColor],
    ),
  );

  // info 组装根节点类名
  const stageClassName = useMemo(() => {
    const classNames = ['CircularSpectrum16'];
    if (isPlaying) classNames.push('playing');
    if (className) classNames.push(className);
    return classNames.join(' ');
  }, [className, isPlaying]);

  return (
    <CanvasWrapper ref={wrapperRef} className={stageClassName} style={style}>
      <Canvas ref={canvasRef} />
      <div className="DiscArea" ref={discAreaRef}>
        <div
          className={`CoverContainer ${isPlaying ? 'playing' : ''}`}
          ref={coverRef}
        >
          <img className="DiscBg" src={discBackgroundSrc} alt="" />
          <div className="RippleEffect" />
          <img className="DiscImg" src={discSrc} alt="" />
          <div className="CoverRing">
            <img src={coverSrc} alt="" />
          </div>
        </div>
      </div>
    </CanvasWrapper>
  );
};
