/**
 * workspaceSnapshot — 工作区持久化快照 V2（唯一 electron-store 实例持有方）。
 *
 * V1 → V2 增量：新增 refsByProject（参考项目按主项目记忆）与 untitledConfigPath（组合工作区临时文件）。
 * 兼容约束：V1 数据（仅 root + recents）读出自动补齐默认字段，零迁移；
 * workspaceRpc 及兄弟服务（gitRpc 等）经本模块读写同一 store 实例，避免双实例写覆盖。
 */

import Store from 'electron-store';
import path from 'node:path';
import { StoreStorageKey } from '../../../../consts';
import { buildFolder, normRootKey, type YunaFolder } from '../../types/ide/workspaceFolders';

/** 工作区持久化快照 V2（electron-store 落盘形状） */
export interface IdeWorkspaceSnapshotV2 {
  /** 主项目根绝对路径（字段名与 V1 一致）；null 表示未挂载 */
  root: string | null;
  /** 最近工作区列表 */
  recents: string[];
  /** 参考项目按主项目记忆：key = normRootKey(主根)，value = 参考项目绝对路径列表 */
  refsByProject: Record<string, string[]>;
  /** untitled 组合工作区临时 .yuna-workspace 绝对路径；null 表示无未保存组合 */
  untitledConfigPath: string | null;
}

/** 工作区状态 electron-store（独立窗口共享；jest 环境由 .erb mock 提供内存实现） */
export const workspaceStore = new Store<Record<string, unknown>>({
  name: 'ide-yuna-workspace',
});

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

/** 读取快照 V2（V1 脏数据缺键兜底 + 非法字段过滤） */
export function readWorkspaceSnapshotV2(): IdeWorkspaceSnapshotV2 {
  const raw = workspaceStore.get(StoreStorageKey.IdeYunaWorkspaceStore) as
    | Record<string, unknown>
    | undefined;
  return {
    root: typeof raw?.root === 'string' && raw.root ? raw.root : null,
    recents: toStringArray(raw?.recents),
    refsByProject: sanitizeRefs(raw?.refsByProject),
    untitledConfigPath:
      typeof raw?.untitledConfigPath === 'string' && raw.untitledConfigPath
        ? raw.untitledConfigPath
        : null,
  };
}

/** 写入快照 V2（canonical 化：root 为空时 untitled 组合失效归 null；refs 记忆保留供跨会话恢复） */
export function writeWorkspaceSnapshotV2(snapshot: IdeWorkspaceSnapshotV2): void {
  const canonical: IdeWorkspaceSnapshotV2 = {
    root: typeof snapshot.root === 'string' && snapshot.root ? snapshot.root : null,
    recents: toStringArray(snapshot.recents),
    refsByProject: sanitizeRefs(snapshot.refsByProject),
    untitledConfigPath:
      snapshot.root &&
      typeof snapshot.untitledConfigPath === 'string' &&
      snapshot.untitledConfigPath
        ? snapshot.untitledConfigPath
        : null,
  };
  workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, canonical);
}

/** 清空工作区快照存储（重置 IDE 数据目录用） */
export function clearWorkspaceSnapshotStore(): void {
  workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
}

/** 读取当前工作区根（workspaceRpc re-export 供兄弟服务兼容；新代码直接从本模块导入） */
export const readIdeWorkspaceRoot = (): string | null => readWorkspaceSnapshotV2().root;

/**
 * 物化当前快照的 folder 列表：主项目在前（rootKey='main'），其后为当前主项目记忆中的参考项目。
 * 纯数据组装，不做磁盘存在性校验（校验由 RPC 动作层负责）。
 */
export function buildCurrentFolders(snapshot: IdeWorkspaceSnapshotV2): YunaFolder[] {
  if (!snapshot.root) {
    return [];
  }
  const main = buildFolder('main', snapshot.root);
  const refPaths = snapshot.refsByProject[normRootKey(snapshot.root)] ?? [];
  const refs = refPaths.map((p) => buildFolder('reference', p));
  return [main, ...refs];
}

/**
 * 解析终端 cwd（语义与原 terminalRpc 内联逻辑逐字节一致）：
 * - 绝对路径直通（含参考项目根目录——终端持有 OS 级全盘权限，无需拼接主根）
 * - 相对路径拼接主项目根；未挂载时保持原值
 * - 空值缺省主项目根；未挂载返回 null（调用方保持 payload.cwd 不设置）
 */
export function resolveTerminalCwd(rawCwd: string): string | null {
  const snapshot = readWorkspaceSnapshotV2();
  const wsRoot = snapshot.root;
  const trimmed = rawCwd.trim();
  if (trimmed) {
    if (path.isAbsolute(trimmed)) {
      return trimmed;
    }
    return wsRoot ? path.join(wsRoot, trimmed) : trimmed;
  }
  return wsRoot ?? null;
}
