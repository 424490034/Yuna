import path from 'node:path';
import { isPathInside } from '../../core/directoryPolicy';
import type {
  NasFileAccess,
  NasFilePermission,
  NasIdentity,
} from '../nas/types';
import type { FnosApi } from './api';

/** fnOS 文件访问选项 */
export interface FnosFileAccessOptions {
  /** 平台 API */
  api: FnosApi;
  /** 环境变量 */
  env: NodeJS.ProcessEnv;
}

/** fnOS ACL 条目 */
interface FnosAclEntry {
  /** 路径 */
  path: string;
  /** 可读 */
  readable: boolean;
  /** 可写 */
  writable: boolean;
  /** 可删除 */
  deletable: boolean;
}

/**
 * 判断值是否为普通对象
 * @param value 原始值
 * @returns 是否对象
 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * 解析共享目录响应
 * @param value 原始值
 * @returns 目录列表
 */
const parseSharedRoots = (value: unknown): string[] => {
  if (!isRecord(value) || !Array.isArray(value.paths)) {
    throw new Error('fnOS 共享目录响应非法');
  }
  const roots: string[] = [];
  for (const item of value.paths) {
    if (
      typeof item === 'string' &&
      path.isAbsolute(item) &&
      !item.includes('\0') &&
      roots.length < 1024
    ) {
      roots.push(item);
    }
  }
  return roots;
};

/**
 * 解析 ACL 响应
 * @param value 原始值
 * @returns ACL 条目
 */
const parseAclEntries = (value: unknown): FnosAclEntry[] => {
  if (!Array.isArray(value) || value.length > 1024) {
    throw new Error('fnOS ACL 响应非法');
  }
  const entries: FnosAclEntry[] = [];
  for (const item of value) {
    if (
      isRecord(item) &&
      typeof item.path === 'string' &&
      typeof item.readable === 'boolean' &&
      typeof item.writable === 'boolean' &&
      typeof item.deletable === 'boolean'
    ) {
      entries.push({
        path: item.path,
        readable: item.readable,
        writable: item.writable,
        deletable: item.deletable,
      });
    }
  }
  return entries;
};

/**
 * 解析环境变量中的共享目录
 * @param raw 原始值
 * @returns 绝对目录列表
 */
const parseEnvironmentRoots = (raw: string | undefined): string[] =>
  (raw || '')
    .split(':')
    .map((item) => item.trim())
    .filter(
      (item) => item.length > 0 && path.isAbsolute(item) && !item.includes('\0'),
    );

/**
 * 创建 fnOS 文件访问适配器
 * @param options 选项
 * @returns 文件访问
 */
export const createFnosFileAccess = (
  options: FnosFileAccessOptions,
): NasFileAccess => {
  return {
    platform: 'fnos' as const,

    async authorizedRoots(): Promise<string[]> {
      const environmentRoots = parseEnvironmentRoots(
        options.env.TRIM_DATA_SHARE_PATHS,
      );
      let sharedRoots: string[] = [];
      try {
        sharedRoots = parseSharedRoots(
          await options.api.call('trim.file.getSharedAccessibleFolders', {}),
        );
      } catch {
        sharedRoots = [];
      }
      const roots = Array.from(new Set([...environmentRoots, ...sharedRoots]));
      if (roots.length === 0) {
        throw new Error('fnOS 未授权任何共享目录');
      }
      return roots.filter((root) => {
        if (!path.isAbsolute(root)) {
          return false;
        }
        return true;
      });
    },

    async checkAccess(
      user: NasIdentity,
      candidate: string,
      permission: NasFilePermission,
    ): Promise<boolean> {
      if (user.platform !== 'fnos' || !/^(0|[1-9]\d*)$/.test(user.userId)) {
        return false;
      }
      const uid = Number(user.userId);
      if (!Number.isSafeInteger(uid) || uid < 0 || uid >= 0xffffffff) {
        return false;
      }
      try {
        const roots = await this.authorizedRoots();
        if (!roots.some((root) => isPathInside(root, candidate))) {
          return false;
        }
        const entries = parseAclEntries(
          await options.api.call('trim.file.checkUserACL', {
            uid,
            path: [candidate],
          }),
        );
        return entries.some(
          (entry) => entry.path === candidate && entry[permission],
        );
      } catch {
        return false;
      }
    },
  };
};
