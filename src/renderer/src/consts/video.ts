export enum VideoTypes {
  Flv = '.flv',
  Mp4 = '.mp4',
  Wmv = '.wmv',
  Rm = '.rm',
  Mov = '.mov',
  Mpeg = '.mpeg',
  Avi = '.avi',
  Rmvb = '.rmvb',
  Ts = '.ts',
  Ast = '.ast',
  Mpg = '.mpg',
  Webm = '.webm',
  Mkv = '.mkv',
  M3u8 = '.m3u8',
  Wm = '.wm',
  Asx = '.asx',
  Ram = '.ram',
  Mpe = '.mpe',
  Vob = '.vob',
  dat = '.dat',
  Mp4v = '.mp4v',
  M4v = '.m4v',
  M4s = '.m4s',
  F4v = '.f4v',
  Mxf = '.mxf',
  Qt = '.qt',
  Ogg = '.ogg',
  // info 音频相关
  Mp3 = '.mp3',
  M4a = '.m4a',
  Wav = '.wav',
  Flac = '.flac',
  // info 图片相关
  Png = '.png',
  Jpg = '.jpg',
  Jpeg = '.jpeg',
  Webp = '.webp',
}

export const UploadAudioType = [VideoTypes.Mp3, VideoTypes.M4a, VideoTypes.Wav];

export const UploadVideoAccept =
  '.flv,.mp4,.m3u8,.mkv,.avi,.wmv,.mp3,.m4s,.mov,.flac';

export const UploadFileSelectAccept = 'flv,mp4,m3u8,mkv,avi,wmv,mp3,mov,flac';

export const UploadVideoType = [
  VideoTypes.Flv,
  VideoTypes.Mp4,
  VideoTypes.Mkv,
  VideoTypes.Wav,
  VideoTypes.Wmv,
  VideoTypes.M4s,
  VideoTypes.Mov,
  VideoTypes.Flac,
];

export const VideoPlayerType = [
  VideoTypes.Flv,
  VideoTypes.Mp4,
  VideoTypes.Mkv,
  VideoTypes.Wav,
  VideoTypes.Wmv,
  VideoTypes.M3u8,
];

export type FormatVideoSelectType =
  | VideoTypes.Mp4
  | VideoTypes.Flv
  | VideoTypes.M3u8
  | VideoTypes.Mkv
  | VideoTypes.Avi
  | VideoTypes.Wmv
  | VideoTypes.Flac
  | VideoTypes.Mp3;

export const FormatVideoType = [
  VideoTypes.Mp4,
  VideoTypes.Flv,
  VideoTypes.M3u8,
  VideoTypes.Mkv,
  VideoTypes.Avi,
  VideoTypes.Wmv,
  VideoTypes.Mp3,
  VideoTypes.Flac,
];

export const FormatMusicType = [
  VideoTypes.Mp3,
  VideoTypes.Wmv,
  VideoTypes.Flac,
];

export const DesktopVideoType = [
  VideoTypes.Flv,
  VideoTypes.Mp4,
  VideoTypes.Mkv,
  VideoTypes.Wav,
  VideoTypes.M3u8,
];
