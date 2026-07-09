import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Image } from 'antd';
import { EffectBackground } from '../EffectBackground';
import { DesktopWallpaperModel } from '../../../../main/utils/nodeServer/types/desktopWallpaper';
import styled from 'styled-components';
import { DesktopVideoPlayControlType } from '../../../../main/utils/nodeServer/types/desktopWallpaper/desktopVideoPlayControl';

type StaticPlayerProps = {
  wallpaper: DesktopWallpaperModel;
  // info 图片地址（已转换为可访问 URL，如未提供则回退到 wallpaper.imagePath）
  imgSrc?: string;
  audioSrc?: string;
  onEnd?: () => void;
  updateAudio?: (audio?: HTMLAudioElement) => void;
  control: DesktopVideoPlayControlType;
  wallpaperId: string;
};

export const StaticPlayer = ({
  wallpaper,
  imgSrc,
  audioSrc,
  onEnd,
  updateAudio,
  control,
  wallpaperId,
}: StaticPlayerProps) => {
  const audioRef = useRef<HTMLAudioElement>(null);

  // const playAudio = () => {
  //   if (audioRef.current) {
  //     audioRef.current.play();
  //   }
  // };

  // const pauseAudio = () => {
  //   if (audioRef.current) {
  //     audioRef.current.pause();
  //   }
  // };

  useEffect(() => {
    if (audioRef.current && audioSrc) {
      updateAudio?.(audioRef.current);
      const controlVolume =
        control?.wallpaperVolumes?.[wallpaperId] ?? control.playVolume;

      const volume = controlVolume / 100;

      if (volume === 0) {
        audioRef.current.muted = true;
        audioRef.current.volume = 0;
      } else {
        audioRef.current.muted = false;
        audioRef.current.volume = volume;
      }

      audioRef.current.play();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [imgLoaded, setImgLoaded] = useState<boolean>(false);
  const handleImgLoaded = useCallback(() => setImgLoaded(true), []);
  const bgOpacity = useMemo(() => (imgLoaded ? 0 : 0.3), [imgLoaded]);

  // info 图片源优先使用外部传入的 imgSrc（已完成 file:// 到 HTTP 代理转换），否则回退到壁纸原始路径
  const imageSrc = imgSrc ?? wallpaper.imagePath;

  return (
    <Wrapper $imgLoaded={imgLoaded}>
      <EffectBackground opacity={bgOpacity} />
      <Image
        className="wallpaper_image"
        src={imageSrc}
        preview={false}
        width="100%"
        height="100%"
        onLoad={handleImgLoaded}
        fallback="data:image/png;base64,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"
      />
      {audioSrc && (
        <audio ref={audioRef} src={audioSrc} onEnded={onEnd} hidden />
      )}
    </Wrapper>
  );
};

const Wrapper = styled.div<{ $imgLoaded: boolean }>`
  width: 100vw;
  height: 100vh;
  position: relative;
  overflow: hidden;

  .wallpaper_image {
    width: 100vw;
    height: 100vh;
    opacity: ${(p) => (p.$imgLoaded ? 1 : 0)};
    transition: opacity 0.5s ease;
  }
`;

// 取消图片占位逻辑，改为特效背景与图片渐入
