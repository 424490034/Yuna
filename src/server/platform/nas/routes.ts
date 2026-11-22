import path from 'node:path';
import { Router } from 'express';
import { HttpError } from '../../core/errors';
import { isPathInside } from '../../core/directoryPolicy';
import { asyncHandler } from '../../middleware/asyncHandler';
import { readPrincipal } from '../../middleware/auth';
import { canManageAll } from '../../auth/roles';
import type { RouteDeps } from '../../routes/deps';
import { readBodyObject, readOptionalString } from '../../routes/validation';
import { readNasIdentity } from './middleware';
import {
  sendNasFileContent,
  type NasFileDisposition,
} from './file-content';
import type { NasTaskAccess } from './task-access';
import type {
  NasDirectoryEntry,
  NasPlatformRuntime,
} from './types';

/** GID 格式 */
const GID_PATTERN = /^[0-9a-fA-F]{16}$/;

/** 文件序号格式，aria2 从 1 开始 */
const FILE_INDEX_PATTERN = /^[1-9][0-9]{0,8}$/;

/** NAS 路由选项 */
export interface NasRouterOptions {
  /** 平台运行时 */
  runtime: NasPlatformRuntime;
  /** 任务访问校验 */
  taskAccess: NasTaskAccess;
  /** 路由依赖 */
  deps: RouteDeps;
}

/**
 * 读取任务 GID
 * @param value 原始值
 * @returns 合法 GID
 */
const readGid = (value: string): string => {
  if (!GID_PATTERN.test(value)) {
    throw new HttpError(400, 'INVALID_GID', '任务 GID 非法');
  }
  return value;
};

/**
 * 读取文件权限
 * @param value 原始值
 * @returns 权限
 */
const readPermission = (value: unknown): 'readable' | 'deletable' => {
  if (value === undefined || value === null || value === '') {
    return 'readable';
  }
  if (value === 'readable' || value === 'deletable') {
    return value;
  }
  throw new HttpError(400, 'INVALID_PERMISSION', '不支持的文件权限');
};

/**
 * 读取任务文件序号
 * @param value 原始值
 * @returns 文件序号
 */
const readFileIndex = (value: unknown): number => {
  if (typeof value !== 'string' || !FILE_INDEX_PATTERN.test(value)) {
    throw new HttpError(400, 'INVALID_FILE_INDEX', '文件序号非法');
  }
  const index = Number(value);
  if (!Number.isSafeInteger(index) || index <= 0) {
    throw new HttpError(400, 'INVALID_FILE_INDEX', '文件序号非法');
  }
  return index;
};

/**
 * 读取文件处置方式
 * @param value 原始值
 * @returns 处置方式
 */
const readDisposition = (value: unknown): NasFileDisposition => {
  if (value === undefined || value === null || value === '') {
    return 'attachment';
  }
  if (value === 'inline' || value === 'attachment') {
    return value;
  }
  throw new HttpError(400, 'INVALID_DISPOSITION', '不支持的文件处置方式');
};

/** 目录根视图 */
interface NasRootView {
  /** 展示名 */
  name: string;
  /** 绝对路径 */
  path: string;
}

/** 目录浏览视图 */
interface NasListingView {
  /** 当前目录 */
  path: string;
  /** 上级目录 */
  parentPath: string | null;
  /** 面包屑 */
  breadcrumbs: NasRootView[];
  /** 条目 */
  entries: Array<{
    /** 展示名 */
    name: string;
    /** 绝对路径 */
    path: string;
    /** 条目类型 */
    kind: 'directory' | 'file';
  }>;
  /** 是否截断 */
  truncated: boolean;
}

/**
 * 构建面包屑
 * @param root 授权根目录
 * @param target 目标路径
 * @returns 面包屑
 */
const buildBreadcrumbs = (
  root: NasRootView,
  target: string,
): NasRootView[] => {
  const breadcrumbs: NasRootView[] = [root];
  const relative = path.relative(root.path, target);
  if (!relative) {
    return breadcrumbs;
  }
  let current = root.path;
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
 * 构建目录浏览视图
 * @param requested 请求路径
 * @param entries 当前条目
 * @param roots 授权根目录
 * @returns 浏览视图
 */
const buildListing = (
  requested: string,
  entries: NasDirectoryEntry[],
  roots: NasDirectoryEntry[],
): NasListingView => {
  const rootViews = roots.map((entry) => ({
    name: entry.name,
    path: entry.path,
  }));
  const target = requested ? path.resolve(requested) : '';
  const root = target
    ? [...rootViews]
        .sort((left, right) => right.path.length - left.path.length)
        .find((item) => isPathInside(item.path, target))
    : undefined;
  return {
    path: requested,
    parentPath:
      root && target !== root.path ? path.dirname(target) : null,
    breadcrumbs: root ? buildBreadcrumbs(root, target) : [],
    entries: entries.map((entry) => ({
      name: entry.name,
      path: entry.path,
      kind: entry.directory ? 'directory' : 'file',
    })),
    truncated: false,
  };
};

/**
 * 创建 NAS 平台路由
 * @param options 选项
 * @returns 路由实例
 */
export const createNasRouter = (options: NasRouterOptions): Router => {
  const router = Router();

  router.get(
    '/nas/status',
    asyncHandler(async (_req, res) => {
      const identity = readNasIdentity(res);
      const principal = readPrincipal(res);
      if (!identity || !principal) {
        throw new HttpError(401, 'NAS_IDENTITY_REJECTED', 'NAS 账号校验失败');
      }
      const roots = await options.runtime.files
        .browse(identity)
        .then((entries) => entries.map((entry) => entry.path))
        .catch(() => []);
      res.status(200).json({
        mode: 'nas',
        platform: identity.platform,
        user: {
          id: principal.id,
          username: principal.username,
          administrator: identity.administrator,
          roles: [...principal.roles],
        },
        canManageAll: canManageAll(principal.roles),
        roots,
      });
    }),
  );

  router.get(
    '/nas/browse',
    asyncHandler(async (req, res) => {
      const identity = readNasIdentity(res);
      if (!identity) {
        throw new HttpError(401, 'NAS_IDENTITY_REJECTED', 'NAS 账号校验失败');
      }
      const requested = readOptionalString(req.query.path, 'path') ?? '';
      const entries = await options.runtime.files.browse(identity, requested);
      const roots = await options.runtime.files.browse(identity);
      res.status(200).json({
        path: requested,
        entries,
        roots: roots.map((entry) => ({
          name: entry.name,
          path: entry.path,
        })),
        listing: buildListing(requested, entries, roots),
      });
    }),
  );

  router.post(
    '/nas/files/remove',
    asyncHandler(async (req, res) => {
      const identity = readNasIdentity(res);
      if (!identity) {
        throw new HttpError(401, 'NAS_IDENTITY_REJECTED', 'NAS 账号校验失败');
      }
      const body = readBodyObject(req.body);
      const path = readOptionalString(body.path, 'path');
      if (!path) {
        throw new HttpError(400, 'INVALID_NAS_PATH', 'NAS 路径不能为空');
      }
      await options.runtime.files.remove(identity, path);
      res.status(200).json({ path, removed: true });
    }),
  );

  router.post(
    '/nas/tasks/:gid/authorize',
    asyncHandler(async (req, res) => {
      const identity = readNasIdentity(res);
      const principal = readPrincipal(res);
      if (!identity || !principal) {
        throw new HttpError(401, 'NAS_IDENTITY_REJECTED', 'NAS 账号校验失败');
      }
      const gid = readGid(
        typeof req.params.gid === 'string' ? req.params.gid : '',
      );
      const body = readBodyObject(req.body);
      const permission = readPermission(body.permission);
      const task = await options.deps.core.getTask(gid);
      const report = await options.taskAccess.authorizeOutputs(
        identity,
        principal,
        {
          gid,
          dir: task.dir,
          files: task.files.map((file) => file.path),
        },
        permission,
      );
      res.status(200).json({ gid, permission, ...report });
    }),
  );

  /** 下载或内联打开任务输出文件 */
  const fileContentHandler = asyncHandler(async (req, res) => {
    const identity = readNasIdentity(res);
    const principal = readPrincipal(res);
    if (!identity || !principal) {
      throw new HttpError(401, 'NAS_IDENTITY_REJECTED', 'NAS 账号校验失败');
    }
    const gid = readGid(
      typeof req.params.gid === 'string' ? req.params.gid : '',
    );
    const index = readFileIndex(req.params.index);
    const disposition = readDisposition(
      readOptionalString(req.query.disposition, 'disposition'),
    );
    const task = await options.deps.core.getTask(gid);
    const file = task.files.find((item) => item.index === index);
    if (!file) {
      throw new HttpError(404, 'TASK_FILE_NOT_FOUND', '任务文件不存在');
    }
    const authorized = await options.taskAccess.authorizeFileRead(
      identity,
      principal,
      {
        gid,
        dir: task.dir,
        files: task.files.map((item) => item.path),
      },
      file.path,
    );
    await sendNasFileContent(req, res, {
      filePath: authorized,
      disposition,
    });
  });

  router.get('/nas/tasks/:gid/files/:index/content', fileContentHandler);
  router.head('/nas/tasks/:gid/files/:index/content', fileContentHandler);

  return router;
};
