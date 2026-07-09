import React, {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import styled from 'styled-components';
import { useWallpaperMediaConfigContext } from '../../providers/WallpaperMediaConfigContext';
import { type DesktopWallpaperModel } from '../../apis/wallpaper';
import { DesktopPlayKeys } from '../../../videoDesktop/consts/desktopPlay';
import { DesktopPlayPattern } from '../../../videoDesktop/consts/desktopPlayPattern';
import { convertFilePath } from '../../utils/fileUrl';

// info 默认壁纸图片 — 通过 nodeServer 路由提供，局域网可直接访问
import { ManageApiUrl } from '../../../../../../main/utils/nodeServer/consts/pageRouter';
const defaultWallpaperSrc = ManageApiUrl.DefaultWallpaper;

// info 壁纸类型枚举
enum WallpaperTypeKeys {
  Video = 'video',
  Image = 'image',
}

// info 动效类型枚举
enum AnimateTypeKeys {
  Music = 'music',
  Static = 'static',
  Animate = 'animate',
}

// info 音乐壁纸类型枚举
enum MusicWallpaperTypeKeys {
  Desktop = 'desktop',
  AssignMusic = 'assignMusic',
  OnlyMusic = 'onlyMusic',
}

// info 懒加载静态图片播放器
const StaticPlayer = lazy(() =>
  import('../../../../components/staticPlayer').then((mod) => ({
    default: mod.StaticPlayer,
  })),
);

// info 懒加载音频播放器
const AudioPlayer = lazy(() =>
  import('../../../../components/audioPlayer').then((mod) => ({
    default: mod.AudioPlayer,
  })),
);

/**
 * 壁纸媒体渲染组件
 * 壁纸数据从后端获取，播放控制（播放/暂停/切换）由本地 localStorage 管理
 */
export const ManageWallpaperMedia = () => {
  // info 上下文：壁纸列表、本地播放控制、引用
  const {
    wallpaperId,
    control,
    updateControl,
    wallpaperList,
    currentWallpaper,
    audioRef,
    wallpaperNowRef,
    wallpaperDataRef,
    videoRef,
    videoElementRef,
  } = useWallpaperMediaConfigContext();

  // info 图片壁纸状态
  const [audioState, setAudioState] = useState<DesktopWallpaperModel>();
  // info renderWallpaper引用（用于useEffect中调用）
  const renderWallpaperRef = useRef<(video: DesktopWallpaperModel) => void>(
    () => {},
  );
  // info switchToNextVideo引用（解决循环依赖）
  const switchToNextVideoRef = useRef<() => void>(() => {});
  // info 上一次的playId（用于检测壁纸切换）
  const prevPlayIdRef = useRef<number | undefined>(undefined);
  // info 是否已完成首次渲染（独立标记，避免与playId effect竞争）
  const hasRenderedRef = useRef(false);
  // info 用户是否已与文档交互过（浏览器自动播放策略要求）
  const userInteractedRef = useRef(false);

  // info 监听文档首次交互，交互后恢复视频音量
  useEffect(() => {
    // info 已交互过则无需重复监听
    if (userInteractedRef.current) return;

    // info 用户交互后恢复音量
    const handleInteract = () => {
      if (userInteractedRef.current) return;
      userInteractedRef.current = true;
      // info 恢复当前视频的用户设定音量
      const videoEl = videoElementRef.current;
      if (videoEl) {
        const volume =
          control.playVolume && control.playVolume > 0
            ? control.playVolume / 100
            : 0;
        if (volume === 0) {
          videoEl.muted = true;
        } else {
          videoEl.muted = false;
          videoEl.volume = volume;
        }
      }
      // info 交互后只需一次，移除所有监听
      document.removeEventListener('click', handleInteract, true);
      document.removeEventListener('keydown', handleInteract, true);
      document.removeEventListener('touchstart', handleInteract, true);
    };

    // info 捕获阶段监听，确保比上层元素更早响应
    document.addEventListener('click', handleInteract, true);
    document.addEventListener('keydown', handleInteract, true);
    document.addEventListener('touchstart', handleInteract, true);

    return () => {
      document.removeEventListener('click', handleInteract, true);
      document.removeEventListener('keydown', handleInteract, true);
      document.removeEventListener('touchstart', handleInteract, true);
    };
  }, [control.playVolume, videoElementRef]);

  // info 清除视频元素
  const handleClearRef = useCallback(() => {
    if (videoElementRef.current) {
      try {
        videoElementRef.current.pause();
        videoElementRef.current.removeAttribute('src');
        videoElementRef.current.load();
      } catch {
        // info 忽略清除错误
      }
      if (videoElementRef.current.parentNode) {
        videoElementRef.current.parentNode.removeChild(videoElementRef.current);
      }
      videoElementRef.current = null;
    }
  }, [videoElementRef]);

  // info 注册视频（使用HTML5 video元素）
  const registerVideo = useCallback(
    async (videoSrc: string) => {
      if (!videoRef.current) return;

      // info 清除旧视频
      handleClearRef();

      // info 创建新video元素
      const videoEl = document.createElement('video');
      videoEl.style.width = '100%';
      videoEl.style.height = '100%';
      videoEl.style.objectFit = 'fill';
      // info autoplay + muted + playsInline 三者配合确保自动播放
      videoEl.autoplay = true;
      videoEl.muted = true;
      videoEl.playsInline = true;
      videoEl.loop = false;
      videoRef.current.appendChild(videoEl);
      videoElementRef.current = videoEl;

      // info 视频结束事件：切换到下一壁纸
      videoEl.onended = () => {
        switchToNextVideoRef.current();
      };

      // info 恢复音量内部函数
      const applyVolume = () => {
        if (!userInteractedRef.current) return;
        const volume =
          control.playVolume && control.playVolume > 0
            ? control.playVolume / 100
            : 0;
        if (volume === 0) {
          videoEl.muted = true;
        } else {
          videoEl.muted = false;
          videoEl.volume = volume;
        }
      };

      // info canplay 事件：视频可播放时触发播放
      videoEl.addEventListener(
        'canplay',
        () => {
          // info 静音状态下浏览器允许自动播放
          const playPromise = videoEl.play();
          if (playPromise) {
            playPromise
              .then(() => {
                // info 播放成功后，若用户已交互则恢复音量
                applyVolume();
              })
              .catch(() => {
                // info 自动播放被拦截，静音状态重试
                videoEl.muted = true;
                videoEl.play().catch(() => {});
              });
          }
        },
        { once: true },
      );

      // info 设置视频源（触发加载）
      videoEl.src = convertFilePath(videoSrc) ?? videoSrc;
    },
    [videoRef, videoElementRef, handleClearRef, control.playVolume],
  );

  // info 渲染壁纸（视频或图片）
  const renderWallpaper = useCallback(
    (video: DesktopWallpaperModel) => {
      wallpaperNowRef.current = video.id;
      wallpaperDataRef.current = video;

      if (video.wallpaperType === WallpaperTypeKeys.Image) {
        handleClearRef();
        audioRef.current = undefined;
        setAudioState(video);
      } else {
        setAudioState(undefined);
        audioRef.current = undefined;
        if (video.videoPath) {
          void registerVideo(video.videoPath);
        }
      }
    },
    [
      handleClearRef,
      registerVideo,
      audioRef,
      wallpaperNowRef,
      wallpaperDataRef,
    ],
  );

  // info 更新renderWallpaper引用
  renderWallpaperRef.current = renderWallpaper;

  // info 切换到下一壁纸（视频结束时调用，本地切换）
  const switchToNextVideo = useCallback(() => {
    const playId = wallpaperNowRef.current;
    const videoIndex = wallpaperList.findIndex((item) => playId === item.id);

    // info 获取下一壁纸（循环播放）
    let nextVideo: DesktopWallpaperModel | undefined;
    if (videoIndex === -1 || videoIndex === wallpaperList.length - 1) {
      nextVideo = wallpaperList[0];
    } else {
      nextVideo = wallpaperList[videoIndex + 1];
    }

    if (nextVideo) {
      // info 更新本地播放控制
      updateControl({
        playId: nextVideo.id,
        playVideoPath: nextVideo.videoPath,
      });
      renderWallpaper(nextVideo);
    }
  }, [wallpaperList, updateControl, renderWallpaper, wallpaperNowRef]);

  // info 更新switchToNextVideo引用
  switchToNextVideoRef.current = switchToNextVideo;

  // info 初始化壁纸：当 currentWallpaper 从后端加载完成后渲染
  // info 使用独立的 hasRenderedRef 标记，不依赖 prevPlayIdRef 避免与 playId effect 竞争
  useEffect(() => {
    if (currentWallpaper && !hasRenderedRef.current) {
      hasRenderedRef.current = true;
      prevPlayIdRef.current = currentWallpaper.id;
      renderWallpaper(currentWallpaper);
    }
  }, [currentWallpaper, renderWallpaper]);

  // info 当前播放状态
  const playStatus = control.playStatus;

  // info 监听播放状态变化（播放/暂停控制，纯本地）
  useEffect(() => {
    if (!playStatus) return;
    const audio = audioRef.current;
    const videoEl = videoElementRef.current;

    if (playStatus === DesktopPlayKeys.Pause) {
      audio?.pause();
      videoEl?.pause();
    } else {
      // info 恢复播放时若被自动播放策略拦截，静音后重试
      const audioPlay = audio?.play();
      if (audioPlay) {
        audioPlay.catch(() => {});
      }
      const videoPlay = videoEl?.play();
      if (videoPlay) {
        videoPlay.catch(() => {
          // info 带音频被拦截，临时静音重试（用户交互后会恢复）
          if (videoEl && !videoEl.muted) {
            videoEl.muted = true;
            videoEl.play().catch(() => {});
          }
        });
      }
    }
  }, [playStatus, audioRef, videoElementRef]);

  // info 当前播放ID
  const currentPlayId = control.playId;

  // info 监听playId变化（上一壁纸/下一壁纸控制，本地切换）
  useEffect(() => {
    if (currentPlayId === undefined) return;
    if (prevPlayIdRef.current === currentPlayId) return;

    // info 首次渲染由 init effect 处理，此处仅记录 playId 并跳过
    if (!hasRenderedRef.current) {
      prevPlayIdRef.current = currentPlayId;
      return;
    }

    prevPlayIdRef.current = currentPlayId;

    // info 从壁纸列表中查找并切换
    const video = wallpaperList.find((item) => item.id === currentPlayId);
    if (video) {
      renderWallpaperRef.current(video);
    }
  }, [currentPlayId, wallpaperList]);

  // info 音量控制
  const playVolume = control.playVolume;

  useEffect(() => {
    const videoEl = videoElementRef.current;
    if (videoEl) {
      const volume = playVolume && playVolume > 0 ? playVolume / 100 : 0;
      if (volume === 0) {
        videoEl.muted = true;
      } else {
        videoEl.muted = false;
        videoEl.volume = volume;
      }
    }
  }, [playVolume, videoElementRef]);

  // info 构造兼容 StaticPlayer/AudioPlayer 的 control 对象
  const playerControl = useMemo(
    () => ({
      playStatus,
      playVolume,
      playId: control.playId,
      playVideoPath: control.playVideoPath,
      playPattern: DesktopPlayPattern.Cycle,
      quickLock: false,
      wallpaperPlayerListPattern: 'initPlayer' as const,
    }),
    [playStatus, playVolume, control.playId, control.playVideoPath],
  );

  return (
    <Wrapper ref={videoRef}>
      {/* 未配置壁纸时展示默认壁纸 */}
      {!currentWallpaper && (
        <DefaultWallpaper src={defaultWallpaperSrc} alt="默认壁纸" />
      )}
      <Suspense fallback={null}>
        {audioState && audioState.wallpaperType === WallpaperTypeKeys.Image ? (
          audioState.animateType === AnimateTypeKeys.Static ? (
            <StaticPlayer
              wallpaperId={wallpaperId}
              control={playerControl}
              wallpaper={audioState}
              imgSrc={convertFilePath(audioState.imagePath)}
            />
          ) : audioState.imageAudioType === MusicWallpaperTypeKeys.OnlyMusic ? (
            <StaticPlayer
              control={playerControl}
              wallpaper={audioState}
              wallpaperId={wallpaperId}
              imgSrc={convertFilePath(audioState.imagePath)}
              audioSrc={convertFilePath(audioState.imageAudioPath)}
              updateAudio={(audio) => (audioRef.current = audio)}
              onEnd={switchToNextVideo}
            />
          ) : (
            <AudioPlayer
              key={audioState.id}
              imgSrc={convertFilePath(audioState.imagePath as string) ?? ''}
              audioSrc={convertFilePath(audioState.imageAudioPath)}
              onlyMusic={
                audioState.imageAudioType === MusicWallpaperTypeKeys.OnlyMusic
              }
              onEnd={switchToNextVideo}
              updateAudio={(audio) => {
                // info AudioPlayer返回ThreeAuto类型，需要断言存储到audioRef
                audioRef.current = audio as unknown as HTMLAudioElement;
              }}
              isVw
              control={playerControl}
              wallpaperId={wallpaperId}
            />
          )
        ) : null}
      </Suspense>
    </Wrapper>
  );
};

// info 默认壁纸图片样式（铺满容器，作为底层背景）
const DefaultWallpaper = styled.img`
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  pointer-events: none;
  z-index: 0;
`;

// info 壁纸媒体容器样式
const Wrapper = styled.div`
  position: relative;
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
