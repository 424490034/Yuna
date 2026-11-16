import type { Principal } from '../../auth/principal';
import { ensureDirectory } from '../directoryPolicy';
import type { DirectoryPolicy } from '../types';
import { canAccessMediaTask, resolveMediaOwnerId } from './access';
import { isTerminalStatus, MediaError, toMediaError } from './errors';
import { assertSafeMediaUrl } from './probe';
import {
  buildMediaHeaders,
  resolveMediaKind,
  resolveOutputFilename,
  resolveOutputPath,
} from './request';
import { createRuntimeTask, snapshotTask, type RuntimeTask } from './runtime';
import type {
  MediaCreateInput,
  MediaDownloadKind,
  MediaLimits,
  MediaProbeSummary,
  MediaTask,
} from './types';

/** 媒体任务创建上下文 */
export interface CreateMediaTaskContext {
  /** 任务映射 */
  tasks: Map<string, RuntimeTask>;
  /** 已预留输出路径 */
  reserved: Set<string>;
  /** 时间源 */
  now: () => number;
  /** 媒体限制 */
  limits: MediaLimits;
  /** 目录策略 */
  directoryPolicy: DirectoryPolicy;
  /** 清单探测函数 */
  probe: (
    url: string,
    kind: MediaDownloadKind,
    options: { headers: Record<string, string>; limits: MediaLimits },
  ) => Promise<MediaProbeSummary>;
  /** 校验 FFmpeg 可用 */
  requireFfmpeg: () => string;
  /** 持久化 */
  persist: () => void;
  /** 启动任务 */
  startRun: (task: RuntimeTask) => void;
  /** 是否允许私网地址 */
  allowPrivateHosts?: boolean;
  /** 主机解析函数 */
  resolveHost?: (hostname: string) => Promise<string[]>;
}

/**
 * 创建媒体任务并触发下载
 * @param context 创建上下文
 * @param input 创建请求
 * @param principal 当前身份
 * @returns 任务视图
 */
export const createMediaTask = async (
  context: CreateMediaTaskContext,
  input: MediaCreateInput,
  principal?: Principal,
): Promise<MediaTask> => {
  const kind = resolveMediaKind(input);
  const url = await assertSafeMediaUrl(input.url, {
    allowPrivateHosts: context.allowPrivateHosts,
    resolveHost: context.resolveHost,
  });
  context.requireFfmpeg();
  const dir = await ensureDirectory(context.directoryPolicy, input.dir);
  const normalizedUrl = url.toString();
  const duplicate = [...context.tasks.values()].find(
    (task) =>
      canAccessMediaTask(task, principal) &&
      !isTerminalStatus(task.status) &&
      task.url === normalizedUrl &&
      task.dir === dir,
  );
  if (duplicate) {
    throw new MediaError(
      409,
      'MEDIA_DUPLICATE',
      '相同媒体任务已存在',
      'media-invalid-request',
    );
  }
  const headers = buildMediaHeaders({ ...input, url: normalizedUrl });
  let summary: MediaProbeSummary;
  try {
    summary = await context.probe(normalizedUrl, kind, {
      headers,
      limits: context.limits,
    });
  } catch (error) {
    throw toMediaError(error, '媒体探测失败', 'media-network');
  }
  if (summary.drm) {
    throw new MediaError(
      400,
      'MEDIA_DRM_PROTECTED',
      '不支持 DRM 保护的媒体资源',
      'media-protected',
    );
  }
  if (summary.live) {
    throw new MediaError(
      400,
      'MEDIA_UNSUPPORTED',
      '暂不支持直播媒体清单',
      'media-unsupported',
    );
  }
  if (summary.segmentCount > context.limits.maxSegments) {
    throw new MediaError(
      400,
      'MEDIA_LIMIT',
      '媒体分片数量超出限制',
      'media-limit',
    );
  }
  const filename = resolveOutputFilename(input.filename, url.toString());
  const outputPath = resolveOutputPath(dir, filename, context.reserved);
  context.reserved.add(outputPath);
  const task = createRuntimeTask({
    input,
    kind,
    url: normalizedUrl,
    dir,
    outputPath,
    summary,
    now: context.now,
    ownerId: resolveMediaOwnerId(principal),
  });
  context.tasks.set(task.id, task);
  context.persist();
  context.startRun(task);
  return snapshotTask(task);
};
