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
  createCurtainDust,
  drawCurtainScene,
  type CurtainDust,
} from './AudioVisualization2d23.draw';
import './AudioVisualization2d23.css';

// info 剧场唱片套件属性
type Props = CommonProps & {
  coverSrc?: string;
  themeColor?: string;
  themeGradientColor?: string;
};

// info 声音活跃保持时长
const ACTIVE_HOLD_MS = 450;

// info 剧场唱片组合套件：左侧环绕唱片的放射频谱 + 右上角磨玻璃胶囊波形
export const AudioVisualization2d23 = ({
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
    lastFrameMs: 0,
    lastSoundMs: -Number.MAX_SAFE_INTEGER,
    bass: 0,
    mid: 0,
    playing: false,
    discRadius: 100,
    centerX: 0,
    centerY: 0,
    barRotation: 0,
    barsSmooth: [] as number[],
    dust: [] as CurtainDust[],
  });

  // info 同步播放态到组件状态
  const setPlaying = useCallback((nextPlaying: boolean) => {
    const s = stateRef.current;
    if (s.playing !== nextPlaying) {
      s.playing = nextPlaying;
      setIsPlaying(nextPlaying);
    }
  }, []);

  // info 画布尺寸变化时更新左侧唱片位置、频谱半径与尘埃粒子
  const handleResize = useCallback((size: CanvasSize) => {
    const s = stateRef.current;
    s.dpr = size.dpr;
    const cssW = size.width / size.dpr;
    const cssH = size.height / size.dpr;

    // info 宽屏时唱片位于左侧区域，窄屏回退居中
    const leftRatio = cssW >= 900 ? 0.27 : cssW >= 640 ? 0.32 : 0.5;
    const topRatio = cssW >= 640 ? 0.53 : 0.5;
    const discSize = Math.max(180, Math.min(cssH * 0.6, cssW * 0.44));

    const wrapperEl = wrapperRef.current;
    if (wrapperEl) {
      wrapperEl.style.setProperty('--curtain-disc-size', `${discSize}px`);
      wrapperEl.style.setProperty('--curtain-disc-left', `${leftRatio * 100}%`);
      wrapperEl.style.setProperty('--curtain-disc-top', `${topRatio * 100}%`);
    }

    s.centerX = cssW * leftRatio * size.dpr;
    s.centerY = cssH * topRatio * size.dpr;
    s.discRadius = (discSize / 2) * size.dpr * 0.97;
    // info 粒子使用画布设备像素坐标系，与主画布绘制保持一致
    s.dust = createCurtainDust(size.width, size.height, 64);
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

        if (bassRaw + midRaw > 0.02) {
          s.lastSoundMs = nowMs;
        }
        const active = nowMs - s.lastSoundMs < ACTIVE_HOLD_MS;
        setPlaying(active);

        // info 唱片呼吸缩放与光圈脉冲
        const discScale = 1 + s.bass * 0.03 + Math.sin(s.time * 1.2) * 0.005;
        if (pulseRef.current) {
          pulseRef.current.style.transform = `scale(${discScale.toFixed(4)})`;
        }
        if (glowRef.current) {
          const glowScale = 1 + s.bass * 0.14 + s.mid * 0.05;
          glowRef.current.style.opacity = `${(0.45 + s.bass * 0.45).toFixed(3)}`;
          glowRef.current.style.transform = `scale(${glowScale.toFixed(4)})`;
        }

        // info 环形频谱缓慢旋转并随低频加速
        s.barRotation += dt * ((active ? 0.22 : 0.03) + s.bass * 0.3);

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

        drawCurtainScene({
          ctx,
          width: canvas.width,
          height: canvas.height,
          dpr: s.dpr,
          dt,
          time: s.time,
          bass: s.bass,
          mid: s.mid,
          discRadius: s.discRadius,
          centerX: s.centerX,
          centerY: s.centerY,
          barRotation: s.barRotation,
          barsSmooth: s.barsSmooth,
          dust: s.dust,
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
    const classNames = ['CurtainSuite'];
    if (isPlaying) classNames.push('playing');
    if (className) classNames.push(className);
    return classNames.join(' ');
  }, [className, isPlaying]);

  return (
    <CanvasWrapper ref={wrapperRef} className={stageClassName} style={style}>
      <Canvas ref={canvasRef} className="CurtainCanvas" />
      <div className="CurtainDiscArea">
        <div className="CurtainDiscGlow" ref={glowRef} />
        <div className="CurtainDiscPulse" ref={pulseRef}>
          <div className="CurtainDiscRotator">
            <img className="CurtainDiscBg" src={discBackgroundSrc} alt="" />
            <img className="CurtainDiscImg" src={discSrc} alt="" />
            <div className="CurtainCoverRing">
              <img src={coverSrc} alt="" />
            </div>
            <div className="CurtainDiscSheen" />
          </div>
        </div>
      </div>
      <GlassWaveCapsule ref={capsuleRef} />
    </CanvasWrapper>
  );
};
