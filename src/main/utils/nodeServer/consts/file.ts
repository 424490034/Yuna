// info 封面获取格式支持
import { ImageTypes } from '../../../../renderer/src/consts/images';
import { VideoTypes } from '../../../../renderer/src/consts/video';

export const CoverMusicType = [VideoTypes.Mp3, VideoTypes.Wmv, VideoTypes.Flac];

export const CoverVideoType = [
  VideoTypes.Flv,
  VideoTypes.Mp4,
  VideoTypes.Mkv,
  VideoTypes.Wav,
  VideoTypes.M3u8,
];

export const CoverImagesType = [
  ImageTypes.Awebp,
  ImageTypes.Gif,
  ImageTypes.Jpg,
  ImageTypes.Png,
  ImageTypes.Webp,
  ImageTypes.Jpeg,
];
