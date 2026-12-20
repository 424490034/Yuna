import React, {
  useCallback,
  useMemo,
  useRef,
  useState,
  useEffect,
} from 'react';
import type { CommonProps } from '../consts/types';
import { useAudioFrequencyLoop } from '../hooks/useAudioFrequencyLoop';
import { useCanvasResize } from '../hooks/useCanvasResize';
import { avgRange, energy01 } from '../utils/audio';
import {
  applyThemeColorVars,
  resolveThemeColor,
} from '../utils/themeColor';
import { Canvas, CanvasWrapper } from '../styles';
import './AudioVisualization2d15.css';

import discBackgroundSrc from '../../../../../assets/audio-visualization/ic_disc_blackground.png';
import discSrc from '../../../../../assets/audio-visualization/ic_disc.png';
import needleSrc from '../../../../../assets/audio-visualization/ic_needle3.png';
import initBgcSrc from '../../../../../assets/audio-visualization/main_bgc.png';
import { useDesktopWallpaperDetail } from '../../../../videoDesktop/apis/list';
import { useWallpaperMediaConfigContext } from '../../../providers/useWallpaperMediaConfig';

type Props = CommonProps & {
  coverSrc?: string;
  themeColor?: string;
  themeGradientColor?: string;
};

const ACTIVE_HOLD_MS = 450;
const HIDE_AFTER_SILENCE_MS = 10_000;
// info 检测到音乐后保持停靠左下角的时间
const DOCK_HOLD_MS = 1500;
// info 停靠左下角时与边缘的间距
const DOCK_MARGIN = 32;

export const AudioVisualization2d15 = ({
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
  const [isVisible, setIsVisible] = useState(false);
  const [isDocked, setIsDocked] = useState(false);

  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const stateRef = useRef({
    lastSoundMs: -Number.MAX_SAFE_INTEGER,
    playing: false,
    visible: false,
    docked: false,
    time: 0,
  });

  const setPhase = useCallback(
    (nextPlaying: boolean, nextVisible: boolean, nextDocked: boolean) => {
      const s = stateRef.current;
      if (s.playing !== nextPlaying) {
        s.playing = nextPlaying;
        setIsPlaying(nextPlaying);
      }
      if (s.visible !== nextVisible) {
        s.visible = nextVisible;
        setIsVisible(nextVisible);
      }
      if (s.docked !== nextDocked) {
        s.docked = nextDocked;
        setIsDocked(nextDocked);
      }
    },
    [],
  );

  useCanvasResize(
    wrapperRef,
    canvasRef,
    useCallback((size) => {
      const wrapperEl = wrapperRef.current;
      if (!wrapperEl) return;
      const cssW = size.width / size.dpr;
      const cssH = size.height / size.dpr;
      const base = Math.min(cssW, cssH) * 0.77;
      const discSize = Math.max(240, base);
      wrapperEl.style.setProperty('--disc-size', `${discSize}px`);
      // info 计算停靠左下角所需的位移量
      const dockX = -(cssW / 2 - discSize / 2 - DOCK_MARGIN);
      const dockY = cssH / 2 - discSize / 2 - DOCK_MARGIN;
      wrapperEl.style.setProperty('--disc-dock-x', `${dockX}px`);
      wrapperEl.style.setProperty('--disc-dock-y', `${dockY}px`);
    }, []),
  );

  useAudioFrequencyLoop(
    useCallback(
      (voiceHigh) => {
        const nowMs = performance.now();
        const len = voiceHigh.length;
        const energy = energy01(avgRange(voiceHigh, 0, len));

        const s = stateRef.current;
        s.time = nowMs / 1000;
        if (energy > 0.02) {
          s.lastSoundMs = nowMs;
        }

        const hasRecentSound = nowMs - s.lastSoundMs < ACTIVE_HOLD_MS;
        const shouldShow = nowMs - s.lastSoundMs < HIDE_AFTER_SILENCE_MS;
        const shouldDock = nowMs - s.lastSoundMs < DOCK_HOLD_MS;
        setPhase(hasRecentSound, shouldShow, shouldDock);
        applyThemeColorVars(
          wrapperRef.current,
          resolveThemeColor(themeColor, s.time, 0, themeGradientColor),
        );
      },
      [setPhase, themeColor, themeGradientColor],
    ),
  );

  const stageClassName = useMemo(() => {
    const classNames = ['DiscStage'];
    if (isPlaying) classNames.push('playing');
    if (isDocked) classNames.push('docked');
    if (className) classNames.push(className);
    return classNames.join(' ');
  }, [className, isPlaying, isDocked]);

  if (!isVisible) return <></>;

  return (
    <CanvasWrapper ref={wrapperRef} className={stageClassName} style={style}>
      <Canvas ref={canvasRef} style={{ display: 'none' }} />
      <div className="DiscArea">
        <div className="DiscRotator">
          <img className="DiscBg" src={discBackgroundSrc} alt="" />
          <div className="DiscRipple" />
          <img className="DiscImg" src={discSrc} alt="" />
          <div className="CoverRing">
            {coverSrc ? <img alt="封面" src={coverSrc} /> : null}
          </div>
        </div>
        <img className="DiscNeedle" src={needleSrc} alt="" />
      </div>
    </CanvasWrapper>
  );
};
