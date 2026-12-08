/**
 * 本地模型 FFmpeg 运行时启动恢复
 *
 * 整合包导入/运行时下载得到的本地模型根只登记在当前进程内，重启后需重新登记；
 * 否则解析器看不到 `{userData}/local-models/ffmpeg`，会回落裸命令并触发 spawn ENOENT。
 */

import { FFMPEG_RUNTIME_DIR } from '../aiRuntime/inference/localModelPaths';
import { applyFfmpegRuntimePaths } from './ffmpegRuntimeApply';
import { setLocalModelFfmpegRoot } from './ffmpegResolver';

/** 登记本地模型 FFmpeg 根并刷新全局运行时路径 */
export function applyLocalModelFfmpegRuntime(): {
  ffmpegPath: string;
  ffprobePath: string;
} {
  setLocalModelFfmpegRoot(FFMPEG_RUNTIME_DIR);
  return applyFfmpegRuntimePaths();
}
