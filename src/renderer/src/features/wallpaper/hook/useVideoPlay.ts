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
  // info 播放会话代际令牌，异步切换期间有新会话或清理时作废旧流程
  const sessionRef = useRef(0);

  // info 销毁当前外部流实例（HLS/FLV），避免切换节目时残留管线
  const destroyExternalStreams = useCallback(() => {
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
  }, []);

  const handleClearRef = useCallback(() => {
    // info 作废进行中的异步播放注册，避免清理后继续创建播放器
    sessionRef.current += 1;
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
    destroyExternalStreams();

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
  }, [videoElementRef, destroyExternalStreams]);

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

  const playM3u8 = useCallback(
    async (initVideoSrc: string, sessionId: number) => {
      const player = playerRef.current;

      if (!player) {
        return;
      }

      const { default: Hls } = await import('hls.js');
      // info 异步加载期间播放器已切换、销毁或有新会话时放弃创建，避免遗留管线
      if (sessionId !== sessionRef.current || playerRef.current !== player) {
        return;
      }
      destroyExternalStreams();
      const hls = new Hls();
      hlsRef.current = hls;
      hls.attachMedia(player.video);
      hls.on(Hls.Events.MEDIA_ATTACHED, function () {
        // info 仅当实例与会话仍有效时加载地址，避免旧回调污染新实例
        if (hlsRef.current === hls && sessionId === sessionRef.current) {
          hls.loadSource(initVideoSrc);
        }
      });
      player.play();
    },
    [destroyExternalStreams],
  );

  const playFlv = useCallback(
    async (initVideoSrc: string, sessionId: number) => {
      const player = playerRef.current;

      if (!player) {
        return;
      }

      const { default: Flv } = await import('flv.js');
      // info 异步加载期间播放器已切换、销毁或有新会话时放弃创建，避免遗留管线
      if (sessionId !== sessionRef.current || playerRef.current !== player) {
        return;
      }
      destroyExternalStreams();
      const flvPlayer = Flv.createPlayer({
        type: 'flv',
        url: initVideoSrc,
      }) as FlvPlayer;
      flvRef.current = flvPlayer;
      flvPlayer.attachMediaElement(player.video);
      flvPlayer.load();
      flvPlayer.play();
    },
    [destroyExternalStreams],
  );

  const videoPlay = useCallback(
    async (
      videoType: 'm3u8' | 'flv' | 'init',
      initVideoSrc: string,
      sessionId: number,
    ) => {
      const player = playerRef.current;

      if (!player) {
        return;
      }

      if (videoType === 'm3u8') {
        await playM3u8(initVideoSrc, sessionId);
      } else if (videoType === 'flv') {
        await playFlv(initVideoSrc, sessionId);
      }
      // info 异步流加载完成后若会话已切换则不再触发播放
      if (sessionId !== sessionRef.current || playerRef.current !== player) {
        return;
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
      // info 开启新的播放会话，作废仍在等待中的旧注册流程
      const sessionId = sessionRef.current + 1;
      sessionRef.current = sessionId;
      if (!videoRef.current) {
        return;
      }
      // info 切换节目前先销毁旧的外部流实例，避免长时间轮播累积 Hls/Flv 管线
      destroyExternalStreams();
      const control = controlOverride ?? (await refreshControl()).data;
      // info 请求期间壁纸已销毁或会话已切换时终止，避免继续创建播放器
      if (sessionId !== sessionRef.current || !videoRef.current) {
        return;
      }

      let player = playerRef.current;

      if (!player) {
        const { default: Player } = await import('nplayer');
        // info 异步加载期间壁纸已销毁或会话已切换时终止，避免遗留播放器实例
        if (sessionId !== sessionRef.current || !videoRef.current) {
          return;
        }
        playerRef.current = new Player({
          src: initVideoSrc,
          controls: [],
        });
      } else {
        player.updateOptions({
          src: initVideoSrc,
        });
      }

      if (sessionId !== sessionRef.current) {
        return;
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
      // info 异步加载期间会话已切换或玩家实例已变化时停止挂载事件
      if (sessionId !== sessionRef.current || playerRef.current !== player) {
        return;
      }
      player.removeAllListeners();
      player.on(EVENT.ENDED, () => {
        const func = () => {
          controlNextVideo();
        };

        func();
      });

      await videoPlay(videoType as 'm3u8' | 'flv', initVideoSrc, sessionId);
    },
    [
      controlNextVideo,
      destroyExternalStreams,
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
