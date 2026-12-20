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
import { Canvas, CanvasWrapper } from '../styles';
import discBackgroundSrc from '../../../../../assets/audio-visualization/ic_disc_blackground.png';
import discSrc from '../../../../../assets/audio-visualization/ic_disc.png';
import {
  createHaloDust,
  drawHaloRingScene,
  RING_DOT_TOTAL,
} from './AudioVisualization2d25.draw';
import type { NeonDust } from './AudioVisualization2d24.draw';
import './AudioVisualization2d25.css';

// info 星环唱片套件属性
type Props = CommonProps & {
  coverSrc?: string;
  themeColor?: string;
  themeGradientColor?: string;
};

// info 声音活跃保持时长
const ACTIVE_HOLD_MS = 450;

// info 星环唱片组合套件：多色渐变点阵频谱环 + 居中黑胶唱片
export const AudioVisualization2d25 = ({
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
  const glowRef = useRef<HTMLDivElement>(null);
  const pulseRef = useRef<HTMLDivElement>(null);

  const stateRef = useRef({
    dpr: window.devicePixelRatio || 1,
    time: 0,
    lastFrameMs: 0,
    lastSoundMs: -Number.MAX_SAFE_INTEGER,
    bass: 0,
    mid: 0,
    playing: false,
    ringRadius: 100,
    ringRotation: 0,
    dotsSmooth: [] as number[],
    dust: [] as NeonDust[],
  });

  // info 同步播放态到组件状态
  const setPlaying = useCallback((nextPlaying: boolean) => {
    const s = stateRef.current;
    if (s.playing !== nextPlaying) {
      s.playing = nextPlaying;
      setIsPlaying(nextPlaying);
    }
  }, []);

  // info 画布尺寸变化时更新频谱环半径、唱片尺寸与尘埃粒子
  const handleResize = useCallback(
    (size: { width: number; height: number; dpr: number }) => {
      const s = stateRef.current;
      s.dpr = size.dpr;
      const cssW = size.width / size.dpr;
      const cssH = size.height / size.dpr;
      const ringRadiusCss = Math.min(cssH * 0.42, cssW * 0.4);
      s.ringRadius = ringRadiusCss * size.dpr;
      s.dotsSmooth = new Array(RING_DOT_TOTAL).fill(0.04);
      const discSize = Math.max(160, Math.min(560, ringRadiusCss * 1.15));
      wrapperRef.current?.style.setProperty(
        '--halo-disc-size',
        `${discSize}px`,
      );
      // info 粒子使用画布设备像素坐标系，与主画布绘制保持一致
      s.dust = createHaloDust(size.width, size.height, 48);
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
        const active = nowMs - s.lastSoundMs < ACTIVE_HOLD_MS;
        setPlaying(active);

        // info 唱片呼吸缩放与底部光圈脉冲
        const discScale = 1 + s.bass * 0.03 + Math.sin(s.time * 1.2) * 0.005;
        if (pulseRef.current) {
          pulseRef.current.style.transform = `scale(${discScale.toFixed(4)})`;
        }
        if (glowRef.current) {
          const glowScale = 1 + s.bass * 0.1 + s.mid * 0.04;
          glowRef.current.style.opacity = `${(0.4 + s.bass * 0.45).toFixed(3)}`;
          glowRef.current.style.transform = `scale(${glowScale.toFixed(4)})`;
        }

        // info 频谱环缓慢旋转并随低频加速
        s.ringRotation += dt * ((active ? 0.16 : 0.02) + s.bass * 0.18);

        // info 解析主题色并同步到 CSS 变量
        const theme = resolveThemeColor(
          themeColor,
          s.time,
          0,
          themeGradientColor,
        );
        applyThemeColorVars(wrapperRef.current, theme);

        drawHaloRingScene({
          ctx,
          width: canvas.width,
          height: canvas.height,
          dpr: s.dpr,
          dt,
          time: s.time,
          bass: s.bass,
          mid: s.mid,
          ringRadius: s.ringRadius,
          ringRotation: s.ringRotation,
          dotsSmooth: s.dotsSmooth,
          dust: s.dust,
          voiceHigh,
          themeColor,
          themeGradientColor,
        });
      },
      [setPlaying, themeColor, themeGradientColor],
    ),
  );

  // info 组装根节点类名
  const stageClassName = useMemo(() => {
    const classNames = ['HaloRingSuite'];
    if (isPlaying) classNames.push('playing');
    if (className) classNames.push(className);
    return classNames.join(' ');
  }, [className, isPlaying]);

  return (
    <CanvasWrapper ref={wrapperRef} className={stageClassName} style={style}>
      <Canvas ref={canvasRef} className="HaloRingCanvas" />
      <div className="HaloDiscArea">
        <div className="HaloDiscGlow" ref={glowRef} />
        <div className="HaloDiscPulse" ref={pulseRef}>
          <div className="HaloDiscRotator">
            <img className="HaloDiscBg" src={discBackgroundSrc} alt="" />
            <img className="HaloDiscImg" src={discSrc} alt="" />
            <div className="HaloCoverRing">
              <img src={coverSrc} alt="" />
            </div>
            <div className="HaloDiscSheen" />
          </div>
        </div>
      </div>
    </CanvasWrapper>
  );
};
