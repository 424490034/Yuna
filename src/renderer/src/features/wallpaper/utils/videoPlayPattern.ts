import { DesktopWallpaperModel } from '../../../../../main/utils/nodeServer/types/desktopWallpaper';
import { DesktopVideoPlayControlType } from '../../../../../main/utils/nodeServer/types/desktopWallpaper/desktopVideoPlayControl';
import { ThreeAuto } from '../../../components/audioPlayer';
import { DesktopPlayPattern } from '../../videoDesktop/consts/desktopPlayPattern';

type VideoPlayPatternProps = {
  control: DesktopVideoPlayControlType;
  videoList: DesktopWallpaperModel[];
  handleCheckoutVideo: (video: DesktopWallpaperModel) => void;
  videoElementRef: React.MutableRefObject<HTMLVideoElement | null>;
  audioRef: React.MutableRefObject<ThreeAuto | HTMLAudioElement | undefined>;
  wallpaperNowRef: React.MutableRefObject<number | undefined>;
};

// info 单个循环
function SingleCyclePlay({ videoElementRef, audioRef }: VideoPlayPatternProps) {
  if (audioRef.current) {
    if ((audioRef.current as ThreeAuto).setLoop) {
      (audioRef.current as ThreeAuto).setLoop(true);
    } else {
      (audioRef.current as HTMLAudioElement).loop = true;
    }
    audioRef.current.play();
  } else {
    if (videoElementRef.current) {
      videoElementRef.current.loop = true;
      videoElementRef.current.play();
    }
  }
}

// info 循环播放
function CyclePlay({
  control,
  videoList,
  handleCheckoutVideo,
  wallpaperNowRef,
}: VideoPlayPatternProps) {
  const playId = wallpaperNowRef.current ?? control.playId;

  const videoIndex = videoList.findIndex((item) => playId === item.id);

  if (videoIndex === -1 || videoIndex === videoList.length - 1) {
    handleCheckoutVideo(videoList[0]);
  } else {
    handleCheckoutVideo(videoList[videoIndex + 1]);
  }
}

// info 顺序播放
function SortOrderPlay({
  control,
  videoList,
  handleCheckoutVideo,
  wallpaperNowRef,
}: VideoPlayPatternProps) {
  const playId = wallpaperNowRef.current ?? control.playId;
  const videoIndex = videoList.findIndex((item) => playId === item.id);

  if (videoIndex === -1 || videoIndex === videoList.length - 1) {
    return;
  } else {
    handleCheckoutVideo(videoList[videoIndex + 1]);
  }
}

// info 随机播放
function RandomPlay({ videoList, handleCheckoutVideo }: VideoPlayPatternProps) {
  const randomIndex = Math.floor(Math.random() * videoList.length);
  const video = videoList[randomIndex];

  handleCheckoutVideo(video);
}

export const videoPlayPattern = ({
  audioRef,
  control,
  videoList,
  handleCheckoutVideo,
  videoElementRef,
  wallpaperNowRef,
}: VideoPlayPatternProps) => {
  if (videoElementRef.current) {
    videoElementRef.current.loop = false;
  }

  const handout = {
    [DesktopPlayPattern.SingleCycle]: SingleCyclePlay,
    [DesktopPlayPattern.Cycle]: CyclePlay,
    [DesktopPlayPattern.Random]: RandomPlay,
    [DesktopPlayPattern.SortOrder]: SortOrderPlay,
  };

  const func = handout[control.playPattern];

  func?.({
    audioRef,
    control,
    videoList,
    handleCheckoutVideo,
    videoElementRef,
    wallpaperNowRef,
  });
};
