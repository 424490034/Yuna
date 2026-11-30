/**
 * videoProbeService — 视频元数据探测服务层。
 *
 * 职责：调用 ffprobe 读取时长、分辨率、帧率与编码；
 * 工具缺失或输出异常时返回明确降级原因，不伪造元数据。
 */

import {
  buildProbeArgs,
  isEmptyVideoMetadata,
  parseVideoMetadata,
  type VideoMetadata,
} from './videoMetadataCore';
import {
  DEFAULT_VIDEO_MEDIA_DEPS,
  isAbortError,
  type VideoMediaDeps,
} from './videoMediaDeps';

/** 视频探测入参 */
export interface VideoProbeInput {
  /** 视频绝对路径 */
  filePath: string;
  /** 取消信号 */
  signal?: AbortSignal;
}

/** 视频探测失败类别 */
export type VideoProbeFailureKind = 'ffprobe-missing' | 'probe-failed' | 'aborted';

/** 视频探测结果 */
export type VideoProbeResult =
  | { ok: true; metadata: VideoMetadata }
  | { ok: false; kind: VideoProbeFailureKind; reason: string };

/** 构造取消提示 */
export function abortedReason(): string {
  return '视频预览已取消，未生成联系表。';
}

/** 构造缺少 ffprobe 提示 */
function missingFfprobeReason(): string {
  return (
    '无法生成视频预览：未检测到 ffprobe，无法获取视频时长。' +
    '请安装完整的 ffmpeg 工具集并确保 ffprobe 在 PATH 中。'
  );
}

/** 构造探测失败提示 */
function probeFailedReason(detail: string, code: number): string {
  const tail = detail.trim().slice(-300);
  return `无法读取视频信息（ffprobe 退出码 ${code}）：${tail || '文件可能损坏或格式不受支持'}。`;
}

/**
 * 探测视频元数据。
 * @param input 探测入参
 * @param overrides 依赖覆盖（测试注入）
 */
export async function probeVideo(
  input: VideoProbeInput,
  overrides?: Partial<VideoMediaDeps>,
): Promise<VideoProbeResult> {
  const deps: VideoMediaDeps = { ...DEFAULT_VIDEO_MEDIA_DEPS, ...overrides };
  const runtime = deps.resolveRuntime();
  if (!runtime.ffprobePath) {
    return { ok: false, kind: 'ffprobe-missing', reason: missingFfprobeReason() };
  }
  try {
    const result = await deps.runCommand(
      runtime.ffprobePath,
      buildProbeArgs(input.filePath),
      input.signal,
    );
    if (result.code !== 0) {
      return {
        ok: false,
        kind: 'probe-failed',
        reason: probeFailedReason(result.stderr, result.code),
      };
    }
    const metadata = parseVideoMetadata(result.stdout);
    if (isEmptyVideoMetadata(metadata)) {
      return {
        ok: false,
        kind: 'probe-failed',
        reason: '无法解析视频元数据：ffprobe 输出异常或文件不含可识别视频流。',
      };
    }
    return { ok: true, metadata };
  } catch (error) {
    if (input.signal?.aborted || isAbortError(error)) {
      return { ok: false, kind: 'aborted', reason: abortedReason() };
    }
    const detail = error instanceof Error ? error.message : String(error);
    return { ok: false, kind: 'probe-failed', reason: probeFailedReason(detail, 1) };
  }
}
