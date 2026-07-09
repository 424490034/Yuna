import { VideoTypes } from '../../../consts/video';

export const SupportVideoTypes = [
  VideoTypes.Flv,
  VideoTypes.Mp4,
  VideoTypes.Mkv,
  VideoTypes.M3u8,
];

export const SupportImageTypes = [
  VideoTypes.Png,
  VideoTypes.Jpg,
  VideoTypes.Jpeg,
  VideoTypes.Webp,
];

export const SupportMusicTypes = [
  VideoTypes.Mp3,
  VideoTypes.Wmv,
  VideoTypes.Flac,
];

export const SupportAllTypes = [
  ...SupportVideoTypes,
  ...SupportImageTypes,
  ...SupportMusicTypes,
];
