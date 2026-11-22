import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  MAX_OUTPUT_NAME_LENGTH,
  MERGEABLE_EXTENSIONS,
  MediaMergeError,
} from './manualMergeTypes';

/** 当前平台路径是否大小写不敏感 */
const CASE_INSENSITIVE = process.platform === 'win32';

/**
 * 规范化路径用于比较
 * @param value 原始路径
 * @returns 比较用路径
 */
export const normalizeForCompare = (value: string): string => {
  const resolved = path.resolve(value);
  return CASE_INSENSITIVE ? resolved.toLowerCase() : resolved;
};

/**
 * 判断路径是否位于目录内
 * @param parent 父目录
 * @param child 子路径
 * @returns 是否位于目录内
 */
export const isInside = (parent: string, child: string): boolean => {
  const relative = path.relative(
    normalizeForCompare(parent),
    normalizeForCompare(child),
  );
  return (
    relative === '' ||
    (!relative.startsWith('..') && !path.isAbsolute(relative))
  );
};

/**
 * 读取文件扩展名
 * @param value 文件名
 * @returns 小写扩展名
 */
export const readExtension = (value: string): string =>
  path.extname(value).toLowerCase();

/**
 * 判断扩展名是否允许合并
 * @param extension 扩展名
 * @returns 是否允许
 */
export const isMergeableExtension = (extension: string): boolean =>
  MERGEABLE_EXTENSIONS.has(extension);

/**
 * 清理输出文件名
 * @param value 原始文件名
 * @returns 安全文件名
 */
export const sanitizeFilename = (value: string): string => {
  const cleaned = value
    .replace(/[\0\r\n]/g, '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, MAX_OUTPUT_NAME_LENGTH);
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(cleaned)
    ? `_${cleaned}`
    : cleaned;
};

/**
 * 选择不冲突的输出路径
 * @param dir 目标目录
 * @param filename 文件名
 * @param reserved 已预留路径
 * @returns 输出路径
 */
export const resolveMergeOutputPath = (
  dir: string,
  filename: string,
  reserved?: ReadonlySet<string>,
): string => {
  const extension = path.extname(filename);
  const base = filename.slice(0, filename.length - extension.length) || 'merged';
  let candidate = path.join(dir, filename);
  let index = 1;
  while (existsSync(candidate) || reserved?.has(candidate)) {
    candidate = path.join(dir, `${base} (${index})${extension}`);
    index += 1;
  }
  return candidate;
};

/** 输出路径预留结果 */
export interface MergeOutputReservation {
  /** 最终输出路径 */
  outputPath: string;
  /** 临时写入路径 */
  tempPath: string;
}

/**
 * 原子预留输出路径
 * 使用 wx 独占创建避免并发合并覆盖同一文件
 * @param dir 目标目录
 * @param filename 文件名
 * @param reserved 已预留路径
 * @returns 输出与临时路径
 */
export const reserveMergeOutputPath = async (
  dir: string,
  filename: string,
  reserved?: ReadonlySet<string>,
): Promise<MergeOutputReservation> => {
  const extension = path.extname(filename);
  const base = filename.slice(0, filename.length - extension.length) || 'merged';
  for (let index = 0; index <= 1000; index += 1) {
    const candidate = path.join(
      dir,
      index === 0 ? filename : `${base} (${index})${extension}`,
    );
    if (reserved?.has(candidate)) {
      continue;
    }
    try {
      const handle = await fs.open(candidate, 'wx');
      await handle.close();
      return {
        outputPath: candidate,
        tempPath: path.join(dir, `.merge-${randomUUID()}${extension}`),
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        throw error;
      }
    }
  }
  throw new MediaMergeError(
    409,
    'MEDIA_MERGE_OUTPUT_CONFLICT',
    '输出文件名冲突过多，请更换文件名',
  );
};

/**
 * 构建默认输出文件名
 * @param filename 期望文件名
 * @param fallbackFilename 兜底文件名
 * @param extension 输出扩展名
 * @returns 输出文件名
 */
export const resolveMergeFilename = (
  filename: string | undefined,
  fallbackFilename: string | undefined,
  extension: string,
): string => {
  const requested = sanitizeFilename((filename ?? '').trim());
  if (requested) {
    const requestedExtension = readExtension(requested);
    if (requestedExtension && !isMergeableExtension(requestedExtension)) {
      throw new MediaMergeError(
        400,
        'MEDIA_MERGE_UNSUPPORTED',
        '输出文件扩展名不受支持',
      );
    }
    if (requestedExtension && requestedExtension !== extension) {
      throw new MediaMergeError(
        400,
        'MEDIA_MERGE_UNSUPPORTED',
        '输出扩展名必须与首个分片一致',
      );
    }
    return requestedExtension ? requested : `${requested}${extension}`;
  }
  const fallbackExtension = readExtension(fallbackFilename ?? '');
  const base = sanitizeFilename(
    path.basename(
      fallbackFilename ?? 'merged',
      fallbackExtension || path.extname(fallbackFilename ?? ''),
    ),
  );
  return `${base || 'merged'}-merged${extension}`;
};

/**
 * 收集排除路径的真实形式
 * @param excludePaths 排除路径
 * @returns 比较用路径集合
 */
export const collectExcludePaths = async (
  excludePaths: readonly string[] | undefined,
): Promise<Set<string>> =>
  new Set(
    await Promise.all(
      (excludePaths ?? []).map(async (item) => {
        try {
          return normalizeForCompare(await fs.realpath(item));
        } catch {
          return normalizeForCompare(item);
        }
      }),
    ),
  );

/**
 * 解析并校验单个分片路径
 * @param params 解析参数
 * @returns 分片绝对路径与字节数
 */
export const resolveSegment = async (params: {
  /** 任务目录 */
  taskDir: string;
  /** 任务目录真实路径 */
  taskDirReal: string;
  /** 用户提交的分片 */
  segment: string;
  /** 排除的真实路径 */
  excludeRealPaths: ReadonlySet<string>;
}): Promise<{ filePath: string; size: number }> => {
  const { taskDir, taskDirReal, segment, excludeRealPaths } = params;
  if (typeof segment !== 'string' || !segment.trim()) {
    throw new MediaMergeError(400, 'MEDIA_MERGE_EMPTY', '请选择需要合并的分片');
  }
  const candidate = path.isAbsolute(segment)
    ? path.resolve(segment)
    : path.resolve(taskDir, segment);
  if (!isInside(taskDir, candidate)) {
    throw new MediaMergeError(
      400,
      'MEDIA_MERGE_PATH_ESCAPE',
      '分片路径超出任务目录',
    );
  }
  let realPath: string;
  try {
    realPath = await fs.realpath(candidate);
  } catch {
    throw new MediaMergeError(
      404,
      'MEDIA_MERGE_SEGMENT_MISSING',
      `分片不存在：${path.basename(candidate)}`,
    );
  }
  if (!isInside(taskDirReal, realPath)) {
    throw new MediaMergeError(
      400,
      'MEDIA_MERGE_PATH_ESCAPE',
      '分片路径超出任务目录',
    );
  }
  if (excludeRealPaths.has(normalizeForCompare(realPath))) {
    throw new MediaMergeError(
      409,
      'MEDIA_MERGE_ACTIVE',
      '分片正在写入，暂不能合并',
    );
  }
  const stat = await fs.stat(realPath).catch(() => null);
  if (!stat || !stat.isFile() || stat.size <= 0) {
    throw new MediaMergeError(
      400,
      'MEDIA_MERGE_SEGMENT_INVALID',
      `分片不可用：${path.basename(candidate)}`,
    );
  }
  if (!isMergeableExtension(readExtension(realPath))) {
    throw new MediaMergeError(
      400,
      'MEDIA_MERGE_UNSUPPORTED',
      `分片格式不受支持：${path.basename(candidate)}`,
    );
  }
  return { filePath: realPath, size: stat.size };
};
