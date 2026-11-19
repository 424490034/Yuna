import fs from 'node:fs/promises';
import path from 'node:path';
import { assembleSegments } from './segmentAssembler';
import {
  collectExcludePaths,
  isInside,
  isMergeableExtension,
  normalizeForCompare,
  readExtension,
  reserveMergeOutputPath,
  resolveMergeFilename,
  resolveSegment,
} from './manualMergePaths';
import {
  MAX_MERGE_SEGMENTS,
  MediaMergeError,
  type ListMergeSegmentsOptions,
  type ManualMergeOptions,
  type ManualMergeResult,
  type MediaMergeRunnerParams,
  type MediaMergeSegmentInfo,
} from './manualMergeTypes';

export * from './manualMergeTypes';
export {
  isMergeableExtension,
  isInside,
  readExtension,
  resolveMergeFilename,
} from './manualMergePaths';

/**
 * 列出任务目录内可手动合并的分片
 * @param options 查询参数
 * @returns 分片列表
 */
export const listMergeSegments = async (
  options: ListMergeSegmentsOptions,
): Promise<MediaMergeSegmentInfo[]> => {
  const { taskDir } = options;
  let taskDirReal: string;
  try {
    taskDirReal = await fs.realpath(taskDir);
  } catch {
    throw new MediaMergeError(
      404,
      'MEDIA_MERGE_TASK_DIR_MISSING',
      '媒体任务目录不存在',
    );
  }
  const excludeRealPaths = await collectExcludePaths(options.excludePaths);
  const entries = await fs.readdir(taskDirReal, { withFileTypes: true });
  const segments: MediaMergeSegmentInfo[] = [];
  for (const entry of entries) {
    if (!entry.isFile() || segments.length >= MAX_MERGE_SEGMENTS) {
      continue;
    }
    const extension = readExtension(entry.name);
    if (!isMergeableExtension(extension) || entry.name.endsWith('.part')) {
      continue;
    }
    const filePath = path.join(taskDirReal, entry.name);
    if (excludeRealPaths.has(normalizeForCompare(filePath))) {
      continue;
    }
    const stat = await fs.stat(filePath).catch(() => null);
    if (!stat || !stat.isFile() || stat.size <= 0) {
      continue;
    }
    segments.push({ name: entry.name, size: stat.size });
  }
  return segments.sort((left, right) =>
    left.name.localeCompare(right.name, 'en', { numeric: true }),
  );
};

/**
 * 按用户确认顺序合并分片并校验输出大小
 * @param options 合并参数
 * @returns 合并结果
 */
export const runManualMerge = async (
  options: ManualMergeOptions,
): Promise<ManualMergeResult> => {
  const { taskDir, segments } = options;
  if (!Array.isArray(segments) || segments.length === 0) {
    throw new MediaMergeError(400, 'MEDIA_MERGE_EMPTY', '请选择需要合并的分片');
  }
  if (segments.length > MAX_MERGE_SEGMENTS) {
    throw new MediaMergeError(400, 'MEDIA_MERGE_LIMIT', '分片数量超出限制');
  }
  if (new Set(segments).size !== segments.length) {
    throw new MediaMergeError(
      400,
      'MEDIA_MERGE_DUPLICATE',
      '分片不能重复选择',
    );
  }
  const taskDirReal = await fs.realpath(taskDir).catch(() => null);
  if (!taskDirReal) {
    throw new MediaMergeError(
      404,
      'MEDIA_MERGE_TASK_DIR_MISSING',
      '媒体任务目录不存在',
    );
  }
  const excludeRealPaths = await collectExcludePaths(options.excludePaths);
  const resolved: Array<{ filePath: string; size: number }> = [];
  const resolvedKeys = new Set<string>();
  for (const segment of segments) {
    const item = await resolveSegment({
      taskDir,
      taskDirReal,
      segment,
      excludeRealPaths,
    });
    const key = normalizeForCompare(item.filePath);
    if (resolvedKeys.has(key)) {
      throw new MediaMergeError(
        400,
        'MEDIA_MERGE_DUPLICATE',
        '分片不能重复选择',
      );
    }
    resolvedKeys.add(key);
    resolved.push(item);
  }
  const extension = readExtension(resolved[0].filePath) || '.ts';
  const filename = resolveMergeFilename(
    options.filename,
    options.fallbackFilename,
    extension,
  );
  const reservation = await reserveMergeOutputPath(
    taskDirReal,
    filename,
    options.reserved,
  );
  const { outputPath, tempPath } = reservation;
  if (!isInside(taskDirReal, outputPath)) {
    await fs.rm(outputPath, { force: true }).catch(() => undefined);
    throw new MediaMergeError(
      400,
      'MEDIA_MERGE_PATH_ESCAPE',
      '输出路径超出任务目录',
    );
  }
  const inputBytes = resolved.reduce((sum, item) => sum + item.size, 0);
  const runner =
    options.runner ??
    ((params: MediaMergeRunnerParams) =>
      assembleSegments({
        outputPath: params.outputPath,
        partPaths: params.inputPaths,
      }));
  try {
    await runner({
      outputPath: tempPath,
      inputPaths: resolved.map((item) => item.filePath),
    });
    const outputStat = await fs.stat(tempPath).catch(() => null);
    if (!outputStat || !outputStat.isFile()) {
      throw new MediaMergeError(
        500,
        'MEDIA_MERGE_FAILED',
        '合并未生成输出文件',
      );
    }
    if (outputStat.size !== inputBytes) {
      throw new MediaMergeError(
        500,
        'MEDIA_MERGE_OUTPUT_SIZE_MISMATCH',
        `输出大小校验失败：期望 ${inputBytes} 字节，实际 ${outputStat.size} 字节`,
      );
    }
    await fs.rm(outputPath, { force: true }).catch(() => undefined);
    await fs.rename(tempPath, outputPath);
    return {
      outputPath,
      filename: path.basename(outputPath),
      segmentCount: resolved.length,
      inputBytes,
      outputBytes: outputStat.size,
    };
  } catch (error) {
    await fs.rm(tempPath, { force: true }).catch(() => undefined);
    await fs.rm(outputPath, { force: true }).catch(() => undefined);
    if (error instanceof MediaMergeError) {
      throw error;
    }
    throw new MediaMergeError(
      500,
      'MEDIA_MERGE_FAILED',
      error instanceof Error ? error.message : '手动合并失败',
    );
  }
};
