/**
 * workspaceWindowRoots — 窗口工作区根注册表（窗口级工作区隔离语义）。
 *
 * VS Code 式窗口单工作区模型：每个窗口（host/agent/editor）创建时即挂载自身项目根，
 * 工作区 RPC 一律按调用窗口解析；有窗口身份但未登记按显式空工作区处理，不回落全局快照。
 * 全局快照仅作「无窗口身份」的 legacy 兜底（非窗口调用与迁移期）。
 *
 * 注册语义：
 * - registerWindowRoot(winId, null) —— 窗口已登记但无项目（blank 窗口/关闭工作区）
 * - registerWindowRoot(winId, root, configPath?) —— 挂载目录或 .yuna-workspace 文件
 * - 无窗口身份（winId 缺省）—— 回落全局快照（legacy 路径）
 */

import path from 'node:path';
import { buildFolder, normRootKey, type YunaFolder } from '../../types/ide/workspaceFolders';
import {
  folderIdentityOf,
  workspaceFileIdentityOf,
  readRefsForIdentityWithFile,
  readWorkspaceSnapshotV2,
  writeWorkspaceSnapshotV2,
  type IdeWorkspaceSnapshotV2,
} from './workspaceSnapshot';

/** 窗口根注册表条目：root=null 表示已注册但无项目；configPath 为 .yuna-workspace 文件挂载来源 */
export type WindowRootEntry = {
  /** 工作区根绝对路径（resolve 规范化）；null = 无项目 */
  root: string | null;
  /** 挂载来源的 .yuna-workspace 文件绝对路径；目录挂载为 null */
  configPath: string | null;
};

/** 窗口根注册表（yunaWinId → 条目；进程内存态，随窗口生命周期注册/注销） */
const windowRootsByYunaWinId = new Map<string, WindowRootEntry>();

/** 平台窗口 id 集合（主窗口/终端集成窗口只借用身份解析，不参与业主查询） */
const platformWinIds = new Set<string>();

/** 标记平台窗口（登记 yuna 身份时调用） */
export function markPlatformWindow(yunaWinId: string): void {
  platformWinIds.add(yunaWinId);
}

/** 取消平台窗口标记（窗口关闭时调用） */
export function unmarkPlatformWindow(yunaWinId: string): void {
  platformWinIds.delete(yunaWinId);
}

/** 是否为平台窗口（不参与业主查询） */
export function isPlatformWindow(yunaWinId: string): boolean {
  return platformWinIds.has(yunaWinId);
}

/** 注册窗口工作区根（窗口创建/挂载/关闭工作区时调用；仅内存态，不触碰全局快照） */
export function registerWindowRoot(
  yunaWinId: string,
  root: string | null,
  configPath?: string | null,
): void {
  windowRootsByYunaWinId.set(yunaWinId, {
    root: root ? path.resolve(root) : null,
    configPath: configPath ?? null,
  });
}

/** 建会根登记判定结果：registered=已登记生效；idempotent=同根幂等跳过；rejected=异根拒绝 */
export type RegisterWindowRootIfVacantResult = 'registered' | 'idempotent' | 'rejected';

/**
 * 建会根登记护栏（终端 cwd 建会通道专用）：
 * 仅窗口条目为空根（root 与 configPath 均空，含未登记）时登记；
 * 已挂目录且同根幂等跳过（保留 configPath 注册形态）；异根一律拒绝。
 * 防终端 cwd 覆盖窗口已注册的载体身份——否则会话绑错身份键，重启后该载体下历史不可见。
 */
export function registerWindowRootIfVacant(
  yunaWinId: string,
  root: string,
): RegisterWindowRootIfVacantResult {
  const entry = windowRootsByYunaWinId.get(yunaWinId);
  const targetNorm = normRootKey(path.resolve(root));
  if (!entry || (!entry.root && !entry.configPath)) {
    registerWindowRoot(yunaWinId, root);
    return 'registered';
  }
  // info 同根幂等：不重写条目（防 configPath 被目录形态覆盖），身份键维持载体文件语义
  if (entry.root && normRootKey(entry.root) === targetNorm) {
    return 'idempotent';
  }
  return 'rejected';
}

/** 注销窗口工作区根（窗口销毁时调用；注销后该窗口按无根窗口处理） */
export function unregisterWindowRoot(yunaWinId: string): void {
  windowRootsByYunaWinId.delete(yunaWinId);
}

/** 读取窗口已注册条目；未注册返回 undefined（与显式 null 区分） */
export function readWindowRootEntry(yunaWinId: string): WindowRootEntry | undefined {
  return windowRootsByYunaWinId.get(yunaWinId);
}

/** 列出所有已登记窗口根（仅含非空 root；用于已登记工作区枚举） */
export function listRegisteredWindowRoots(): Array<{ yunaWinId: string; root: string }> {
  const result: Array<{ yunaWinId: string; root: string }> = [];
  for (const [yunaWinId, entry] of windowRootsByYunaWinId) {
    if (entry.root) {
      result.push({ yunaWinId, root: entry.root });
    }
  }
  return result;
}

/**
 * 读取调用方窗口条目：
 * 有窗口身份但未登记按显式空条目返回（空工作区，不回落全局快照）；
 * 仅无窗口身份（winId 缺省）返回 undefined，由调用方走全局快照 legacy 路径。
 */
export function readWindowRootEntryForCaller(yunaWinId?: string): WindowRootEntry | undefined {
  if (!yunaWinId) {
    return undefined;
  }
  return windowRootsByYunaWinId.get(yunaWinId) ?? { root: null, configPath: null };
}

/** 读取窗口已注册根；未注册返回 undefined */
export function readWindowRoot(yunaWinId: string): string | null | undefined {
  return windowRootsByYunaWinId.get(yunaWinId)?.root;
}

/**
 * 读取窗口工作区种子（供新窗口继承调用方当前工作区）：
 * 组合工作区文件（configPath）优先——继承后能同时恢复主项目与参考项目；其次目录根；
 * 无工作区（未登记 / 空根）返回 null，由调用方按空态处理。
 */
export function readInheritedWorkspaceSeed(
  yunaWinId?: string,
): { projectPath: string } | null {
  if (!yunaWinId) {
    return null;
  }
  const entry = windowRootsByYunaWinId.get(yunaWinId);
  const projectPath = entry?.configPath ?? entry?.root ?? null;
  return projectPath ? { projectPath } : null;
}

/**
 * 读取给定窗口生效的工作区根：
 * 已登记窗口用自身根（含显式空）；有窗口身份但未登记按空工作区处理；
 * 仅无窗口身份（winId 缺省）回落全局快照（legacy 兜底）。
 */
export function readIdeRootForWindow(yunaWinId?: string): string | null {
  if (!yunaWinId) {
    return readWorkspaceSnapshotV2().root;
  }
  return windowRootsByYunaWinId.get(yunaWinId)?.root ?? null;
}

/**
 * 读取给定窗口生效的身份键：
 * 已登记窗口按自身根/configPath 派生；有窗口身份但未登记返回空；
 * 仅无窗口身份（winId 缺省）回落全局快照身份（legacy 兜底）。
 */
export function readIdeIdentityForWindow(yunaWinId?: string): string | null {
  if (!yunaWinId) {
    const snapshot = readWorkspaceSnapshotV2();
    if (!snapshot.root) {
      return null;
    }
    return snapshot.identity ?? folderIdentityOf(snapshot.root);
  }
  const entry = windowRootsByYunaWinId.get(yunaWinId);
  return entry ? windowIdentityOf(entry) : null;
}

/**
 * 由窗口条目推导生效身份键：
 * configPath 挂载 → file/untitled 文件身份；目录挂载 → 恒为自身目录 folder 身份。
 * info 目录挂载不再借用全局快照身份：同根双开时若跟随 agent 侧的 folder→untitled/file
 * info 升级，窗口的会话列表会漂移到别的身份键，表现为「窗口项目与对话列表对不上」。
 */
export function windowIdentityOf(entry: WindowRootEntry): string | null {
  if (!entry.root) {
    return null;
  }
  if (entry.configPath) {
    return workspaceFileIdentityOf(entry.configPath);
  }
  return folderIdentityOf(entry.root);
}

/**
 * 判定某身份键是否被「其他窗口」持有（除 exceptWinId 外）。
 * 多窗口共享同一工作区载体（同一 .yuna-workspace 文件）时共享同一身份键，
 * 另存为等身份迁移不得清空该共享槽，否则其他窗口的参考记忆与会话会静默失联。
 */
export function hasOtherWindowHoldingIdentity(
  identity: string,
  exceptWinId: string,
): boolean {
  for (const [winId, entry] of windowRootsByYunaWinId) {
    // info 平台窗口仅借用身份解析，不作为其他业主参与判定
    if (isPlatformWindow(winId)) {
      continue;
    }
    if (winId !== exceptWinId && windowIdentityOf(entry) === identity) {
      return true;
    }
  }
  return false;
}

/** 按根路径查找持有该工作区的窗口 id（归一比较；未命中返回 null） */
export function findWindowRootByPath(absRoot: string): string | null {
  const target = normRootKey(path.resolve(absRoot));
  for (const [winId, entry] of windowRootsByYunaWinId) {
    // info 平台窗口不作为打开/聚焦目标
    if (isPlatformWindow(winId)) {
      continue;
    }
    if (entry.root && normRootKey(entry.root) === target) {
      return winId;
    }
  }
  return null;
}

/** 按文件绝对路径查找包含它的窗口根（路径包含；未命中返回 null） */
export function findWindowRootContainingFile(absFile: string): string | null {
  const fileNorm = normRootKey(path.resolve(absFile));
  for (const [winId, entry] of windowRootsByYunaWinId) {
    // info 平台窗口不作为打开/聚焦目标
    if (isPlatformWindow(winId)) {
      continue;
    }
    if (!entry.root) {
      continue;
    }
    const rootNorm = normRootKey(entry.root);
    if (fileNorm === rootNorm || fileNorm.startsWith(`${rootNorm}/`)) {
      return winId;
    }
  }
  return null;
}

/** 计算文件相对某根的 POSIX 相对路径（越界或跨盘返回 null） */
function relPathInside(rootAbs: string, fileAbs: string): string | null {
  const rel = path.relative(path.resolve(rootAbs), path.resolve(fileAbs)).replace(/\\/g, '/');
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return null;
  }
  return rel;
}

/** 读取调用方窗口生效根：已注册窗口以注册表为准，未注册窗口按渲染层传入根判定 */
function callerRootAbsOf(yunaWinId: string, callerRoot: string | null): string | null {
  const entry = windowRootsByYunaWinId.get(yunaWinId);
  return entry ? entry.root : callerRoot;
}

/** 打开工作区目标决策结果：current=即当前窗口根；focus=已在其他窗口打开；open=调用方自行挂载 */
export type WorkspaceOpenTargetDecision =
  | { action: 'current' }
  | { action: 'focus'; winId: string }
  | { action: 'open' };

/**
 * 打开工作区目标决策（editor surface 独立语义的纯函数核心）：
 * 同根去重跳过 → 已被其他 editor 窗口持有则聚焦 → 否则由调用方窗口打开。
 * info agent/host 窗口持有的项目允许 editor 窗口共存打开（同项目 agent+editor 双开是主场景：
 * 会话/git/watcher 按项目身份共享，UI 态按窗口隔离），不得聚焦 agent 窗口打断双开。
 */
export function resolveWorkspaceOpenTarget(opts: {
  targetAbs: string;
  callerWinId: string;
  callerRoot: string | null;
  /** 持有窗口 surface 查询：仅 editor 持有触发聚焦；缺省不提供时保守回落 open（不聚焦） */
  holderSurfaceOf?: (winId: string) => string | null;
}): WorkspaceOpenTargetDecision {
  const callerRootAbs = callerRootAbsOf(opts.callerWinId, opts.callerRoot);
  const targetNorm = normRootKey(path.resolve(opts.targetAbs));
  if (callerRootAbs && normRootKey(callerRootAbs) === targetNorm) {
    return { action: 'current' };
  }
  const holder = findWindowRootByPath(opts.targetAbs);
  if (holder) {
    // info 持有者即调用方（注册表与渲染层根短暂不一致）视为 current，防自我聚焦
    if (holder === opts.callerWinId) {
      return { action: 'current' };
    }
    // info 仅 editor 持有窗口触发聚焦；host/agent 持有（surface=null/'agent'）一律共存打开
    // info（双开主场景：同项目 agent+editor 并存，会话/git/watcher 按项目身份共享）
    const holderSurface = opts.holderSurfaceOf?.(holder);
    return holderSurface === 'editor'
      ? { action: 'focus', winId: holder }
      : { action: 'open' };
  }
  return { action: 'open' };
}

/** 打开文件目标决策结果：current=调用方窗口项目内；focus=归属其他窗口；new=以父目录新开项目窗口 */
export type FileOpenTargetDecision =
  | { action: 'current'; relPath: string }
  | { action: 'focus'; winId: string; relPath: string }
  | { action: 'new'; projectRoot: string; relPath: string };

/**
 * 打开文件目标决策（editor surface 跨项目文件语义的纯函数核心）：
 * 调用方项目内 → 当前窗口；归属其他窗口项目 → 聚焦并推送；否则以父目录为根新开
 */
export function resolveFileOpenTarget(opts: {
  fileAbs: string;
  callerWinId: string;
  callerRoot: string | null;
}): FileOpenTargetDecision {
  const callerRootAbs = callerRootAbsOf(opts.callerWinId, opts.callerRoot);
  if (callerRootAbs) {
    const rel = relPathInside(callerRootAbs, opts.fileAbs);
    if (rel !== null) {
      return { action: 'current', relPath: rel };
    }
  }
  const holder = findWindowRootContainingFile(opts.fileAbs);
  if (holder) {
    // info 文件归属窗口语义（VS Code 同款）：agent/editor 持有窗口均聚焦并推送打开
    // info（agent 持有时聚焦 agent 窗口开文件，agent 窗口打开文件本会切到编辑区，存量语义一致）
    const holderEntry = windowRootsByYunaWinId.get(holder);
    const rel = holderEntry?.root ? relPathInside(holderEntry.root, opts.fileAbs) : null;
    return { action: 'focus', winId: holder, relPath: rel ?? '' };
  }
  const projectRoot = path.dirname(path.resolve(opts.fileAbs));
  return {
    action: 'new',
    projectRoot,
    relPath: path.basename(path.resolve(opts.fileAbs)),
  };
}

/** 最近列表去重置顶（按归一键去重；仅动 recents，不影响 root/identity 等其他字段） */
export function recordRecentPath(absPath: string): void {
  const resolved = path.resolve(absPath);
  const key = normRootKey(resolved);
  const snapshot = readWorkspaceSnapshotV2();
  snapshot.recents = [resolved, ...snapshot.recents.filter((p) => normRootKey(p) !== key)];
  writeWorkspaceSnapshotV2(snapshot);
}

/**
 * 按窗口根组装 folder 列表：主项目=窗口根，参考记忆按身份键读取。
 * configPath 存在时身份按 .yuna-workspace 文件派生（与全局快照同构语义）；
 * identityOverride 显式传入时优先。
 */
export function buildFoldersForWindowRoot(
  snapshot: IdeWorkspaceSnapshotV2,
  winRoot: string,
  configPath?: string | null,
  identityOverride?: string,
): YunaFolder[] {
  const root = path.resolve(winRoot);
  const identity =
    identityOverride ??
    (configPath ? workspaceFileIdentityOf(configPath) : folderIdentityOf(root));
  const refPaths = readRefsForIdentityWithFile(snapshot, identity);
  const refs = refPaths.map((p) => buildFolder('reference', p));
  return [buildFolder('main', root), ...refs];
}

/** 按窗口条目组装 folder 列表（身份经 windowIdentityOf 推导：目录挂载恒为自身 folder 身份） */
export function buildFoldersForWindowEntry(
  snapshot: IdeWorkspaceSnapshotV2,
  entry: WindowRootEntry,
): YunaFolder[] {
  if (!entry.root) {
    return [];
  }
  return buildFoldersForWindowRoot(
    snapshot,
    entry.root,
    entry.configPath,
    windowIdentityOf(entry) ?? undefined,
  );
}

/**
 * 按窗口根解析终端 cwd（resolveTerminalCwd 的窗口版）：
 * 绝对路径直通；相对路径拼接窗口生效根；空值缺省窗口生效根；未挂载返回 null
 */
export function resolveTerminalCwdForWindow(rawCwd: string, yunaWinId?: string): string | null {
  const wsRoot = readIdeRootForWindow(yunaWinId);
  const trimmed = rawCwd.trim();
  if (trimmed) {
    if (path.isAbsolute(trimmed)) {
      return trimmed;
    }
    return wsRoot ? path.join(wsRoot, trimmed) : trimmed;
  }
  return wsRoot ?? null;
}

/** 清空注册表（仅测试使用；生产窗口生命周期由窗口工厂维护） */
export function clearWindowRootsForTest(): void {
  windowRootsByYunaWinId.clear();
  platformWinIds.clear();
}
