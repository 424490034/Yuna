/**
 * workspaceSnapshot — 工作区持久化快照 V2（唯一 electron-store 实例持有方）。
 *
 * V1 → V2 增量：新增 refsByProject（参考项目按主项目记忆）与 untitledConfigPath（组合工作区临时文件）。
 * 兼容约束：V1 数据（仅 root + recents）读出自动补齐默认字段，零迁移；
 * workspaceRpc 及兄弟服务（gitRpc 等）经本模块读写同一 store 实例，避免双实例写覆盖。
 */

import { app } from 'electron';
import Store from 'electron-store';
import fsSync from 'node:fs';
import path from 'node:path';
import { StoreStorageKey } from '../../../../consts';
import { buildFolder, normRootKey, type YunaFolder } from '../../types/ide/workspaceFolders';
import { resolveWorkspaceRefs } from './workspaceRefsFile';
import { parseWorkspaceFileContent, WORKSPACE_FILE_EXT } from './workspaceFileCore';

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
const IDENTITY_FOLDER = 'folder:';
const IDENTITY_UNTITLED = 'untitled:';
const IDENTITY_FILE = 'file:';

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

/** untitled 组合工作区临时文件目录（与 isUntitledConfigPath 的 workspaces 目录约定同源） */
const untitledWorkspacesDirOf = (): string => path.join(app.getPath('userData'), 'workspaces');

/** 启动种子结算结果（诊断与测试断言用） */
export type StartupSeedSettleResult = {
  /** 生效载体文件路径；null = 目录身份（无载体可挂） */
  configPath: string | null;
  /** 是否发生过种子修复（快照被写回：回挂或置空） */
  repaired: boolean;
  /** 本次清理的孤儿载体文件数 */
  removedOrphans: number;
};

/** 结算标记：每进程仅执行一次（宿主窗口注册前调用，重复调用直通） */
let startupSeedSettled = false;

/** 重置结算标记（仅测试使用） */
export function resetStartupSeedSettleForTest(): void {
  startupSeedSettled = false;
}

/** 载体文件名时间戳前缀解析（<毫秒时间戳>-<8 位十六进制>.yuna-workspace；不匹配返回 0） */
function untitledFileTimestampOf(fileName: string): number {
  const m = /^(\d+)-[0-9a-f]{8}\.yuna-workspace$/i.exec(fileName);
  return m ? Number.parseInt(m[1], 10) : 0;
}

/** 判断载体文件是否有效（存在且内容可解析为工作区文件；不校验主根目录存在） */
function isUsableCarrierFile(abs: string): boolean {
  try {
    return parseWorkspaceFileContent(fsSync.readFileSync(abs, 'utf-8'), abs).ok;
  } catch {
    return false;
  }
}

/**
 * 启动种子结算（同步；宿主窗口注册前调用一次）：
 * 1. 清理 untitled 目录中不可解析的孤儿载体（删文件 + 最近列表剔除；读取失败的文件跳过不删）；
 * 2. 种子载体有效（存在且可解析，含目录外的已保存文件）→ 直通使用；
 * 3. 种子失效 → 回挂目录内文件名时间戳最新的可解析载体（root/identity/untitled/lastConfigPath 一并修复）；
 * 4. 无可挂载体 → 失效种子置空，启动按目录身份恢复。
 * 仅校验载体文件可解析性，不校验主根目录存在（移动盘/断连场景不误删历史）。
 */
export function settleStartupUntitledSeedSync(
  opts?: { untitledDir?: string },
): StartupSeedSettleResult {
  // info 结算幂等：种子恢复只在首个宿主窗口注册前执行一次，重复调用仅回读现状
  if (startupSeedSettled) {
    return {
      configPath: resolveStartupConfigPath(readWorkspaceSnapshotV2()),
      repaired: false,
      removedOrphans: 0,
    };
  }
  startupSeedSettled = true;
  const dir = opts?.untitledDir ?? untitledWorkspacesDirOf();
  const snapshot = readWorkspaceSnapshotV2();
  let removedOrphans = 0;
  const deletedPaths: string[] = [];
  const validCarriers = new Map<string, string>();
  // 扫描 untitled 目录：可解析载体入候选，不可解析为孤儿（读取失败跳过，不当孤儿误删）
  let entries: fsSync.Dirent[] = [];
  try {
    entries = fsSync.readdirSync(dir, { withFileTypes: true });
  } catch {
    entries = [];
  }
  for (const ent of entries) {
    if (!ent.isFile() || !ent.name.toLowerCase().endsWith(WORKSPACE_FILE_EXT)) {
      continue;
    }
    const abs = path.join(dir, ent.name);
    let content: string;
    try {
      content = fsSync.readFileSync(abs, 'utf-8');
    } catch {
      continue;
    }
    const parsed = parseWorkspaceFileContent(content, abs);
    if (parsed.ok) {
      validCarriers.set(abs, parsed.mainRoot);
    } else {
      try {
        fsSync.rmSync(abs, { force: true });
        removedOrphans += 1;
        deletedPaths.push(abs);
      } catch {
        // 删除失败保留文件与最近列表条目，等待下次启动重试
      }
    }
  }
  // 孤儿清理后同步最近列表（仅剔除已成功删除的路径）
  if (deletedPaths.length > 0) {
    const deletedKeys = new Set(deletedPaths.map((p) => normRootKey(p)));
    snapshot.recents = snapshot.recents.filter((p) => !deletedKeys.has(normRootKey(p)));
  }
  // info 死条目清理：指向 untitled 目录但文件已不存在的最近列表条目剔除（保存/丢弃删文件遗留）
  let recentsDirty = deletedPaths.length > 0;
  const deadRecents = snapshot.recents.filter(
    (p) => isUntitledConfigPath(p) && !fsSync.existsSync(p),
  );
  if (deadRecents.length > 0) {
    const deadKeys = new Set(deadRecents.map((p) => normRootKey(p)));
    snapshot.recents = snapshot.recents.filter((p) => !deadKeys.has(normRootKey(p)));
    recentsDirty = true;
  }
  const candidate = resolveStartupConfigPath(snapshot);
  if (candidate && isUsableCarrierFile(candidate)) {
    // info 种子有效：孤儿/死条目清理后按需落盘最近列表，种子本身不动
    if (recentsDirty) {
      writeWorkspaceSnapshotV2(snapshot);
    }
    return { configPath: candidate, repaired: false, removedOrphans };
  }
  // 种子失效：回挂文件名时间戳最新的可解析载体（root/identity/untitled/lastConfigPath 一并修复）
  const newest = [...validCarriers.entries()].sort(
    (a, b) =>
      untitledFileTimestampOf(path.basename(b[0])) -
      untitledFileTimestampOf(path.basename(a[0])),
  )[0];
  if (newest) {
    const [abs, mainRoot] = newest;
    snapshot.root = mainRoot;
    snapshot.identity = workspaceFileIdentityOf(abs);
    snapshot.untitledConfigPath = isUntitledConfigPath(abs) ? abs : null;
    snapshot.lastConfigPath = abs;
    writeWorkspaceSnapshotV2(snapshot);
    return { configPath: abs, repaired: true, removedOrphans };
  }
  // 无载体可挂：失效种子置空（root 保留，启动按目录身份恢复）
  if (candidate) {
    const candidateKey = normRootKey(candidate);
    if (snapshot.lastConfigPath && normRootKey(snapshot.lastConfigPath) === candidateKey) {
      snapshot.lastConfigPath = null;
    }
    if (snapshot.untitledConfigPath && normRootKey(snapshot.untitledConfigPath) === candidateKey) {
      snapshot.untitledConfigPath = null;
    }
    writeWorkspaceSnapshotV2(snapshot);
    return { configPath: null, repaired: true, removedOrphans };
  }
  if (recentsDirty) {
    writeWorkspaceSnapshotV2(snapshot);
  }
  return { configPath: null, repaired: false, removedOrphans };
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

/**
 * 读取当前工作区身份键（显式 identity 优先；缺省按 untitled/root 推导）：
 * 身份即目录——绑定子项目升级 untitled，保存转 file，重开目录回 folder。
 */
export function readIdeWorkspaceIdentity(): string | null {
  const snapshot = readWorkspaceSnapshotV2();
  if (!snapshot.root) {
    return null;
  }
  return snapshot.identity ?? folderIdentityOf(snapshot.root);
}

/**
 * 存量 refsByProject 键迁移：旧 normRootKey 裸键 → folder: 前缀键（幂等；带前缀的键原样保留）。
 * 在读取侧按需调用；不主动写回（写入时由各动作随快照一并落盘）。
 */
export function migrateLegacyRefsKeys(snapshot: IdeWorkspaceSnapshotV2): IdeWorkspaceSnapshotV2 {
  const out: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(snapshot.refsByProject)) {
    if (
      key.startsWith(IDENTITY_FOLDER) ||
      key.startsWith(IDENTITY_UNTITLED) ||
      key.startsWith(IDENTITY_FILE)
    ) {
      out[key] = value;
    } else {
      out[`${IDENTITY_FOLDER}${key}`] = value;
    }
  }
  return { ...snapshot, refsByProject: out };
}

/** 读取当前身份键下的参考项目记忆（自动兼容存量裸键） */
export function readRefsForIdentity(snapshot: IdeWorkspaceSnapshotV2, identity: string): string[] {
  if (snapshot.refsByProject[identity]) {
    return snapshot.refsByProject[identity];
  }
  // info 存量兼容：folder 身份回退查裸键（旧 normRootKey 键）
  if (identity.startsWith(IDENTITY_FOLDER)) {
    return snapshot.refsByProject[identity.slice(IDENTITY_FOLDER.length)] ?? [];
  }
  return [];
}

/**
 * 从 folder 身份键提取主项目根目录（非 folder 身份返回 null）。
 * 参考项目清单文件锚定目录身份：仓库内文件随工作区走，untitled/file 态另有载体文件回写机制。
 */
export function mainRootOfIdentity(identity: string): string | null {
  if (!identity.startsWith(IDENTITY_FOLDER)) {
    return null;
  }
  const raw = identity.slice(IDENTITY_FOLDER.length);
  return raw ? raw : null;
}

/**
 * 读取当前身份键下的参考项目记忆（清单文件优先）：
 * folder 目录身份时仓库内 .yuna/references.json 为权威（跨实例一致），
 * 文件缺失回退 store 记忆（存量兼容）；untitled/file 身份另有载体文件，恒走 store。
 */
export function readRefsForIdentityWithFile(
  snapshot: IdeWorkspaceSnapshotV2,
  identity: string,
): string[] {
  const storeRefs = readRefsForIdentity(snapshot, identity);
  const mainRoot = mainRootOfIdentity(identity);
  if (!mainRoot) {
    return storeRefs;
  }
  return resolveWorkspaceRefs(mainRoot, storeRefs);
}

export function isWorkspaceIdentityKey(value: string): boolean {
  return (
    value.startsWith(IDENTITY_FOLDER) ||
    value.startsWith(IDENTITY_UNTITLED) ||
    value.startsWith(IDENTITY_FILE)
  );
}

/**
 * 绑定值 → 身份键（threads[].workspaceRoot 既可能是身份键，也可能是存量裸路径）：
 * 身份键原样返回；裸路径归一为 folder: 键（与 addReference / 线程创建写入同源）；
 * 空值/非字符串/纯空白返回 null。
 */
export function normalizeIdentityKey(bound: string | null | undefined): string | null {
  if (typeof bound !== 'string') {
    return null;
  }
  const value = bound.trim();
  if (!value) {
    return null;
  }
  return isWorkspaceIdentityKey(value) ? value : folderIdentityOf(value);
}

/**
 * 工作区身份解析优先级：线程绑定 → 调用窗口 → 全局快照。
 * 参考项目根与工具只读白名单必须与调用方（线程归属）同源：
 * editor 独立窗口下窗口身份 ≠ 全局身份，用全局身份取 refs 会得到空清单，
 * 模型因此读不到用户已添加的参考项目（表现为「模型说无法读取参考项目文件」）。
 */
export function resolveWorkspaceIdentityPreference(opts: {
  /** 线程绑定值（快照 threads[].workspaceRoot；身份键或存量裸路径） */
  bound?: string | null;
  /** 调用窗口身份键（readIdeIdentityForWindow 产物） */
  windowIdentity?: string | null;
  /** 全局快照身份键（readIdeWorkspaceIdentity 产物） */
  globalIdentity?: string | null;
}): string | null {
  return (
    normalizeIdentityKey(opts.bound) ??
    normalizeIdentityKey(opts.windowIdentity) ??
    normalizeIdentityKey(opts.globalIdentity)
  );
}

/**
 * 物化当前快照的 folder 列表：主项目在前（rootKey='main'），其后为当前主项目记忆中的参考项目。
 * 纯数据组装，不做磁盘存在性校验（校验由 RPC 动作层负责）。
 */
export function buildCurrentFolders(snapshot: IdeWorkspaceSnapshotV2): YunaFolder[] {
  if (!snapshot.root) {
    return [];
  }
  const main = buildFolder('main', snapshot.root);
  // info 参考记忆按当前身份键取（untitled/file 态与 folder 态天然隔离）；folder 态清单文件优先，存量裸键兼容回退
  const identity = readIdeWorkspaceIdentityOf(snapshot);
  const refPaths = readRefsForIdentityWithFile(snapshot, identity);
  const refs = refPaths.map((p) => buildFolder('reference', p));
  return [main, ...refs];
}

/** 由给定快照取身份键（显式 identity 优先；root 为空返回空串，调用方需自行兜底） */
function readIdeWorkspaceIdentityOf(snapshot: IdeWorkspaceSnapshotV2): string {
  if (snapshot.identity) {
    return snapshot.identity;
  }
  if (snapshot.untitledConfigPath) {
    return workspaceFileIdentityOf(snapshot.untitledConfigPath);
  }
  return folderIdentityOf(snapshot.root ?? '');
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
