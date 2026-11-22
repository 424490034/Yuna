// info 视频转码 FFmpeg 运行时状态查询
// info 供光影工坊在开始转码前检测；同时返回摘要/签名与 macOS 信任状态

import { getFfmpegInstallError } from '../../../../filee/ffmpegInstallError';
import { resolveFfmpegRuntime } from '../../../../node/ffmpegResolver';
import {
  verifyFfmpegBinaries,
  type FfmpegBinariesVerification,
} from '../../../../node/ffmpegVerification';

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
  /** 安装前后校验结果（不可用时为 null） */
  verification: FfmpegBinariesVerification | null;
  /** 最近一次安装/校验错误 */
  installError: string | null;
};

/** 查询当前 FFmpeg 运行时状态 */
export default async function (): Promise<VideoFfmpegStatusResp> {
  const runtime = resolveFfmpegRuntime();
  const verification = runtime.available
    ? await verifyFfmpegBinaries({ runtime })
    : null;
  return {
    available: runtime.available,
    source: runtime.source,
    ffmpegPath: runtime.ffmpegPath,
    ffprobePath: runtime.ffprobePath,
    verification,
    installError: getFfmpegInstallError(),
  };
}
