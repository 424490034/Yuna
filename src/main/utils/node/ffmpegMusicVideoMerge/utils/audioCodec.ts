import path from 'path';

export function audioCodecConfig(audioSrc: string) {
  // 获取音频文件后缀
  const audioExt = path.extname(audioSrc).toLowerCase();

  // 根据后缀选择编码器
  let audioCodec;
  if (audioExt === '.flac') {
    audioCodec = 'flac'; // 无损格式
  } else if (audioExt === '.aac' || audioExt === '.m4a') {
    audioCodec = 'aac'; // MP4 兼容格式
  } else if (audioExt === '.mp3') {
    audioCodec = 'libmp3lame'; // MP3 编码
  } else {
    audioCodec = 'copy'; // 其他格式直接复制
  }

  return audioCodec;
}
