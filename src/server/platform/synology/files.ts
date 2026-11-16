import { constants } from 'node:fs';
import {
  access,
  lstat,
  readFile,
  realpath,
} from 'node:fs/promises';
import path from 'node:path';
import { isPathInside } from '../../core/directoryPolicy';
import type {
  NasFileAccess,
  NasFilePermission,
  NasIdentity,
} from '../nas/types';
import type { SynologyAccounts } from './accounts';

/** DSM 共享目录路径格式 */
const DSM_ROOT_PATTERN = /^\/volume[1-9]\d*\/[^/]+(?:\/.*)?$/;

/** Synology 文件访问选项 */
export interface SynologyFileAccessOptions {
  /** 目录授权文件 */
  configFile: string;
  /** 初始根目录 */
  fallbackRoots: string[];
  /** 账号权威 */
  accounts: SynologyAccounts;
  /** 根目录可用性检查，用于测试注入 */
  inspectRoot?: (root: string) => Promise<boolean>;
}

/**
 * 判断值是否为普通对象
 * @param value 原始值
 * @returns 是否对象
 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * 解析目录授权文件
 * @param text 文件内容
 * @returns 根目录列表
 */
export const parseSynologyRoots = (text: string): string[] => {
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed) || !Array.isArray(parsed.roots)) {
    throw new Error('DSM 目录授权文件格式非法');
  }
  const roots: string[] = [];
  for (const root of parsed.roots) {
    if (
      typeof root !== 'string' ||
      !DSM_ROOT_PATTERN.test(root) ||
      root.includes('\0') ||
      roots.includes(root)
    ) {
      throw new Error('DSM 目录授权文件包含非法路径');
    }
    roots.push(root);
  }
  if (roots.length === 0 || roots.length > 64) {
    throw new Error('DSM 目录授权文件根目录数量非法');
  }
  return roots;
};

/**
 * 检查根目录是否可用
 * @param root 根目录
 * @returns 是否可用
 */
const defaultInspectRoot = async (root: string): Promise<boolean> => {
  try {
    const info = await lstat(root);
    if (!info.isDirectory() || info.isSymbolicLink()) {
      return false;
    }
    if ((await realpath(root)) !== path.resolve(root)) {
      return false;
    }
    await access(root, constants.R_OK | constants.W_OK | constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

/**
 * 校验 DSM ACL 是否满足权限
 * @param acl ACL
 * @param permission 目标权限
 * @param directory 是否为目录
 * @returns 是否满足
 */
export const dsmPermission = (
  acl: {
    read: boolean;
    write: boolean;
    append: boolean;
    exec: boolean;
    del: boolean;
  },
  permission: NasFilePermission,
  directory: boolean,
): boolean => {
  if (permission === 'deletable') {
    return acl.del;
  }
  if (permission === 'writable') {
    return acl.write && (!directory || (acl.exec && acl.append));
  }
  return acl.read && (!directory || acl.exec);
};

/**
 * 创建 Synology 文件访问适配器
 * @param options 选项
 * @returns 文件访问
 */
export const createSynologyFileAccess = (
  options: SynologyFileAccessOptions,
): NasFileAccess => {
  const inspectRoot = options.inspectRoot ?? defaultInspectRoot;

  /**
   * 读取配置根目录
   * @returns 根目录列表
   */
  const readRoots = async (): Promise<string[]> => {
    const info = await lstat(options.configFile).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') {
          return undefined;
        }
        throw error;
      },
    );
    if (!info) {
      return options.fallbackRoots.map((root) => path.resolve(root));
    }
    if (!info.isFile() || info.isSymbolicLink()) {
      throw new Error('DSM 目录授权文件不可信');
    }
    return parseSynologyRoots(await readFile(options.configFile, 'utf8'));
  };

  /**
   * 读取并校验可用根目录
   * @returns 根目录
   */
  const availableRoots = async (): Promise<string[]> => {
    const roots = await readRoots();
    const states = await Promise.all(roots.map((root) => inspectRoot(root)));
    if (states.some((state) => !state)) {
      throw new Error('DSM 授权目录不可用');
    }
    return roots;
  };

  return {
    platform: 'synology' as const,

    authorizedRoots: availableRoots,

    async checkAccess(
      user: NasIdentity,
      candidate: string,
      permission: NasFilePermission,
    ): Promise<boolean> {
      if (user.platform !== 'synology') {
        return false;
      }
      try {
        const roots = await availableRoots();
        if (!roots.some((root) => isPathInside(root, candidate))) {
          return false;
        }
        const info = await lstat(candidate);
        if (info.isSymbolicLink()) {
          return false;
        }
        await access(
          permission === 'deletable' ? path.dirname(candidate) : candidate,
          permission === 'readable' ? constants.R_OK : constants.W_OK,
        );
        const file = await options.accounts.inspectFile(
          user,
          candidate,
          AbortSignal.timeout(5000),
        );
        return (
          file !== null &&
          file.isDirectory === info.isDirectory() &&
          dsmPermission(file.acl, permission, file.isDirectory)
        );
      } catch {
        return false;
      }
    },
  };
};
