// info 将解析出的 FFmpeg/ffprobe 路径应用到 fluent-ffmpeg 全局单例
// info 应用启动时引擎可能尚未安装；Filee 转换内核安装完成后必须重新应用，否则仍会用启动时的兜底命令名

import ffmpeg from 'fluent-ffmpeg';

import { resolveFfmpegRuntime } from './ffmpegResolver';

/** 应用当前解析结果到 fluent-ffmpeg（返回生效路径，便于日志/测试） */
export function applyFfmpegRuntimePaths(): { ffmpegPath: string; ffprobePath: string } {
  const runtime = resolveFfmpegRuntime();
  const ffmpegPath = runtime.ffmpegPath ?? 'ffmpeg';
  const ffprobePath = runtime.ffprobePath ?? 'ffprobe';
  ffmpeg.setFfmpegPath(ffmpegPath);
  ffmpeg.setFfprobePath(ffprobePath);
  return { ffmpegPath, ffprobePath };
}
