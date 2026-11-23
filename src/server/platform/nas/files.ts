import {
  lstat,
  mkdir,
  readdir,
  realpath,
  rmdir,
  unlink,
} from 'node:fs/promises';
import path from 'node:path';
import { HttpError } from '../../core/errors';
import { isPathInside } from '../../core/directoryPolicy';
import type {
  NasDirectoryEntry,
  NasFileAccess,
  NasFilePermission,
  NasFilesLike,
  NasIdentity,
  NasTaskOutputReport,
  NasTaskPaths,
} from './types';

/** 根目录信息 */
interface RootInfo {
  /** 配置路径 */
  configured: string;
  /** 真实路径 */
  real: string;
}

/** 目录浏览上限 */
const MAX_ENTRIES = 2000;

/**
 * 创建 NAS 文件错误
 * @param statusCode HTTP 状态码
 * @param code 业务错误码
 * @param message 错误描述
 * @returns 业务错误
 */
const fileError = (
  statusCode: number,
  code: string,
  message: string,
): HttpError => new HttpError(statusCode, code, message);

/**
 * 校验并归一化绝对路径
 * @param candidate 原始路径
 * @returns 归一化路径
 */
const normalizeCandidate = (candidate: string): string => {
  if (
    typeof candidate !== 'string' ||
    !candidate.trim() ||
    candidate.includes('\0') ||
    !path.isAbsolute(candidate)
  ) {
    throw fileError(400, 'INVALID_NAS_PATH', 'NAS 路径必须为绝对路径');
  }
  const segments = candidate.split(/[\\/]+/);
  if (segments.some((segment) => segment === '.' || segment === '..')) {
    throw fileError(400, 'INVALID_NAS_PATH', 'NAS 路径不允许包含相对片段');
  }
  return path.resolve(candidate);
};

/**
 * 查找最近存在的祖先路径
 * @param target 目标路径
 * @returns 存在路径与文件信息
 */
const findNearestExisting = async (target: string): Promise<{
  target: string;
  directory: boolean;
  symbolicLink: boolean;
}> => {
  let current = target;
  for (;;) {
    const info = await lstat(current).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') {
        return undefined;
      }
      throw error;
    });
    if (info) {
      return {
        target: current,
        directory: info.isDirectory(),
        symbolicLink: info.isSymbolicLink(),
      };
    }
    const parent = path.dirname(current);
    if (parent === current) {
      throw fileError(404, 'NAS_PATH_NOT_FOUND', 'NAS 路径不存在');
    }
    current = parent;
  }
};

/**
 * 通用 NAS 文件访问
 * 负责规范化、越界拦截、符号链接拒绝与任务输出校验
 */
export class NasFiles implements NasFilesLike {
  constructor(private readonly access: NasFileAccess) {}

  /**
   * 读取全部授权根目录并校验其真实路径
   * @returns 根目录信息
   */
  private async rootInfos(): Promise<RootInfo[]> {
    const configured = await this.access.authorizedRoots();
    const unique = Array.from(
      new Set(
        configured
          .map((root) => root.trim())
          .filter((root) => root.length > 0),
      ),
    );
    if (unique.length === 0) {
      throw fileError(503, 'NAS_NO_AUTHORIZED_ROOTS', 'NAS 未配置授权目录');
    }
    const result: RootInfo[] = [];
    for (const root of unique) {
      const normalized = normalizeCandidate(root);
      const info = await lstat(normalized).catch(() => undefined);
      if (!info) {
        throw fileError(503, 'NAS_ROOT_UNAVAILABLE', `NAS 根目录不可用：${root}`);
      }
      const real = await realpath(normalized).catch(() => '');
      if (!real) {
        throw fileError(503, 'NAS_ROOT_UNAVAILABLE', `NAS 根目录不可用：${root}`);
      }
      const realInfo = await lstat(real).catch(() => undefined);
      if (!realInfo?.isDirectory()) {
        throw fileError(503, 'NAS_ROOT_UNAVAILABLE', `NAS 根目录不可用：${root}`);
      }
      result.push({ configured: normalized, real });
    }
    return result;
  }

  /**
   * 读取授权根目录列表
   * @returns 配置根目录
   */
  async roots(): Promise<string[]> {
    return (await this.rootInfos()).map((item) => item.configured);
  }

  /**
   * 解析受控路径并拦截越界与符号链接
   * @param candidate 原始路径
   * @param roots 根目录信息
   * @returns 归一化路径
   */
  private async resolveInside(
    candidate: string,
    roots: RootInfo[],
  ): Promise<string> {
    const normalized = normalizeCandidate(candidate);
    const configured = roots.some((root) =>
      isPathInside(root.configured, normalized),
    );
    if (!configured) {
      throw fileError(403, 'NAS_PATH_OUTSIDE_ROOTS', 'NAS 路径不在授权范围内');
    }
    const nearest = await findNearestExisting(normalized);
    if (nearest.symbolicLink) {
      throw fileError(400, 'NAS_SYMLINK_NOT_ALLOWED', 'NAS 路径不允许符号链接');
    }
    const real = await realpath(nearest.target).catch(() => '');
    if (!real || path.resolve(real) !== path.resolve(nearest.target)) {
      throw fileError(400, 'NAS_SYMLINK_NOT_ALLOWED', 'NAS 路径不允许符号链接');
    }
    if (!roots.some((root) => isPathInside(root.real, real))) {
      throw fileError(403, 'NAS_PATH_OUTSIDE_ROOTS', 'NAS 路径不在授权范围内');
    }
    return normalized;
  }

  /**
   * 校验用户对路径的权限
   * @param user 用户
   * @param candidate 归一化路径
   * @param permission 权限
   */
  private async checkAccess(
    user: NasIdentity,
    candidate: string,
    permission: NasFilePermission,
  ): Promise<void> {
    const allowed = await this.access
      .checkAccess(user, candidate, permission)
      .catch(() => false);
    if (!allowed) {
      throw fileError(403, 'NAS_PERMISSION_DENIED', 'NAS 文件权限不足');
    }
  }

  /**
   * 授权已存在的文件或目录
   * @param user 用户
   * @param candidate 目标路径
   * @param permission 权限
   * @returns 归一化路径
   */
  async authorizeExisting(
    user: NasIdentity,
    candidate: string,
    permission: NasFilePermission,
  ): Promise<string> {
    const roots = await this.rootInfos();
    const normalized = await this.resolveInside(candidate, roots);
    const info = await lstat(normalized).catch(() => undefined);
    if (!info) {
      throw fileError(404, 'NAS_PATH_NOT_FOUND', 'NAS 路径不存在');
    }
    await this.checkAccess(user, normalized, permission);
    return normalized;
  }

  /**
   * 准备可写目录，必要时逐级创建
   * @param user 用户
   * @param candidate 目标目录
   * @returns 归一化目录
   */
  async prepareDirectory(
    user: NasIdentity,
    candidate: string,
  ): Promise<string> {
    const roots = await this.rootInfos();
    const normalized = await this.resolveInside(candidate, roots);
    const nearest = await findNearestExisting(normalized);
    await this.checkAccess(user, nearest.target, 'writable');
    await mkdir(normalized, { recursive: true });
    const created = await realpath(normalized).catch(() => '');
    if (!created || created !== normalized) {
      throw fileError(400, 'NAS_SYMLINK_NOT_ALLOWED', 'NAS 目录不允许符号链接');
    }
    if (!roots.some((root) => isPathInside(root.configured, created))) {
      throw fileError(403, 'NAS_PATH_OUTSIDE_ROOTS', 'NAS 路径不在授权范围内');
    }
    await this.checkAccess(user, created, 'writable');
    return created;
  }

  /**
   * 浏览授权目录
   * @param user 用户
   * @param candidate 目录路径，缺省返回根目录
   * @returns 目录条目
   */
  async browse(
    user: NasIdentity,
    candidate?: string,
  ): Promise<NasDirectoryEntry[]> {
    const roots = await this.rootInfos();
    if (!candidate || !candidate.trim()) {
      const entries: NasDirectoryEntry[] = [];
      for (const root of roots) {
        const allowed = await this.access
          .checkAccess(user, root.configured, 'readable')
          .catch(() => false);
        if (allowed) {
          entries.push({
            name: path.basename(root.configured) || root.configured,
            path: root.configured,
            directory: true,
          });
        }
      }
      return entries;
    }
    const normalized = await this.resolveInside(candidate, roots);
    const info = await lstat(normalized).catch(() => undefined);
    if (!info) {
      throw fileError(404, 'NAS_PATH_NOT_FOUND', 'NAS 路径不存在');
    }
    if (!info.isDirectory()) {
      throw fileError(400, 'NAS_NOT_A_DIRECTORY', 'NAS 路径不是目录');
    }
    await this.checkAccess(user, normalized, 'readable');
    const children = await readdir(normalized, { withFileTypes: true });
    const entries: NasDirectoryEntry[] = [];
    for (const child of children) {
      if (child.isSymbolicLink()) {
        continue;
      }
      entries.push({
        name: child.name,
        path: path.join(normalized, child.name),
        directory: child.isDirectory(),
      });
      if (entries.length >= MAX_ENTRIES) {
        break;
      }
    }
    return entries.sort((left, right) => left.name.localeCompare(right.name));
  }

  /**
   * 删除文件或空目录
   * @param user 用户
   * @param candidate 目标路径
   */
  async remove(user: NasIdentity, candidate: string): Promise<void> {
    const normalized = await this.authorizeExisting(
      user,
      candidate,
      'deletable',
    );
    const info = await lstat(normalized);
    if (info.isDirectory()) {
      await rmdir(normalized);
      return;
    }
    await unlink(normalized);
  }

  /**
   * 校验任务输出路径
   * @param user 用户
   * @param task 任务路径信息
   * @param permission 权限
   * @returns 校验结果
   */
  async authorizeTaskOutputs(
    user: NasIdentity,
    task: NasTaskPaths,
    permission: NasFilePermission,
  ): Promise<NasTaskOutputReport> {
    const candidates = Array.from(
      new Set([task.dir, ...task.files].filter((item) => item.length > 0)),
    );
    const authorized: string[] = [];
    const missing: string[] = [];
    for (const candidate of candidates) {
      try {
        authorized.push(
          await this.authorizeExisting(user, candidate, permission),
        );
      } catch (error) {
        if (error instanceof HttpError && error.code === 'NAS_PATH_NOT_FOUND') {
          missing.push(candidate);
          continue;
        }
        throw error;
      }
    }
    return { authorized, missing };
  }
}
