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
import type { CanvasSize } from '../utils/canvas';
import {
  GlassWaveCapsule,
  type GlassWaveCapsuleHandle,
} from '../components/GlassWaveCapsule';
import { Canvas, CanvasWrapper } from '../styles';
import discBackgroundSrc from '../../../../../assets/audio-visualization/ic_disc_blackground.png';
import discSrc from '../../../../../assets/audio-visualization/ic_disc.png';
import {
  createStarNodes,
  drawStarScene,
  type StarNode,
} from './AudioVisualization2d22.draw';
import './AudioVisualization2d22.css';

// info 星空唱片套件属性
type Props = CommonProps & {
  coverSrc?: string;
  themeColor?: string;
  themeGradientColor?: string;
};

// info 声音活跃保持时长
const ACTIVE_HOLD_MS = 450;

// info 星空唱片组合套件：黑胶圆盘 + 发光波浪线 + 放射刻度环 + 胶囊波形 + 底部频谱
export const AudioVisualization2d22 = ({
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
  const glowRef = useRef<HTMLDivElement>(null);
  const pulseRef = useRef<HTMLDivElement>(null);

  const stateRef = useRef({
    dpr: window.devicePixelRatio || 1,
    time: 0,
    waveTime: 0,
    tickRotation: 0,
    lastFrameMs: 0,
    lastSoundMs: -Number.MAX_SAFE_INTEGER,
    bass: 0,
    mid: 0,
    playing: false,
    discRadius: 100,
    nodes: [] as StarNode[],
    barsSmooth: [] as number[],
  });

  // info 同步播放态到组件状态
  const setPlaying = useCallback((nextPlaying: boolean) => {
    const s = stateRef.current;
    if (s.playing !== nextPlaying) {
      s.playing = nextPlaying;
      setIsPlaying(nextPlaying);
    }
  }, []);

  // info 画布尺寸变化时更新唱片尺寸、刻度半径与星空粒子
  const handleResize = useCallback((size: CanvasSize) => {
    const s = stateRef.current;
    s.dpr = size.dpr;
    const cssW = size.width / size.dpr;
    const cssH = size.height / size.dpr;
    const minDim = Math.min(cssW, cssH);
    // info 唱片直径按最短边比例缩放并限制范围
    const discSize = Math.max(200, Math.min(520, minDim * 0.44));
    wrapperRef.current?.style.setProperty('--star-disc-size', `${discSize}px`);
    s.discRadius = (discSize / 2) * size.dpr * 0.96;
    // info 星点使用画布设备像素坐标系，与主画布绘制保持一致
    s.nodes = createStarNodes(size.width, size.height, 88);
    capsuleRef.current?.resize(size.dpr);
  }, []);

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

        const nowPlaying = bassRaw + midRaw > 0.02;
        if (nowPlaying) {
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
          const glowScale = 1 + s.bass * 0.14 + s.mid * 0.05;
          glowRef.current.style.opacity = `${(0.5 + s.bass * 0.45).toFixed(3)}`;
          glowRef.current.style.transform = `scale(${glowScale.toFixed(4)})`;
        }

        // info 波浪相位与刻度环旋转速度
        s.waveTime += dt * (0.9 + s.mid * 1.9);
        s.tickRotation += dt * ((active ? 0.45 : 0.06) + s.bass * 0.4);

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

        drawStarScene({
          ctx,
          width: canvas.width,
          height: canvas.height,
          dpr: s.dpr,
          dt,
          time: s.time,
          waveTime: s.waveTime,
          bass: s.bass,
          mid: s.mid,
          discRadius: s.discRadius,
          tickRotation: s.tickRotation,
          nodes: s.nodes,
          barsSmooth: s.barsSmooth,
          voiceHigh,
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
    const classNames = ['StarSuite'];
    if (isPlaying) classNames.push('playing');
    if (className) classNames.push(className);
    return classNames.join(' ');
  }, [className, isPlaying]);

  return (
    <CanvasWrapper ref={wrapperRef} className={stageClassName} style={style}>
      <Canvas ref={canvasRef} className="StarCanvas" />
      <div className="StarBeam" aria-hidden="true" />
      <div className="StarDiscArea">
        <div className="StarDiscGlow" ref={glowRef} />
        <div className="StarDiscPulse" ref={pulseRef}>
          <div className="StarDiscRotator">
            <img className="StarDiscBg" src={discBackgroundSrc} alt="" />
            <img className="StarDiscImg" src={discSrc} alt="" />
            <div className="StarCoverRing">
              <img src={coverSrc} alt="" />
            </div>
            <div className="StarDiscSheen" />
          </div>
        </div>
      </div>
      <GlassWaveCapsule ref={capsuleRef} />
    </CanvasWrapper>
  );
};
