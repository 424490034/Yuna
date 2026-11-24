/**
 * workspaceSnapshotStore — 工作区持久化快照的存储读写与身份键派生（唯一 electron-store 实例持有方）。
 *
 * V1 → V2 增量：新增 refsByProject（参考项目按主项目记忆）与 untitledConfigPath（组合工作区临时文件）。
 * 兼容约束：V1 数据（仅 root + recents）读出自动补齐默认字段，零迁移；
 * 兄弟服务经本模块读写同一 store 实例，避免双实例写覆盖。
 */

import Store from 'electron-store';
import { StoreStorageKey } from '../../../../consts';
import { normRootKey } from '../../types/ide/workspaceFolders';

/** 工作区持久化快照 V3（V2 形状 + 显式身份键；identity 缺省时按规则推导，零迁移） */
export interface IdeWorkspaceSnapshotV2 {
  /** 主项目根绝对路径（字段名与 V1 一致）；null 表示未挂载 */
  root: string | null;
  /** 最近工作区列表 */
  recents: string[];
  /** 参考项目按工作区记忆：key = 身份键（folder:/untitled:/file: 前缀），value = 参考项目绝对路径列表 */
  refsByProject: Record<string, string[]>;
  /** untitled 组合工作区临时 .yuna-workspace 绝对路径；null 表示无未保存组合 */
  untitledConfigPath: string | null;
  /**
   * 上次工作区的载体文件路径（含 untitled 临时与已保存 .yuna-workspace）：
   * 窗口关闭时随「上次工作区」落盘，作为下次启动的恢复种子。
   * 缺省 null 表示上次工作区为普通目录（身份回落 folder:主根，存量快照兼容）。
   */
  lastConfigPath?: string | null;
  /** 当前工作区身份键（folder:/untitled:/file: 前缀）；null 时按 untitled/root 推导（存量兼容） */
  identity?: string | null;
}

/** 身份键前缀（工作区三形态语义） */
export const IDENTITY_FOLDER = 'folder:';
export const IDENTITY_UNTITLED = 'untitled:';
export const IDENTITY_FILE = 'file:';

/** 工作区 store 的 globalThis 挂载键（跨 chunk 共享同一内存缓存） */
const WORKSPACE_STORE_GLOBAL_KEY = '__yuna_ide_workspace_store__';

/** globalThis 容器形状（避免宽松索引访问） */
interface WorkspaceStoreGlobalContainer {
  [WORKSPACE_STORE_GLOBAL_KEY]?: Store<Record<string, unknown>>;
}

/**
 * 获取工作区状态 electron-store 进程级单例。
 * 主进程产物按 chunk 切分时避免多份实例各自缓存导致写入方与读取方互不可见。
 */
function getWorkspaceStore(): Store<Record<string, unknown>> {
  const container = globalThis as unknown as WorkspaceStoreGlobalContainer;
  if (!container[WORKSPACE_STORE_GLOBAL_KEY]) {
    container[WORKSPACE_STORE_GLOBAL_KEY] = new Store<Record<string, unknown>>({
      name: 'ide-yuna-workspace',
    });
  }
  return container[WORKSPACE_STORE_GLOBAL_KEY];
}

/** 工作区状态 electron-store（独立窗口共享；jest 环境由 .erb mock 提供内存实现） */
export const workspaceStore = getWorkspaceStore();

/** 将未知值过滤为字符串数组（丢弃非字符串与空串项） */
function toStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    : [];
}

/** 将未知值归一为合法 refsByProject（非法键/值丢弃，保持按主项目记忆的形状） */
function sanitizeRefs(raw: unknown): Record<string, string[]> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const out: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!key.trim()) {
      continue;
    }
    const paths = toStringArray(value);
    if (paths.length > 0) {
      out[key] = paths;
    }
  }
  return out;
}

/** 读取快照 V3（V1/V2 脏数据缺键兜底 + 非法字段过滤 + identity 缺省推导） */
export function readWorkspaceSnapshotV2(): IdeWorkspaceSnapshotV2 {
  const raw = workspaceStore.get(StoreStorageKey.IdeYunaWorkspaceStore) as
    | Record<string, unknown>
    | undefined;
  const snapshot: IdeWorkspaceSnapshotV2 = {
    root: typeof raw?.root === 'string' && raw.root ? raw.root : null,
    recents: toStringArray(raw?.recents),
    refsByProject: sanitizeRefs(raw?.refsByProject),
    untitledConfigPath:
      typeof raw?.untitledConfigPath === 'string' && raw.untitledConfigPath
        ? raw.untitledConfigPath
        : null,
    lastConfigPath:
      typeof raw?.lastConfigPath === 'string' && raw.lastConfigPath ? raw.lastConfigPath : null,
    identity:
      typeof raw?.identity === 'string' && raw.identity ? raw.identity : null,
  };
  // info identity 缺省（存量快照）时按 untitled/root 推导，保证旧数据零迁移即可用
  if (!snapshot.identity && snapshot.root) {
    snapshot.identity = snapshot.untitledConfigPath
      ? workspaceFileIdentityOf(snapshot.untitledConfigPath)
      : folderIdentityOf(snapshot.root);
  }
  return snapshot;
}

/** 写入快照 V3（canonical 化：root 为空时 untitled/identity 失效归 null；refs 记忆保留供跨会话恢复） */
export function writeWorkspaceSnapshotV2(snapshot: IdeWorkspaceSnapshotV2): void {
  const hasRoot = typeof snapshot.root === 'string' && snapshot.root;
  const canonical: IdeWorkspaceSnapshotV2 = {
    root: hasRoot ? snapshot.root : null,
    recents: toStringArray(snapshot.recents),
    refsByProject: sanitizeRefs(snapshot.refsByProject),
    untitledConfigPath:
      hasRoot &&
      typeof snapshot.untitledConfigPath === 'string' &&
      snapshot.untitledConfigPath
        ? snapshot.untitledConfigPath
        : null,
    lastConfigPath:
      hasRoot && typeof snapshot.lastConfigPath === 'string' && snapshot.lastConfigPath
        ? snapshot.lastConfigPath
        : null,
    identity: hasRoot && typeof snapshot.identity === 'string' && snapshot.identity
      ? snapshot.identity
      : null,
  };
  workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, canonical);
}

/**
 * MRU 窗口级合并：把新近路径并入既有最近列表（大小写归一后去重，新项在前）。
 * 多个窗口各自记录最近打开时保留彼此写入，避免整表覆盖丢项。
 * @param existing 既有最近列表
 * @param incoming 本次新增/置顶路径
 * @param limit 列表上限
 * @returns 合并后的最近列表
 */
export function mergeRecentPaths(
  existing: readonly string[],
  incoming: readonly string[],
  limit = 500,
): string[] {
  const merged: string[] = [];
  const seen = new Set<string>();
  for (const item of [...incoming, ...existing]) {
    if (typeof item !== 'string' || item.trim() === '') {
      continue;
    }
    const key = normRootKey(item);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    merged.push(item);
    if (merged.length >= limit) {
      break;
    }
  }
  return merged;
}

/** 清空工作区快照存储（重置 IDE 数据目录用） */
export function clearWorkspaceSnapshotStore(): void {
  workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
}

/**
 * 解析启动种子的载体文件路径（新宿主/布局窗口按上次工作区恢复身份用）：
 * 优先 lastConfigPath（含已保存 .yuna-workspace，重装/重启后其下会话列表才可见）；
 * 存量快照无该字段时回落 untitledConfigPath（旧的未保存态语义）。
 */
export function resolveStartupConfigPath(snapshot: IdeWorkspaceSnapshotV2): string | null {
  if (typeof snapshot.lastConfigPath === 'string' && snapshot.lastConfigPath) {
    return snapshot.lastConfigPath;
  }
  return snapshot.untitledConfigPath;
}

/** 读取当前工作区根（workspaceRpc re-export 供兄弟服务兼容；新代码直接从本模块导入） */
export const readIdeWorkspaceRoot = (): string | null => readWorkspaceSnapshotV2().root;

/** 由任意路径生成 folder 身份键（归一 + 前缀） */
export function folderIdentityOf(absPath: string): string {
  return `${IDENTITY_FOLDER}${normRootKey(absPath)}`;
}

/** 由 .yuna-workspace 文件路径生成工作区身份键（untitled 临时文件与已保存文件同构） */
export function workspaceFileIdentityOf(configPath: string): string {
  const normalized = normRootKey(configPath);
  // info untitled 临时文件位于 userData/workspaces 目录下，用 untitled 前缀区隔已保存文件
  return isUntitledConfigPath(configPath)
    ? `${IDENTITY_UNTITLED}${normalized}`
    : `${IDENTITY_FILE}${normalized}`;
}

/** 判断 configPath 是否为 untitled 临时工作区文件（按存储目录约定判定） */
export function isUntitledConfigPath(configPath: string): boolean {
  const normalized = normRootKey(configPath);
  return normalized.includes('/workspaces/') && normalized.endsWith('.yuna-workspace');
}
