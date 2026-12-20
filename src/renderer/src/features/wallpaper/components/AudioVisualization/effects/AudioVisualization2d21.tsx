import React, { useCallback, useMemo, useRef, useState } from 'react';
import type { CommonProps } from '../consts/types';
import { useAudioFrequencyLoop } from '../hooks/useAudioFrequencyLoop';
import { useCanvasResize } from '../hooks/useCanvasResize';
import { useWallpaperCover } from '../hooks/useWallpaperCover';
import { avgRange, energy01 } from '../utils/audio';
import {
  applyThemeColorVars,
  resolveThemeColor,
} from '../utils/themeColor';
import {
  GlassWaveCapsule,
  type GlassWaveCapsuleHandle,
} from '../components/GlassWaveCapsule';
import { Canvas, CanvasWrapper } from '../styles';
import {
  createGuYunParticles,
  drawGuYunBackdrop,
  type GuYunParticle,
} from './AudioVisualization2d21.draw';
import './AudioVisualization2d21.css';

// info 古韵套件属性
type Props = CommonProps & {
  coverSrc?: string;
  themeColor?: string;
  themeGradientColor?: string;
};

// info 声音活跃保持时长
const ACTIVE_HOLD_MS = 450;
// info 圆周角常量（用于相位偏移）
const TAU = Math.PI * 2;

// info 古韵菱框组合套件：双菱形线框 + 白边封面卡片 + 磨玻璃胶囊波形
export const AudioVisualization2d21 = ({
  className,
  style,
  coverSrc: propCoverSrc,
  themeColor,
  themeGradientColor,
}: Props) => {
  const coverSrc = useWallpaperCover(propCoverSrc);

  const [isPlaying, setIsPlaying] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const capsuleRef = useRef<GlassWaveCapsuleHandle>(null);
  const haloRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const innerDiamondRef = useRef<HTMLDivElement>(null);
  const outerDiamondRef = useRef<HTMLDivElement>(null);

  const stateRef = useRef({
    dpr: window.devicePixelRatio || 1,
    time: 0,
    lastFrameMs: 0,
    lastSoundMs: -Number.MAX_SAFE_INTEGER,
    bass: 0,
    mid: 0,
    playing: false,
    particles: [] as GuYunParticle[],
  });

  // info 同步播放态到组件状态
  const setPlaying = useCallback((nextPlaying: boolean) => {
    const s = stateRef.current;
    if (s.playing !== nextPlaying) {
      s.playing = nextPlaying;
      setIsPlaying(nextPlaying);
    }
  }, []);

  // info 画布尺寸变化时更新卡片尺寸与粒子分布
  const handleResize = useCallback(
    (size: { width: number; height: number; dpr: number }) => {
      const s = stateRef.current;
      s.dpr = size.dpr;
      const cssW = size.width / size.dpr;
      const cssH = size.height / size.dpr;
      const minDim = Math.min(cssW, cssH);
      // info 封面卡片边长按最短边比例缩放
      const cardSize = Math.max(160, Math.min(520, minDim * 0.4));
      wrapperRef.current?.style.setProperty('--gu-card-size', `${cardSize}px`);
      // info 粒子使用画布设备像素坐标系，与主画布绘制保持一致
      s.particles = createGuYunParticles(size.width, size.height, 36);
      capsuleRef.current?.resize(size.dpr);
    },
    [],
  );

  useCanvasResize(wrapperRef, canvasRef, handleResize);

  // info 音频帧驱动：能量分析、DOM 律动与画布绘制
  useAudioFrequencyLoop(
    useCallback(
      (voiceHigh) => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const s = stateRef.current;
        const nowMs = performance.now();
        const dt =
          s.lastFrameMs > 0
            ? Math.min(0.05, (nowMs - s.lastFrameMs) / 1000)
            : 1 / 60;
        s.lastFrameMs = nowMs;
        s.time += dt;

        const len = voiceHigh.length;
        const bassRaw = energy01(
          avgRange(voiceHigh, 0, Math.floor(len * 0.12)),
        );
        const midRaw = energy01(
          avgRange(voiceHigh, Math.floor(len * 0.12), Math.floor(len * 0.55)),
        );
        const smoothA = 1 - Math.exp(-dt * 12);
        s.bass += (bassRaw - s.bass) * smoothA;
        s.mid += (midRaw - s.mid) * smoothA;

        if (bassRaw + midRaw > 0.02) {
          s.lastSoundMs = nowMs;
        }
        setPlaying(nowMs - s.lastSoundMs < ACTIVE_HOLD_MS);

        // info 封面卡片低频脉冲与轻微悬浮
        const pulse = 1 + s.bass * 0.035 + Math.sin(s.time * 1.4) * 0.006;
        const bobY = -s.bass * 6 + Math.sin(s.time * 1.1) * 3;
        if (cardRef.current) {
          cardRef.current.style.transform = `translate3d(0, ${bobY.toFixed(2)}px, 0) scale(${pulse.toFixed(4)})`;
        }
        if (haloRef.current) {
          const haloScale = 1 + s.bass * 0.08 + s.mid * 0.03;
          haloRef.current.style.opacity = `${(0.5 + s.bass * 0.5).toFixed(3)}`;
          haloRef.current.style.transform = `scale(${haloScale.toFixed(4)})`;
        }
        if (innerDiamondRef.current) {
          const scale = 1 + s.mid * 0.03 + Math.sin(s.time * 0.9) * 0.008;
          innerDiamondRef.current.style.transform = `scale(${scale.toFixed(4)})`;
        }
        if (outerDiamondRef.current) {
          const scale = 1 + s.bass * 0.04 + Math.sin(s.time * 0.7 + TAU / 3) * 0.006;
          outerDiamondRef.current.style.transform = `scale(${scale.toFixed(4)})`;
        }

        // info 解析主题色并同步到 CSS 变量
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

        // info 主画布绘制光尘与水平微光
        drawGuYunBackdrop({
          ctx,
          width: canvas.width,
          height: canvas.height,
          dpr: s.dpr,
          dt,
          time: s.time,
          bass: s.bass,
          mid: s.mid,
          particles: s.particles,
          theme,
          themeAlt,
        });

        // info 胶囊波形随总能量律动
        const totalEnergy = (s.bass + s.mid) * 0.5;
        capsuleRef.current?.draw(voiceHigh, totalEnergy, theme, themeAlt);
      },
      [setPlaying, themeColor, themeGradientColor],
    ),
  );

  // info 组装根节点类名
  const stageClassName = useMemo(() => {
    const classNames = ['GuYunSuite'];
    if (isPlaying) classNames.push('playing');
    if (className) classNames.push(className);
    return classNames.join(' ');
  }, [className, isPlaying]);

  return (
    <CanvasWrapper ref={wrapperRef} className={stageClassName} style={style}>
      <Canvas ref={canvasRef} className="GuYunCanvas" />
      <div className="GuYunStage">
        <div className="GuYunHalo" ref={haloRef} />
        <div className="GuYunDiamondWrap GuYunDiamondOuter" ref={outerDiamondRef}>
          <div className="GuYunDiamondShape" />
        </div>
        <div className="GuYunDiamondWrap GuYunDiamondInner" ref={innerDiamondRef}>
          <div className="GuYunDiamondShape" />
        </div>
        <div className="GuYunCard" ref={cardRef}>
          <img className="GuYunCover" src={coverSrc} alt="" />
          <div className="GuYunCardSheen" />
        </div>
        <svg className="GuYunMoon" viewBox="0 0 64 64" aria-hidden="true">
          <path
            d="M43 7a25 25 0 1 0 0 50 20 20 0 1 1 0-50Z"
            fill="currentColor"
          />
        </svg>
      </div>
      <GlassWaveCapsule ref={capsuleRef} />
    </CanvasWrapper>
  );
};
