import { useCallback } from 'react';
import { DesktopVideoPlayControlType } from '../../../../../main/utils/nodeServer/types/desktopWallpaper/desktopVideoPlayControl';
import { IpcMainKey } from '../../../consts/ipcRenderer';
import { AxiosPromise, AxiosRequestConfig } from 'axios';
import { WallpaperQueryResponse } from '../../../../../main/utils/nodeServer/server/wallpaper/query';
import { DesktopPlayKeys } from '../../videoDesktop/consts/desktopPlay';
import { DesktopWallpaperModel } from '../../../../../main/utils/nodeServer/types/desktopWallpaper';
import { WallpaperEditControlRequest } from '../../../../../main/utils/nodeServer/server/wallpaper/editControl';
import { ThreeAuto } from '../../../components/audioPlayer';

export type RegisterListenProps = {
  wallpaperId: string;
  audioRef: React.MutableRefObject<ThreeAuto | HTMLAudioElement | undefined>;
  videoNowRef: React.MutableRefObject<number | undefined>;
  videoElementRef: React.MutableRefObject<HTMLVideoElement | null>;
  refreshControl: () => AxiosPromise<DesktopVideoPlayControlType>;
  refreshList: () => AxiosPromise<WallpaperQueryResponse>;
  handleCheckoutVideo: (video: DesktopWallpaperModel) => void;
  updateControl: (
    config?: AxiosRequestConfig<WallpaperEditControlRequest> | undefined,
  ) => void;
};

type RegisterListenReturn = [
  {
    lastVideo: (videoId?: number) => void;
    nextVideo: (videoId?: number) => void;
    registerListen: (wallpaperId: string) => () => void;
  },
];

export function useRegisterListen({
  videoElementRef,
  audioRef,
  videoNowRef,
  refreshControl,
  refreshList,
  handleCheckoutVideo,
  wallpaperId,
}: RegisterListenProps): RegisterListenReturn {
  const controlLastVideo = useCallback(
    async (videoId?: number) => {
      const {
        data: { data: videoList },
      } = await refreshList();

      const videoIndex = videoList.findIndex((item) => videoId === item.id);

      if (videoIndex === -1) {
        handleCheckoutVideo(videoList[0]);
      } else {
        if (videoList[videoIndex - 1]) {
          handleCheckoutVideo(videoList[videoIndex - 1]);
        } else {
          handleCheckoutVideo(videoList[videoList.length - 1]);
        }
      }
    },
    [handleCheckoutVideo, refreshList],
  );

  const controlNextVideo = useCallback(
    async (videoId?: number) => {
      const {
        data: { data: videoList },
      } = await refreshList();

      const videoIndex = videoList.findIndex((item) => videoId === item.id);

      if (videoIndex === -1) {
        handleCheckoutVideo(videoList[0]);
      } else {
        if (videoList[videoIndex + 1]) {
          handleCheckoutVideo(videoList[videoIndex + 1]);
        } else {
          handleCheckoutVideo(videoList[0]);
        }
      }
    },
    [handleCheckoutVideo, refreshList],
  );

  const controlThePlayOrPause = useCallback(
    (playStatus: DesktopPlayKeys) => {
      const audio = audioRef.current;
      // info 音频
      if (audio) {
        if (playStatus === DesktopPlayKeys.Pause) {
          audio.pause();
        } else {
          audio.play();
        }
        return;
      }
      // info 视频
      const videoElement = videoElementRef.current;
      if (videoElement) {
        if (playStatus === DesktopPlayKeys.Pause) {
          videoElement.pause();
        } else {
          videoElement.play();
        }
      }
    },
    [audioRef, videoElementRef],
  );

  const controlTheDuration = useCallback(
    (type: 'next' | 'back') => {
      const videoElement = videoElementRef.current;
      const audio = audioRef.current;
      // info 音频
      if (audio) {
        if ((audio as ThreeAuto).setVolume) {
          return;
        } else {
          // info 仅适用静态壁纸+音频
          const audioElement = audio as HTMLAudioElement;
          if (type === 'next') {
            // 快进 30 秒
            audioElement.currentTime += 30;
            // 如果播放时间超出总时长，设置为最大时长
            if (audioElement.currentTime > audioElement.duration) {
              audioElement.currentTime = audioElement.duration - 1;
            }
          } else if (type === 'back') {
            // 后退 30 秒
            audioElement.currentTime -= 30;
            // 如果播放时间小于 0，设置为 0
            if (audioElement.currentTime < 0) {
              audioElement.currentTime = 0;
            }
          }
        }
        return;
      }

      if (videoElement) {
        if (type === 'next') {
          videoElement.currentTime += 30;
        } else if (type === 'back') {
          videoElement.currentTime -= 30;
        }
      }
    },
    [audioRef, videoElementRef],
  );

  const controlTheVolume = useCallback(
    (control: DesktopVideoPlayControlType) => {
      const audio = audioRef.current;

      const controlVolume =
        control?.wallpaperVolumes?.[wallpaperId] ?? control.playVolume;

      // info 音频
      if (audio) {
        const volume =
          controlVolume && controlVolume > 0 ? controlVolume / 100 : 0;

        if ((audio as ThreeAuto).setVolume) {
          (audio as ThreeAuto)?.setVolume(volume); //音量
        } else {
          // info 仅适用静态壁纸+音频
          const audioElement = audio as HTMLAudioElement;
          if (volume === 0) {
            audioElement.muted = true;
            audioElement.volume = 0;
          } else {
            audioElement.muted = false;
            audioElement.volume = volume;
          }
        }
        return;
      }
      const videoElement = videoElementRef.current;

      if (videoElement) {
        const volume =
          controlVolume && controlVolume > 0 ? controlVolume / 100 : 0;

        if (volume === 0) {
          videoElement.muted = true;
        } else {
          videoElement.muted = false;
          videoElement.volume = volume;
        }
      }
    },
    [audioRef, videoElementRef, wallpaperId],
  );

  // info 全局监听音量调节
  const handleVolumeAdjust = useCallback(() => {
    return window.electron?.ipcRenderer.on(
      IpcMainKey.WallpaperVideoMuted,
      async (arg) => {
        const firstParam = (arg as unknown[])?.[0];

        // info 兜底通道:主进程重试耗尽后直接下发0-1音量，不依赖store音量值
        if (typeof firstParam === 'number') {
          controlTheVolume({
            playVolume: firstParam * 100,
          } as DesktopVideoPlayControlType);
          return;
        }

        const { data: control } = await refreshControl();

        controlTheVolume(control);
      },
    );
  }, [controlTheVolume, refreshControl]);

  const handleLastVideo = useCallback(() => {
    return window.electron?.ipcRenderer.on(
      IpcMainKey.WallpaperVideoLastCheckout,
      async () => {
        controlLastVideo(videoNowRef.current);
      },
    );
  }, [controlLastVideo, videoNowRef]);

  const handleNextVideo = useCallback(() => {
    return window.electron?.ipcRenderer.on(
      IpcMainKey.WallpaperVideoNextCheckout,
      async () => {
        controlNextVideo(videoNowRef.current);
      },
    );
  }, [controlNextVideo, videoNowRef]);

  const handlePlayOrPauseVideo = useCallback(() => {
    return window.electron?.ipcRenderer.on(
      IpcMainKey.WallpaperVideoPlayOrPause,
      async (arg) => {
        const playStatus = (arg as unknown[])?.[0] as DesktopPlayKeys;

        controlThePlayOrPause(playStatus);
      },
    );
  }, [controlThePlayOrPause]);

  const handleVideoAssignedPlay = useCallback(() => {
    return window.electron?.ipcRenderer.on(
      IpcMainKey.WallpaperVideoAssignedPlay,
      async (arg) => {
        const video = (arg as unknown[])?.[0] as DesktopWallpaperModel;
        handleCheckoutVideo(video);
      },
    );
  }, [handleCheckoutVideo]);

  // info 监听指定窗口音量条件
  const handleRegisterVolume = useCallback(
    (wallpaperId: string) => {
      return window.electron?.ipcRenderer.on(
        IpcMainKey.AssignWallpaperVideoMuted,
        async (arg) => {
          const mainId = (arg as unknown[])?.[0] as string;

          const volume = (arg as unknown[])?.[1] as string;

          if (mainId === wallpaperId) {
            controlTheVolume({
              playVolume: +volume,
            } as DesktopVideoPlayControlType);
          }
        },
      );
    },
    [controlTheVolume],
  );

  // info 监听指定窗口快进后退操作
  const handleRegisterBackOrFastForward = useCallback(() => {
    return window.electron?.ipcRenderer.on(
      IpcMainKey.WallpaperVideoFastForwardOrBack,
      async (arg) => {
        const type = (arg as unknown[])?.[0] as 'next' | 'back';
        controlTheDuration(type);
      },
    );
  }, [controlTheDuration]);

  // info 注册监听 - 监听合辑切换操作
  const handleRegisterPlayerListCheck = useCallback(() => {
    return window.electron?.ipcRenderer.on(
      IpcMainKey.WallpaperVideoPlayerListCheckout,
      async (arg) => {
        const playId = (arg as unknown[])?.[0] as string;

        const {
          data: { data: videoList },
        } = await refreshList();

        if (playId) {
          const assignVideo = videoList.find((res) => res.id === +playId);

          if (assignVideo) {
            handleCheckoutVideo(assignVideo);
          } else {
            const video = videoList[0];

            handleCheckoutVideo(video);
          }
        } else {
          const video = videoList[0];

          handleCheckoutVideo(video);
        }
      },
    );
  }, [handleCheckoutVideo, refreshList]);

  // info 注册监听 - 用于后台通知进行对应操作
  const handleRegisterListen = useCallback(
    (wallpaperId: string) => {
      const cleanupList = [
        handleVolumeAdjust(),
        handleNextVideo(),
        handleLastVideo(),
        handlePlayOrPauseVideo(),
        handleVideoAssignedPlay(),
        handleRegisterVolume(wallpaperId),
        handleRegisterPlayerListCheck(),
        handleRegisterBackOrFastForward(),
      ];

      return () => {
        cleanupList.forEach((cleanup) => cleanup?.());
      };
    },
    [
      handleLastVideo,
      handleNextVideo,
      handlePlayOrPauseVideo,
      handleRegisterBackOrFastForward,
      handleRegisterPlayerListCheck,
      handleRegisterVolume,
      handleVideoAssignedPlay,
      handleVolumeAdjust,
    ],
  );

  return [
    {
      registerListen: handleRegisterListen,

      lastVideo: controlLastVideo,
      nextVideo: controlNextVideo,
    },
  ];
}
