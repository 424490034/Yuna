import path from 'node:path';
import fs from 'node:fs/promises';
import { app } from 'electron';
import {
  readSnapshot,
  writeSnapshot,
  recentsLimit,
} from './workspaceRpcShared';
import {
  folderIdentityOf,
  isUntitledConfigPath,
  mainRootOfIdentity,
} from './workspaceSnapshot';
import { readIdeIdentityForWindow } from './workspaceWindowRoots';
import { writeWorkspaceRefsFile } from './workspaceRefsFile';
import {
  parseWorkspaceFileContent,
  serializeUntitledFolders,
  serializeWorkspaceFoldersForSave,
  WORKSPACE_FILE_EXT,
  type ParsedWorkspaceFile,
} from './workspaceFileCore';
import { buildFolder, normRootKey, type YunaFolder } from '../../types/ide/workspaceFolders';

/**
 * 参考清单文件同步：folder 目录身份时把 refs 落盘到主项目内 .yuna/references.json（跨实例共享）；
 * untitled/file 身份另有载体文件回写机制，此处不接管。尽力而为：写失败静默（store 仍为回退权威）。
 */
export async function syncWorkspaceRefsFile(identity: string, refs: string[]): Promise<void> {
  const mainRoot = mainRootOfIdentity(identity);
  if (!mainRoot) {
    return;
  }
  await writeWorkspaceRefsFile(mainRoot, refs);
}

/** untitled 组合工作区临时目录（userData/workspaces） */
export const untitledWorkspacesDir = (): string => path.join(app.getPath('userData'), 'workspaces');

/** 身份迁移 sink 类型：fromIdentity 身份下的归属数据迁移到 toIdentity（threads 等按身份索引的数据） */
type IdentityMigrationSink = (fromIdentity: string, toIdentity: string) => void;
const identityMigrationSinks: IdentityMigrationSink[] = [];

/** 注册身份迁移 sink（chatRpc 等身份数据持有方在模块初始化时注册；避免反向依赖成环） */
export function registerIdentityMigrationSink(sink: IdentityMigrationSink): void {
  identityMigrationSinks.push(sink);
}

/** 触发全部已注册 sink（无注册时静默跳过——测试环境/未加载 chat 模块的场景） */
export function runIdentityMigrationSinks(fromIdentity: string, toIdentity: string): void {
  for (const sink of identityMigrationSinks) {
    sink(fromIdentity, toIdentity);
  }
}

/** 将 folder 列表登记为当前工作区（写 root + refs 记忆 + recents 去重置顶），folders[0]=主项目 */
export function applyFoldersToSnapshot(
  mainRoot: string,
  refPaths: string[],
  identity?: string,
): string {
  const root = path.resolve(mainRoot);
  const snapshot = readSnapshot();
  // info refs 记忆按身份键落位（folder/file/untitled 态天然隔离；显式 identity 缺省为 folder 键）
  const identityKey = identity ?? folderIdentityOf(root);
  snapshot.root = root;
  snapshot.identity = identityKey;
  snapshot.refsByProject = {
    ...snapshot.refsByProject,
    [identityKey]: refPaths.map((p) => path.resolve(p)),
  };
  snapshot.recents = [root, ...snapshot.recents.filter((p) => p !== root)].slice(
    0,
    recentsLimit(),
  );
  writeSnapshot(snapshot);
  return root;
}

/** .yuna-workspace 文件 folder 条目（解析产物：绝对路径 + 可选自定义名） */
export type WorkspaceFileFolderEntry = { absPath: string; name?: string };

/**
 * .yuna-workspace 文件 folder 组装通路（与 applyFoldersToSnapshot 落库等价）：
 * refs 按身份键存绝对路径（name 不入库，仅响应层展示），并返回带 name 的 folder 列表供渲染层立即展示。
 */
export function applyWorkspaceFileFolders(
  mainRoot: string,
  mainName: string | undefined,
  refs: WorkspaceFileFolderEntry[],
  identity: string,
): YunaFolder[] {
  const root = path.resolve(mainRoot);
  const snapshot = readSnapshot();
  snapshot.root = root;
  snapshot.identity = identity;
  snapshot.refsByProject = {
    ...snapshot.refsByProject,
    [identity]: refs.map((r) => path.resolve(r.absPath)),
  };
  snapshot.recents = [root, ...snapshot.recents.filter((p) => p !== root)].slice(
    0,
    recentsLimit(),
  );
  writeSnapshot(snapshot);
  // info 响应层组装：主项目在前，自定义 name 覆盖 basename 缺省（buildFolder 对空串自动回落 basename）
  return [
    buildFolder('main', root, mainName),
    ...refs.map((r) => buildFolder('reference', r.absPath, r.name)),
  ];
}

/** 由 file:/untitled: 身份键反推工作区文件路径（无前缀或非 .yuna-workspace 返回 null） */
export function workspaceFilePathOfIdentity(identity: string | null): string | null {
  if (!identity) {
    return null;
  }
  if (!identity.startsWith('file:') && !identity.startsWith('untitled:')) {
    return null;
  }
  const p = identity.slice(identity.indexOf(':') + 1);
  return p.toLowerCase().endsWith(WORKSPACE_FILE_EXT) ? p : null;
}

/**
 * info 载体回写前置校验：读取并解析载体文件；仅在「主项目与当前根一致」且「文件参考列表与操作前
 * info 快照记忆逐一相同（同集合同数量）」时返回解析产物，否则返回 null 放弃原地回写。
 * info 放弃场景：用户手工增删 folder（文件与记忆分叉）、读取或解析失败、主项目不符。
 */
export async function readRewritableCarrier(
  carrierPath: string,
  mainRoot: string,
  expectedRefs: string[],
): Promise<Extract<ParsedWorkspaceFile, { ok: true }> | null> {
  try {
    const raw = await fs.readFile(carrierPath, 'utf-8');
    const parsed = parseWorkspaceFileContent(raw, carrierPath);
    if (!parsed.ok || normRootKey(parsed.mainRoot) !== normRootKey(mainRoot)) {
      return null;
    }
    const fileKeys = parsed.refPaths.map((p) => normRootKey(p)).sort();
    const snapKeys = expectedRefs.map((p) => normRootKey(p)).sort();
    const same =
      fileKeys.length === snapKeys.length && fileKeys.every((k, i) => k === snapKeys[i]);
    return same ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * 定位当前挂载工作区的记忆载体文件：窗口以 .yuna-workspace 文件挂载时取窗口条目路径；
 * 未注册窗口按当前身份反推（untitled 临时文件优先，其次已保存的 file 身份工作区文件）。
 * 目录态（无文件载体）返回 null。
 */
export function resolveWorkspaceCarrierPath(params: {
  /** 窗口已注册时的挂载文件路径（目录态为 null） */
  windowConfigPath: string | null | undefined;
  /** 调用窗口是否已注册（注册即窗口级隔离语义） */
  windowRegistered: boolean;
  /** 全局 untitled 临时文件路径（未注册窗口使用） */
  globalUntitledPath: string | null;
  yunaWinId: string;
}): string | null {
  const { windowConfigPath, windowRegistered, globalUntitledPath, yunaWinId } = params;
  if (windowRegistered) {
    return windowConfigPath ?? null;
  }
  if (globalUntitledPath && isUntitledConfigPath(globalUntitledPath)) {
    return globalUntitledPath;
  }
  return workspaceFilePathOfIdentity(readIdeIdentityForWindow(yunaWinId));
}

/**
 * info 记忆载体回写：把操作后的参考项目列表写回载体文件，使文件内容与内存记忆保持一致；
 * info 不回写则重开/冷启动按旧文件内容恢复，被移除的参考项目会复活。保留文件中已有的条目自定义名。
 */
export async function rewriteWorkspaceCarrier(params: {
  carrierPath: string;
  parsed: Extract<ParsedWorkspaceFile, { ok: true }>;
  mainRoot: string;
  refPaths: string[];
}): Promise<void> {
  const { carrierPath, parsed, mainRoot, refPaths } = params;
  // info 保名映射：按绝对路径归一后取文件中已有的自定义名（缺省回落目录名）
  const nameByKey = new Map<string, string>();
  if (parsed.mainName) {
    nameByKey.set(normRootKey(parsed.mainRoot), parsed.mainName);
  }
  for (const entry of parsed.refEntries) {
    if (entry.name) {
      nameByKey.set(normRootKey(entry.absPath), entry.name);
    }
  }
  await fs
    .writeFile(
      carrierPath,
      // info untitled 临时文件保持绝对路径形态（与升级/创建链路一致）；已保存文件写相对路径形态
      isUntitledConfigPath(carrierPath)
        ? serializeUntitledFolders([mainRoot, ...refPaths])
        : serializeWorkspaceFoldersForSave({
            mainRoot,
            refPaths,
            targetDir: path.dirname(carrierPath),
            nameOf: (abs) => nameByKey.get(normRootKey(abs)),
          }),
      'utf-8',
    )
    // info 回写失败不回滚内存态（列表已即时收敛）；文件为准，下次打开可能复活该项
    .catch(() => undefined);
}
