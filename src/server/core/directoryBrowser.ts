import path from 'node:path';
import fs from 'node:fs/promises';
import { HttpError } from './errors';
import { isPathInside } from './directoryPolicy';

/** 单次返回的目录项上限 */
const MAX_ENTRIES = 500;
/** 单次扫描的目录项上限 */
const MAX_SCAN = 2000;

/** 目录项视图 */
export interface DirectoryEntryView {
  /** 目录项名称 */
  name: string;
  /** 目录项逻辑路径 */
  path: string;
  /** 目录项类型 */
  kind: 'directory' | 'file';
  /** 最近修改时间（毫秒） */
  modifiedAt?: number;
}

/** 面包屑节点 */
export interface DirectoryBreadcrumb {
  /** 显示名称 */
  name: string;
  /** 逻辑路径 */
  path: string;
}

/** 目录浏览结果 */
export interface DirectoryListingView {
  /** 当前目录逻辑路径 */
  path: string;
  /** 上级目录，允许目录根节点为 null */
  parentPath: string | null;
  /** 从允许目录根节点到当前目录的面包屑 */
  breadcrumbs: DirectoryBreadcrumb[];
  /** 目录项列表 */
  entries: DirectoryEntryView[];
  /** 是否因为数量限制被截断 */
  truncated: boolean;
}

/** 允许浏览的根目录视图 */
export interface DirectoryRootView {
  /** 展示名称 */
  name: string;
  /** 根目录逻辑路径 */
  path: string;
}

/** 目录浏览入参 */
export interface DirectoryListInput {
  /** 允许浏览的目录白名单 */
  allowedDirs: string[];
  /** 未指定路径时使用的默认目录 */
  defaultDir: string;
  /** 请求的绝对路径 */
  requested?: string;
  /** 是否包含隐藏目录项 */
  includeHidden?: boolean;
  /** 是否包含普通文件 */
  includeFiles?: boolean;
}

/**
 * 判断路径是否包含空字节
 * @param value 路径
 * @returns 是否包含空字节
 */
const hasNullByte = (value: string): boolean => value.includes('\0');

/**
 * 读取真实路径，不存在时返回归一化路径
 * @param target 目标路径
 * @returns 真实路径
 */
const realPathOrSelf = async (target: string): Promise<string> => {
  try {
    return await fs.realpath(target);
  } catch {
    return path.resolve(target);
  }
};

/**
 * 读取必须存在的真实路径
 * @param target 目标路径
 * @returns 真实路径
 */
const requireRealPath = async (target: string): Promise<string> => {
  try {
    return await fs.realpath(target);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      throw new HttpError(
        404,
        'DIRECTORY_NOT_FOUND',
        `目录不存在：${target}`,
      );
    }
    if (code === 'EACCES' || code === 'EPERM') {
      throw new HttpError(
        403,
        'DIRECTORY_FORBIDDEN',
        `没有权限访问目录：${target}`,
      );
    }
    throw error;
  }
};

/**
 * 判断目标是否位于任意白名单目录内
 * @param roots 白名单目录
 * @param target 目标路径
 * @returns 是否在白名单内
 */
const insideAny = (roots: string[], target: string): boolean =>
  roots.some((root) => isPathInside(root, target));

/**
 * 选择包含目标的最长白名单目录
 * @param roots 白名单目录
 * @param target 目标路径
 * @returns 命中的白名单目录或 null
 */
const selectRoot = (roots: string[], target: string): string | null => {
  let matched: string | null = null;
  for (const root of roots) {
    if (isPathInside(root, target)) {
      if (matched === null || root.length > matched.length) {
        matched = root;
      }
    }
  }
  return matched;
};

/**
 * 构建面包屑
 * @param root 白名单根目录
 * @param target 当前目录
 * @returns 面包屑列表
 */
const buildBreadcrumbs = (
  root: string,
  target: string,
): DirectoryBreadcrumb[] => {
  const rootName = path.basename(root) || root;
  const breadcrumbs: DirectoryBreadcrumb[] = [
    { name: rootName, path: root },
  ];
  const relative = path.relative(root, target);
  if (!relative) {
    return breadcrumbs;
  }
  let current = root;
  for (const segment of relative.split(path.sep)) {
    if (!segment) {
      continue;
    }
    current = path.join(current, segment);
    breadcrumbs.push({ name: segment, path: current });
  }
  return breadcrumbs;
};

/**
 * 归一化请求目录
 * @param input 浏览入参
 * @returns 逻辑目录
 */
const resolveRequested = (input: DirectoryListInput): string => {
  const raw = (input.requested || '').trim();
  if (raw) {
    if (hasNullByte(raw)) {
      throw new HttpError(400, 'INVALID_DIRECTORY', '目录路径非法');
    }
    if (!path.isAbsolute(raw)) {
      throw new HttpError(
        400,
        'DIRECTORY_NOT_ABSOLUTE',
        `目录必须为绝对路径：${raw}`,
      );
    }
  }
  return path.resolve(raw || input.defaultDir);
};

/**
 * 浏览允许目录下的子目录
 * @param input 浏览入参
 * @returns 目录浏览结果与根目录
 */
export const listAllowedDirectory = async (
  input: DirectoryListInput,
): Promise<{ listing: DirectoryListingView; roots: DirectoryRootView[] }> => {
  const logicalRoots = input.allowedDirs.map((dir) => path.resolve(dir));
  if (logicalRoots.length === 0) {
    throw new HttpError(
      500,
      'DIRECTORY_POLICY_EMPTY',
      '未配置允许浏览的目录',
    );
  }

  const target = resolveRequested(input);
  if (!insideAny(logicalRoots, target)) {
    throw new HttpError(
      400,
      'DIRECTORY_NOT_ALLOWED',
      `目录不在允许范围内：${target}`,
    );
  }

  const realTarget = await requireRealPath(target);
  const realRoots = await Promise.all(logicalRoots.map(realPathOrSelf));
  if (!insideAny(realRoots, realTarget)) {
    throw new HttpError(
      400,
      'DIRECTORY_NOT_ALLOWED',
      `目录真实路径不在允许范围内：${realTarget}`,
    );
  }

  const stat = await fs.stat(realTarget);
  if (!stat.isDirectory()) {
    throw new HttpError(
      400,
      'NOT_A_DIRECTORY',
      `目标不是目录：${target}`,
    );
  }

  const entries: DirectoryEntryView[] = [];
  let scanned = 0;
  let truncated = false;
  const handle = await fs.opendir(realTarget);
  try {
    while (scanned < MAX_SCAN && entries.length < MAX_ENTRIES) {
      const entry = await handle.read();
      if (!entry) {
        break;
      }
      scanned += 1;
      if (!input.includeHidden && entry.name.startsWith('.')) {
        continue;
      }
      if (
        !entry.isDirectory() &&
        !entry.isSymbolicLink() &&
        !(input.includeFiles && entry.isFile())
      ) {
        continue;
      }
      const childLogical = path.join(target, entry.name);
      try {
        const childReal = await fs.realpath(childLogical);
        if (!insideAny(realRoots, childReal)) {
          continue;
        }
        const childStat = await fs.stat(childReal);
        const kind = childStat.isDirectory()
          ? 'directory'
          : childStat.isFile()
            ? 'file'
            : null;
        if (!kind || (kind === 'file' && !input.includeFiles)) {
          continue;
        }
        entries.push({
          name: entry.name,
          path: childLogical,
          kind,
          modifiedAt: childStat.mtimeMs,
        });
      } catch {
        continue;
      }
    }
    truncated = scanned >= MAX_SCAN || entries.length >= MAX_ENTRIES;
  } finally {
    await handle.close();
  }

  entries.sort(
    (left, right) =>
      left.name.localeCompare(right.name, 'en', {
        numeric: true,
        sensitivity: 'base',
      }) || (left.name < right.name ? -1 : left.name > right.name ? 1 : 0),
  );

  const root = selectRoot(logicalRoots, target) ?? logicalRoots[0];
  const breadcrumbs = buildBreadcrumbs(root, target);
  const parentPath =
    path.relative(root, target) === '' ? null : path.dirname(target);

  return {
    listing: {
      path: target,
      parentPath,
      breadcrumbs,
      entries,
      truncated,
    },
    roots: logicalRoots.map((dir) => ({
      name: path.basename(dir) || dir,
      path: dir,
    })),
  };
};
