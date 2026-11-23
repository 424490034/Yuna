import fs from 'node:fs';
import path from 'node:path';

/** 上传目录解析失败错误码 */
export type UploadDestinationErrorCode =
  | 'INVALID_UPLOAD_BASE_URL'
  | 'UPLOAD_DIRECTORY_NOT_FOUND'
  | 'UPLOAD_OUTSIDE_SHARED_ROOT';

/** 上传目录解析错误 */
export class UploadDestinationError extends Error {
  /** 稳定错误码 */
  readonly code: UploadDestinationErrorCode;

  constructor(code: UploadDestinationErrorCode, message: string) {
    super(message);
    this.name = 'UploadDestinationError';
    this.code = code;
  }
}

/** 上传目录解析参数 */
export interface ResolveUploadDestinationInput {
  /** 共享根目录绝对路径 */
  rootDirectory: string;
  /** 上传路由前缀，例如 /abc-upload */
  uploadRoutePrefix: string;
  /** 前端当前目录 URL 路径，例如 /abc/sub/ */
  baseUrl?: string;
}

/** 规范化 URL 路径，去除末尾斜杠 */
function normalizeUrlPath(value: string): string {
  const normalized = path.posix.normalize(value);
  if (normalized === '/' || normalized === '.') {
    return '/';
  }
  return normalized.replace(/\/+$/, '');
}

/** 解码前端传入的目录路径 */
function decodeBaseUrl(baseUrl: string): string {
  try {
    return decodeURIComponent(baseUrl);
  } catch {
    throw new UploadDestinationError('INVALID_UPLOAD_BASE_URL', '上传目录参数无效');
  }
}

/** 从上传路由前缀推导共享根路由 */
function resolveSharedRoutePrefix(uploadRoutePrefix: string): string {
  const normalized = normalizeUrlPath(uploadRoutePrefix);
  if (!normalized.endsWith('-upload')) {
    throw new UploadDestinationError('INVALID_UPLOAD_BASE_URL', '上传路由前缀无效');
  }
  return normalizeUrlPath(normalized.slice(0, -'-upload'.length));
}

/** 判断真实路径是否位于根目录内 */
function isInsideRoot(rootRealPath: string, targetRealPath: string): boolean {
  return (
    targetRealPath === rootRealPath ||
    targetRealPath.startsWith(`${rootRealPath}${path.sep}`)
  );
}

/**
 * 解析上传目标目录。
 * 未传 baseUrl 时沿用共享根目录；传入时只允许定位到共享根目录下的已存在子目录。
 * @param input 解析参数
 * @returns 上传目标目录绝对路径
 */
export function resolveUploadDestination(
  input: ResolveUploadDestinationInput,
): string {
  const rootDirectory = path.resolve(input.rootDirectory);
  const rootRealPath = fs.realpathSync(rootDirectory);
  const rootStats = fs.statSync(rootRealPath);
  if (!rootStats.isDirectory()) {
    throw new UploadDestinationError(
      'UPLOAD_DIRECTORY_NOT_FOUND',
      '共享根目录不是文件夹',
    );
  }

  if (!input.baseUrl) {
    return rootDirectory;
  }

  const sharedRoutePrefix = resolveSharedRoutePrefix(input.uploadRoutePrefix);
  const baseUrlPath = normalizeUrlPath(decodeBaseUrl(input.baseUrl));
  if (
    baseUrlPath !== sharedRoutePrefix &&
    !baseUrlPath.startsWith(`${sharedRoutePrefix}/`)
  ) {
    throw new UploadDestinationError(
      'UPLOAD_OUTSIDE_SHARED_ROOT',
      '上传目录不在共享文件夹内',
    );
  }

  const relativePath = baseUrlPath
    .slice(sharedRoutePrefix.length)
    .replace(/^\/+/, '');
  const destination = path.resolve(rootDirectory, relativePath);
  if (!isInsideRoot(rootDirectory, destination)) {
    throw new UploadDestinationError(
      'UPLOAD_OUTSIDE_SHARED_ROOT',
      '上传目录不在共享文件夹内',
    );
  }

  let destinationRealPath: string;
  try {
    destinationRealPath = fs.realpathSync(destination);
  } catch {
    throw new UploadDestinationError(
      'UPLOAD_DIRECTORY_NOT_FOUND',
      '上传目录不存在',
    );
  }
  if (!isInsideRoot(rootRealPath, destinationRealPath)) {
    throw new UploadDestinationError(
      'UPLOAD_OUTSIDE_SHARED_ROOT',
      '上传目录不在共享文件夹内',
    );
  }
  if (!fs.statSync(destinationRealPath).isDirectory()) {
    throw new UploadDestinationError(
      'UPLOAD_DIRECTORY_NOT_FOUND',
      '上传目录不是文件夹',
    );
  }

  return destination;
}
