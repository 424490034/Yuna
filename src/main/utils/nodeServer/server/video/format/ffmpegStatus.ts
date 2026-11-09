// info 视频转码 FFmpeg 运行时状态查询
// info 供光影工坊在开始转码前检测；缺失时前端引导用户去 IDE 设置「工具 → 转换内核」安装引擎

import { resolveFfmpegRuntime } from '../../../../node/ffmpegResolver';

/** FFmpeg 运行时状态响应 */
export type VideoFfmpegStatusResp = {
  /** ffmpeg 是否可用 */
  available: boolean;
  /** 解析来源 */
  source: string;
  /** ffmpeg 路径（未找到为 null） */
  ffmpegPath: string | null;
  /** ffprobe 路径（未找到为 null） */
  ffprobePath: string | null;
};

/** 查询当前 FFmpeg 运行时状态 */
export default async function (): Promise<VideoFfmpegStatusResp> {
  const runtime = resolveFfmpegRuntime();
  return {
    available: runtime.available,
    source: runtime.source,
    ffmpegPath: runtime.ffmpegPath,
    ffprobePath: runtime.ffprobePath,
  };
}
