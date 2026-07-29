import { AxiosPromise } from 'axios';
import { DesktopVideoPlayControlType } from '../../../../../main/utils/nodeServer/types/desktopWallpaper/desktopVideoPlayControl';
import { useCallback, useRef } from 'react';
import { WallpaperQueryResponse } from '../../../../../main/utils/nodeServer/server/wallpaper/query';
import { DesktopWallpaperModel } from '../../../../../main/utils/nodeServer/types/desktopWallpaper';
import { videoPlayPattern } from '../utils/videoPlayPattern';
import { ThreeAuto } from '../../../components/audioPlayer';
import { LocalItemKey } from '../../../consts/localItemKey';

type PlayerInstance = InstanceType<typeof import('nplayer').default>;

type FlvPlayer = {
  attachMediaElement: (video: HTMLVideoElement) => void;
  load: () => void;
  play: () => void;
  destroy: () => void;
  pause?: () => void;
};

type VideoPlayProps = {
  audioRef: React.MutableRefObject<ThreeAuto | HTMLAudioElement | undefined>;
  videoRef: React.RefObject<HTMLDivElement | null>;
  videoElementRef: React.MutableRefObject<HTMLVideoElement | null>;
  refreshControl: () => AxiosPromise<DesktopVideoPlayControlType>;
  refreshList: () => AxiosPromise<WallpaperQueryResponse>;
  handleCheckoutVideo: (video: DesktopWallpaperModel) => void;
  wallpaperId: string;
  wallpaperNowRef: React.MutableRefObject<number | undefined>;
};

type VideoPlayReturn = [
  {
    playerRef: React.MutableRefObject<PlayerInstance | null>;
  },
  {
    registerVideo: (
      initVideoSrc: string,
      onReady?: () => void,
      controlOverride?: DesktopVideoPlayControlType,
    ) => void;
    controlNextVideo: () => void;
    handleClearRef: () => void;
  },
];
export function useVideoPlay({
  audioRef,
  videoRef,
  videoElementRef,
  refreshControl,
  refreshList,
  handleCheckoutVideo,
  wallpaperId,
  wallpaperNowRef,
}: VideoPlayProps): VideoPlayReturn {
  const playerRef = useRef<PlayerInstance | null>(null);
  const hlsRef = useRef<import('hls.js').default | null>(null);
  const flvRef = useRef<FlvPlayer | null>(null);

  const handleClearRef = useCallback(() => {
    // 先尝试暂停视频，避免残留播放状态
    if (videoElementRef.current) {
      try {
        videoElementRef.current.pause();
        videoElementRef.current.removeAttribute('src');
        videoElementRef.current.load();
      } catch {
        // 忽略暂停错误
      }
    }

    // 销毁外部流（HLS/FLV），避免系统级控制仍作用于旧视频会话
    if (hlsRef.current) {
      try {
        hlsRef.current.destroy();
      } catch {
        // 忽略销毁错误
      }
      hlsRef.current = null;
    }
    if (flvRef.current) {
      try {
        flvRef.current.destroy();
      } catch {
        // 忽略销毁错误
      }
      flvRef.current = null;
    }

    // 移除并清空 video 元素引用（无论播放器是否存在）
    if (videoElementRef.current && videoElementRef.current.parentNode) {
      try {
        videoElementRef.current.parentNode.removeChild(videoElementRef.current);
      } catch {
        // 忽略移除错误
      }
      videoElementRef.current = null;
    } else {
      videoElementRef.current = null;
    }

    // 释放播放器实例
    if (playerRef.current) {
      try {
        playerRef.current.dispose();
      } catch {
        // 忽略释放错误
      }
      playerRef.current = null;
    }
  }, [videoElementRef]);

  const controlNextVideo = useCallback(async () => {
    const { data: control } = await refreshControl();

    const {
      data: { data: videoList },
    } = await refreshList();

    videoPlayPattern({
      audioRef,
      control,
      videoList,
      handleCheckoutVideo,
      videoElementRef,
      wallpaperNowRef,
    });
  }, [
    audioRef,
    handleCheckoutVideo,
    refreshControl,
    refreshList,
    videoElementRef,
    wallpaperNowRef,
  ]);

  const playM3u8 = useCallback(async (initVideoSrc: string) => {
    const player = playerRef.current;

    if (!player) {
      return;
    }

    const { default: Hls } = await import('hls.js');
    const hls = new Hls();
    hlsRef.current = hls;
    hls.attachMedia(player.video);
    hls.on(Hls.Events.MEDIA_ATTACHED, function () {
      hlsRef.current?.loadSource(initVideoSrc);
    });
    player.play();
  }, []);

  const playFlv = useCallback(async (initVideoSrc: string) => {
    const player = playerRef.current;

    if (!player) {
      return;
    }

    const { default: Flv } = await import('flv.js');
    const flvPlayer = Flv.createPlayer({
      type: 'flv',
      url: initVideoSrc,
    }) as FlvPlayer;
    flvRef.current = flvPlayer;
    flvPlayer.attachMediaElement(player.video);
    flvPlayer.load();
    flvPlayer.play();
  }, []);

  const videoPlay = useCallback(
    async (videoType: 'm3u8' | 'flv' | 'init', initVideoSrc: string) => {
      const player = playerRef.current;

      if (!player) {
        return;
      }

      if (videoType === 'm3u8') {
        await playM3u8(initVideoSrc);
      } else if (videoType === 'flv') {
        await playFlv(initVideoSrc);
      }
      player.play();
    },
    [playFlv, playM3u8],
  );

  const handleRegisterVideo = useCallback(
    async (
      initVideoSrc: string,
      onReady?: () => void,
      controlOverride?: DesktopVideoPlayControlType,
    ) => {
      if (!videoRef.current) {
        return;
      }
      const control = controlOverride ?? (await refreshControl()).data;

      let player = playerRef.current;

      if (!player) {
        const { default: Player } = await import('nplayer');
        playerRef.current = new Player({
          src: initVideoSrc,
          controls: [],
        });
      } else {
        player.updateOptions({
          src: initVideoSrc,
        });
      }

      const controlVolume =
        control?.wallpaperVolumes?.[wallpaperId] ?? control.playVolume;

      player = playerRef.current;

      if (!player) {
        return;
      }

      if (controlVolume === 0) {
        player.muted = true;
      } else {
        const volume =
          controlVolume && controlVolume > 0 ? controlVolume / 100 : 0;
        player.muted = false;
        player.volume = volume;
      }

      // info 检查当前视频是否存在缓存时间
      const cacheTimeJson = window.localStorage.getItem(
        LocalItemKey.WallpaperVideoCacheTime,
      );

      if (cacheTimeJson) {
        const cacheTime = JSON.parse(cacheTimeJson);
        if (cacheTime[`${wallpaperNowRef.current}`]) {
          player.currentTime = parseFloat(
            cacheTime[`${wallpaperNowRef.current}`],
          );
        }
      }

      window.localStorage.removeItem(LocalItemKey.WallpaperVideoCacheTime);

      videoElementRef.current = player.video;

      // info 视频就绪事件：loadeddata/canplay 只触发一次，通知外部隐藏占位
      const readyHandler = () => {
        if (onReady) {
          onReady();
        }
      };
      player.video.addEventListener('loadeddata', readyHandler, { once: true });
      player.video.addEventListener('canplay', readyHandler, { once: true });

      player.mount(videoRef.current);
      const videoType = initVideoSrc.slice(initVideoSrc.lastIndexOf('.') + 1);
      const { EVENT } = await import('nplayer');
      player.removeAllListeners();
      player.on(EVENT.ENDED, () => {
        const func = () => {
          controlNextVideo();
        };

        func();
      });

      await videoPlay(videoType as 'm3u8' | 'flv', initVideoSrc);
    },
    [
      controlNextVideo,
      refreshControl,
      videoElementRef,
      videoPlay,
      videoRef,
      wallpaperId,
      wallpaperNowRef,
    ],
  );

  return [
    {
      playerRef,
    },
    {
      registerVideo: handleRegisterVideo,
      controlNextVideo,
      handleClearRef,
    },
  ];
}
