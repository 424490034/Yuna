import React, {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import styled from 'styled-components';
import { useRegisterListen } from '../../hook/useRegisterListen';
import { useVideoPlay } from '../../hook/useVideoPlay';
import { DesktopPlayKeys } from '../../../videoDesktop/consts/desktopPlay';
import { WallpaperTypeKeys } from '../../../videoDesktop/consts/wallpaperType';
import { AnimateTypeKeys } from '../../../videoDesktop/consts/animateType';
import { MusicWallpaperTypeKeys } from '../../../videoDesktop/consts/musicWallpaperType';
import { LocalItemKey } from '../../../../consts/localItemKey';
import { DesktopWallpaperModel } from '../../../../../../main/utils/nodeServer/types/desktopWallpaper';
import { DesktopVideoPlayControlType } from '../../../../../../main/utils/nodeServer/types/desktopWallpaper/desktopVideoPlayControl';
import { useWallpaperMediaConfigContext } from '../../providers/useWallpaperMediaConfig';

const StaticPlayer = lazy(() =>
  import('../../../../components/staticPlayer').then((mod) => ({
    default: mod.StaticPlayer,
  })),
);

const AudioPlayer = lazy(() =>
  import('../../../../components/audioPlayer').then((mod) => ({
    default: mod.AudioPlayer,
  })),
);

export const WallpaperMedia = () => {
  const {
    wallpaperId,
    updateControl,
    control,
    refreshControl,
    refreshList,
    refreshStartup,
    audioRef,
    wallpaperNowRef,
    wallpaperDataRef,
    videoRef,
    videoElementRef,
  } = useWallpaperMediaConfigContext();
  const [audioState, setAudioState] = useState<DesktopWallpaperModel>();

  // info 启动接口返回的控制配置
  const [startupControl, setStartupControl] =
    useState<DesktopVideoPlayControlType>();

  // info 当前可用于渲染的控制配置
  const activeControl = useMemo(
    () => control ?? startupControl,
    [control, startupControl],
  );

  const [{ playerRef }, { registerVideo, controlNextVideo, handleClearRef }] =
    useVideoPlay({
      audioRef,
      videoRef,
      videoElementRef,
      refreshControl,
      refreshList,
      handleCheckoutVideo,
      wallpaperId,
      wallpaperNowRef,
    });

  const fadeAndSwitch = useCallback(
    (
      video: DesktopWallpaperModel,
      controlOverride?: Parameters<typeof registerVideo>[2],
    ) => {
      const wrapperEl = videoRef.current;

      const performSwitch = async () => {
        if (video.wallpaperType === WallpaperTypeKeys.Image) {
          handleClearRef();
          audioRef.current = undefined;
          setAudioState(video);
        } else {
          setAudioState(undefined);
          audioRef.current = undefined;
          if (video.videoPath) {
            if (playerRef.current && videoElementRef.current) {
              await registerVideo(video.videoPath, undefined, controlOverride);
            } else {
              setTimeout(() => {
                registerVideo(
                  video.videoPath as string,
                  undefined,
                  controlOverride,
                );
              });
            }
          }
        }
        wrapperEl?.classList.remove('container-fade-out');
      };

      if (wrapperEl) {
        const handleTransition = () => {
          wrapperEl.removeEventListener('transitionend', handleTransition);
          void performSwitch();
        };
        wrapperEl.addEventListener('transitionend', handleTransition);
        requestAnimationFrame(() => {
          wrapperEl.classList.add('container-fade-out');
        });
      } else {
        void performSwitch();
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      videoRef,
      audioRef,
      playerRef,
      videoElementRef,
      registerVideo,
      handleClearRef,
    ],
  );

  const renderWallpaper = useCallback(
    (
      video: DesktopWallpaperModel,
      controlOverride?: Parameters<typeof registerVideo>[2],
    ) => {
      wallpaperNowRef.current = video.id;
      wallpaperDataRef.current = video;
      fadeAndSwitch(video, controlOverride);
    },
    [fadeAndSwitch, wallpaperDataRef, wallpaperNowRef],
  );

  // eslint-disable-next-line react-hooks/exhaustive-deps
  function handleCheckoutVideo(video: DesktopWallpaperModel) {
    renderWallpaper(video);
    updateControl({
      data: {
        playId: video.id,
        playStatus: DesktopPlayKeys.Pause,
        wallpaperId,
      },
    });
  }

  const [{ registerListen }] = useRegisterListen({
    audioRef,
    videoElementRef,
    videoNowRef: wallpaperNowRef,
    refreshControl,
    refreshList,
    handleCheckoutVideo,
    updateControl,
    wallpaperId,
  });

  const handleInitVideo = useCallback(async () => {
    const { data } = await refreshStartup({ data: { wallpaperId } });

    if (data?.control) {
      setStartupControl(data.control);
    }

    if (data?.wallpaper) {
      renderWallpaper(data.wallpaper, data.control);
      return;
    }

    const controlNow = data.control;
    if (controlNow) {
      setStartupControl(controlNow);
    }

    const assignPlayId = controlNow?.wallpaperAssignPlay?.[wallpaperId]?.playId;
    const targetPlayId = assignPlayId ?? controlNow?.playId;

    if (typeof targetPlayId === 'number') {
      const detail = await refreshList({
        data: { id: targetPlayId, page: 1, pageSize: 1 },
      });
      const video = detail.data?.data?.[0];

      if (video) {
        renderWallpaper(video, controlNow);
      }
      return;
    }

    const listResult = await refreshList({
      data: { page: 1, pageSize: 1 },
    });
    const video = listResult.data?.data?.[0];

    if (video) {
      renderWallpaper(video, controlNow);
    }
  }, [refreshStartup, wallpaperId, refreshList, renderWallpaper]);

  // info 保存视频播放进度
  const handleBeforeUnload = useCallback(() => {
    if (videoElementRef.current && wallpaperDataRef.current) {
      if (wallpaperDataRef.current.wallpaperType === WallpaperTypeKeys.Video) {
        const currentTime = videoElementRef.current.currentTime;
        window.localStorage.setItem(
          LocalItemKey.WallpaperVideoCacheTime,
          JSON.stringify({
            [`${wallpaperNowRef.current}`]: currentTime.toString(),
          }),
        );
      }
    }
  }, [videoElementRef, wallpaperDataRef, wallpaperNowRef]);

  useEffect(() => {
    const unregisterListen = registerListen(wallpaperId);

    window.addEventListener('beforeunload', handleBeforeUnload);
    handleInitVideo();

    return () => {
      unregisterListen();
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallpaperId]);

  return (
    <Wrapper ref={videoRef}>
      <Suspense fallback={null}>
        {audioState &&
        audioState.wallpaperType === WallpaperTypeKeys.Image &&
        activeControl ? (
          audioState.animateType === AnimateTypeKeys.Static ? (
            <StaticPlayer
              wallpaperId={wallpaperId}
              control={activeControl}
              wallpaper={audioState}
            />
          ) : audioState.imageAudioType === MusicWallpaperTypeKeys.OnlyMusic ? (
            <StaticPlayer
              control={activeControl}
              wallpaper={audioState}
              wallpaperId={wallpaperId}
              audioSrc={audioState.imageAudioPath}
              updateAudio={(audio) => (audioRef.current = audio)}
              onEnd={controlNextVideo}
            />
          ) : (
            <AudioPlayer
              key={audioState.id}
              imgSrc={audioState.imagePath as string}
              audioSrc={audioState.imageAudioPath}
              onlyMusic={
                audioState.imageAudioType === MusicWallpaperTypeKeys.OnlyMusic
              }
              onEnd={controlNextVideo}
              updateAudio={(audio) => (audioRef.current = audio)}
              isVw
              control={activeControl}
              wallpaperId={wallpaperId}
            />
          )
        ) : null}
      </Suspense>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  width: 100vw;
  height: 100%;
  display: flex;
  justify-content: space-evenly;
  align-items: center;
  transition: opacity 0.5s ease;
  opacity: 1;
  video {
    width: 100%;
    height: 100%;
    object-fit: fill;
    transition: opacity 0.5s ease;
    opacity: 1;
  }
  video::-webkit-media-controls {
    display: none !important;
  }
  .fade-out {
    opacity: 0;
  }
  &.container-fade-out {
    opacity: 0;
  }
  .nplayer_poster_play {
    display: none;
  }
`;
