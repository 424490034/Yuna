/** DSH 官方工作区契约到 IDE 主进程的 RPC 适配。 */

import fs from 'node:fs/promises';
import { app } from 'electron';
import os from 'node:os';
import path from 'node:path';
import {
  archiveAllDshWorkspaceSessions,
  archiveDshSession,
  createDshWorkspace,
  deleteDshWorkspace,
  DshWorkspaceRegistryError,
  getDshWorkspaceSnapshot,
  importDshWorkspace,
  initializeDshDefaultWorkspace,
  insertDshSessionBefore,
  insertDshWorkspaceBefore,
  pinDshSession,
  renameDshWorkspace,
  unarchiveDshSession,
  unpinDshSession,
  type DshWorkspaceArchiveDetails,
} from './dshWorkspaceRegistry';
import { argAt, asRecord, asString, type IdeWorkspaceRpcResp, type WorkspaceHandlerMap } from './workspaceRpcShared';
import { broadcastToYunaWindows } from '../../../routerWin/ide/yunaAppWindow';
import { guardWorkspaceRoot } from './workspaceRootGuard';

const MAX_DIRECTORY_ENTRIES = 5000;

function errorResponse(error: unknown): {
  ok: false;
  error: string;
  details?: DshWorkspaceArchiveDetails;
} {
  if (error instanceof DshWorkspaceRegistryError) {
    const publicCode =
      error.code === 'workspace/session-not-found'
        ? 'session/not-found'
        : error.code === 'workspace/session-not-member'
          ? 'workspace/move-invalid'
          : error.code === 'workspace/invalid' || error.code === 'workspace/invalid-title'
            ? 'gateway/bad-request'
            : error.code === 'workspace/stop-unsupported'
              ? 'gateway/internal'
              : error.code;
    return {
      ok: false,
      error: publicCode,
      ...(error.details === undefined ? {} : { details: error.details }),
    };
  }
  return {
    ok: false,
    error: error instanceof Error ? error.message : String(error),
  };
}

function notifyDshWorkspaceChanged(): void {
  broadcastToYunaWindows('ide-chat:event', { type: 'dsh_workspace_changed' });
}

function dshWorkspaceResponse(value: object): IdeWorkspaceRpcResp {
  // DSH 的 error 是结构化远程错误，通用 IDE RPC 的 error 字段仅覆盖字符串错误。
  return value as unknown as IdeWorkspaceRpcResp;
}

function optionRecord(value: unknown): Record<string, unknown> {
  return asRecord(value);
}

/** 生成从盘符/文件系统根到当前目录的面包屑，根节点显示完整路径。 */
function directoryCrumbs(target: string): Array<{ name: string; path: string; hidden: boolean }> {
  const parsed = path.parse(target);
  const crumbs: Array<{ name: string; path: string; hidden: boolean }> = [];
  if (!parsed.root) {
    return crumbs;
  }
  crumbs.push({ name: parsed.root, path: parsed.root, hidden: false });
  const relative = path.relative(parsed.root, target);
  if (!relative) {
    return crumbs;
  }
  let current = parsed.root;
  for (const segment of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    crumbs.push({ name: segment, path: current, hidden: false });
  }
  return crumbs;
}

async function listDirectory(rawPath?: string): Promise<{
  ok: true;
  path: string;
  home: string;
  crumbs: Array<{ name: string; path: string; hidden: boolean }>;
  entries: Array<{ name: string; path: string; hidden: boolean }>;
  truncated: boolean;
}> {
  const requested = rawPath?.trim() || os.homedir();
  if (!path.isAbsolute(requested)) {
    throw new DshWorkspaceRegistryError('directory-picker/unreadable', 'directory path is not absolute');
  }
  const absolute = path.resolve(requested);
  let rawEntries: import('node:fs').Dirent[];
  try {
    rawEntries = await fs.readdir(absolute, { withFileTypes: true });
  } catch {
    throw new DshWorkspaceRegistryError('directory-picker/unreadable', `cannot list directory: ${absolute}`);
  }
  const entries: Array<{ name: string; path: string; hidden: boolean }> = [];
  for (const entry of rawEntries) {
    let isDirectory = entry.isDirectory();
    if (entry.isSymbolicLink()) {
      try {
        isDirectory = (await fs.stat(path.join(absolute, entry.name))).isDirectory();
      } catch {
        isDirectory = false;
      }
    }
    if (!isDirectory) {
      continue;
    }
    entries.push({
      name: entry.name,
      path: path.join(absolute, entry.name),
      hidden: entry.name.startsWith('.'),
    });
  }
  entries.sort((left, right) => left.name.localeCompare(right.name));
  return {
    ok: true,
    path: absolute,
    home: path.resolve(os.homedir()),
    crumbs: directoryCrumbs(absolute),
    entries: entries.slice(0, MAX_DIRECTORY_ENTRIES),
    truncated: entries.length > MAX_DIRECTORY_ENTRIES,
  };
}

async function createDirectory(rawParent: string, rawName: string): Promise<string> {
  const parent = rawParent.trim();
  const name = rawName.trim();
  if (!path.isAbsolute(parent)) {
    throw new DshWorkspaceRegistryError('directory-picker/create-failed', `parent is not absolute: ${parent}`);
  }
  if (
    !name ||
    name === '.' ||
    name === '..' ||
    name.includes('/') ||
    name.includes('\\') ||
    path.basename(name) !== name
  ) {
    throw new DshWorkspaceRegistryError('directory-picker/create-failed', `invalid directory name: ${name}`);
  }
  const child = path.join(path.resolve(parent), name);
  try {
    await fs.mkdir(child);
    return child;
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code ?? '')
        : '';
    throw new DshWorkspaceRegistryError(
      code === 'EEXIST' ? 'directory-picker/exists' : 'directory-picker/create-failed',
      code === 'EEXIST' ? `directory already exists: ${child}` : `cannot create directory: ${child}`,
    );
  }
}

async function canonicalDirectory(rawPath: string): Promise<string | null> {
  try {
    const canonical = await fs.realpath(path.resolve(rawPath));
    return (await fs.stat(canonical)).isDirectory() ? canonical : null;
  } catch {
    return null;
  }
}

function legacyImportPayload(value: unknown): {
  identity: string;
  path: string;
  title?: string;
  workspaceId?: string;
  createdAt?: string;
  updatedAt?: string;
} {
  const record = optionRecord(value);
  return {
    identity: asString(record.identity),
    path: asString(record.path),
    title: asString(record.title) || undefined,
    workspaceId: asString(record.workspaceId) || undefined,
    createdAt: asString(record.createdAt) || undefined,
    updatedAt: asString(record.updatedAt) || undefined,
  };
}

/** DSH 工作区、归档、pin、排序与目录浏览动作表。 */
export const dshWorkspaceHandlers: WorkspaceHandlerMap = {
  'workspace:dshSnapshot': (): IdeWorkspaceRpcResp =>
    dshWorkspaceResponse({ ok: true, ...getDshWorkspaceSnapshot() }),

  'workspace:dshCreate': async ({ args }) => {
    try {
      const input = argAt(args, 0);
      const rawPath = typeof input === 'string' ? input : asString(optionRecord(input).path);
      const absolute = rawPath.trim() ? path.resolve(rawPath.trim()) : '';
      const canonical = absolute ? await canonicalDirectory(absolute) : null;
      if (!canonical) {
        return { ok: false, error: 'workspace/invalid-path' };
      }
      // info DSH 工作区同样会成为会话工作目录：安装目录/数据目录重叠的根一律按无效路径拒绝
      if (!guardWorkspaceRoot(canonical).ok) {
        return { ok: false, error: 'workspace/invalid-path' };
      }
      const result = createDshWorkspace(canonical);
      notifyDshWorkspaceChanged();
      return { ok: true, ...result };
    } catch (error) {
      return errorResponse(error);
    }
  },

  'workspace:dshInitializeDefault': async () => {
    try {
      const workspace = await initializeDshDefaultWorkspace(async () => {
        const target = path.join(app.getPath('documents'), 'deepseek-harness', 'default-workspace');
        await fs.mkdir(target, { recursive: true });
        const canonical = await canonicalDirectory(target);
        if (!canonical) {
          throw new DshWorkspaceRegistryError(
            'workspace/invalid-path',
            `default workspace directory is unavailable: ${target}`,
          );
        }
        return canonical;
      });
      if (workspace) notifyDshWorkspaceChanged();
      return workspace ? { ok: true, workspace } : { ok: true };
    } catch (error) {
      return errorResponse(error);
    }
  },

  'workspace:dshImportLegacy': ({ args }) => {
    try {
      const inputs = Array.isArray(argAt(args, 0)) ? (argAt(args, 0) as unknown[]) : [argAt(args, 0)];
      let imported = false;
      for (const input of inputs) {
        const payload = legacyImportPayload(input);
        if (payload.identity && payload.path) {
          importDshWorkspace(payload);
          imported = true;
        }
      }
      if (imported) notifyDshWorkspaceChanged();
      return dshWorkspaceResponse({ ok: true, ...getDshWorkspaceSnapshot() });
    } catch (error) {
      return errorResponse(error);
    }
  },

  'workspace:dshRename': ({ args }) => {
    try {
      const input = optionRecord(argAt(args, 0));
      const workspaceId = asString(argAt(args, 0)) || asString(input.workspaceId);
      const title = asString(argAt(args, 1)) || asString(input.title);
      const workspace = renameDshWorkspace(workspaceId, title);
      notifyDshWorkspaceChanged();
      return { ok: true, workspace };
    } catch (error) {
      return errorResponse(error);
    }
  },

  'workspace:dshDelete': ({ args }) => {
    try {
      const input = argAt(args, 0);
      const workspaceId = typeof input === 'string' ? input : asString(optionRecord(input).workspaceId);
      deleteDshWorkspace(workspaceId);
      notifyDshWorkspaceChanged();
      return { ok: true, deleted: true };
    } catch (error) {
      return errorResponse(error);
    }
  },

  'workspace:dshInsertBefore': ({ args }) => {
    try {
      const input = optionRecord(argAt(args, 0));
      const workspaceId = asString(argAt(args, 0)) || asString(input.workspaceId);
      const beforeWorkspaceId =
        asString(argAt(args, 1)) || asString(input.beforeWorkspaceId) || undefined;
      insertDshWorkspaceBefore(workspaceId, beforeWorkspaceId);
      notifyDshWorkspaceChanged();
      return { ok: true, workspaceIds: getDshWorkspaceSnapshot().items.map((item) => item.workspaceId) };
    } catch (error) {
      return errorResponse(error);
    }
  },

  'workspace:dshArchiveSession': async ({ args }) => {
    try {
      const input = optionRecord(argAt(args, 0));
      const sessionId = asString(argAt(args, 0)) || asString(input.sessionId);
      const options =
        input.options && typeof input.options === 'object'
          ? optionRecord(input.options)
          : optionRecord(argAt(args, 1));
      await archiveDshSession(sessionId, { stopActivity: options.stopActivity === true });
      notifyDshWorkspaceChanged();
      return { ok: true, archivedSessionIds: getDshWorkspaceSnapshot().archivedSessionIds };
    } catch (error) {
      return errorResponse(error);
    }
  },

  'workspace:dshUnarchiveSession': ({ args }) => {
    try {
      const input = argAt(args, 0);
      const sessionId = typeof input === 'string' ? input : asString(optionRecord(input).sessionId);
      unarchiveDshSession(sessionId);
      notifyDshWorkspaceChanged();
      return { ok: true, archivedSessionIds: getDshWorkspaceSnapshot().archivedSessionIds };
    } catch (error) {
      return errorResponse(error);
    }
  },

  'workspace:dshArchiveAllSessions': async ({ args }) => {
    try {
      const input = argAt(args, 0);
      const workspaceId =
        typeof input === 'string' ? input : asString(optionRecord(input).workspaceId);
      const newlyArchivedSessionIds = await archiveAllDshWorkspaceSessions(workspaceId);
      notifyDshWorkspaceChanged();
      return {
        ok: true,
        archivedSessionIds: getDshWorkspaceSnapshot().archivedSessionIds,
        newlyArchivedSessionIds,
      };
    } catch (error) {
      return errorResponse(error);
    }
  },

  'workspace:dshPinSession': ({ args }) => {
    try {
      const input = argAt(args, 0);
      const sessionId = typeof input === 'string' ? input : asString(optionRecord(input).sessionId);
      pinDshSession(sessionId);
      notifyDshWorkspaceChanged();
      return { ok: true, pinnedSessionIds: getDshWorkspaceSnapshot().pinnedSessionIds };
    } catch (error) {
      return errorResponse(error);
    }
  },

  'workspace:dshUnpinSession': ({ args }) => {
    try {
      const input = argAt(args, 0);
      const sessionId = typeof input === 'string' ? input : asString(optionRecord(input).sessionId);
      unpinDshSession(sessionId);
      notifyDshWorkspaceChanged();
      return { ok: true, pinnedSessionIds: getDshWorkspaceSnapshot().pinnedSessionIds };
    } catch (error) {
      return errorResponse(error);
    }
  },

  'workspace:dshInsertSessionBefore': ({ args }) => {
    try {
      const input = optionRecord(argAt(args, 0));
      const workspaceId = asString(input.workspaceId);
      const sessionId = asString(input.sessionId);
      const beforeSessionId = asString(input.beforeSessionId) || undefined;
      const workspace = insertDshSessionBefore(workspaceId, sessionId, beforeSessionId);
      notifyDshWorkspaceChanged();
      return { ok: true, workspace };
    } catch (error) {
      return errorResponse(error);
    }
  },

  'workspace:dshListDirectory': async ({ args }) => {
    try {
      const input = argAt(args, 0);
      const target = typeof input === 'string' ? input : asString(optionRecord(input).path);
      return await listDirectory(target);
    } catch (error) {
      return errorResponse(error);
    }
  },

  'workspace:dshCreateDirectory': async ({ args }) => {
    try {
      const input = optionRecord(argAt(args, 0));
      const parent = asString(argAt(args, 0)) || asString(input.path);
      const name = asString(argAt(args, 1)) || asString(input.name);
      return { ok: true, path: await createDirectory(parent, name) };
    } catch (error) {
      return errorResponse(error);
    }
  },
};
