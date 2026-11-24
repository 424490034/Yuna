/**
 * workspaceWindowTargets — 打开目标决策（工作区/文件）与按窗口根组装 folder、解析终端 cwd。
 *
 * 决策核心为纯函数：同根去重 → 持有窗口按 surface 语义判断聚焦或共存 → 否则由调用方打开。
 * 目录挂载窗口身份恒为自身 folder 身份，configPath 挂载按文件身份派生。
 */

import path from 'node:path';
import { buildFolder, normRootKey, type YunaFolder } from '../../types/ide/workspaceFolders';
import {
  folderIdentityOf,
  readRefsForIdentityWithFile,
  workspaceFileIdentityOf,
  type IdeWorkspaceSnapshotV2,
} from './workspaceSnapshot';
import { dedupeWorkspacePaths } from './workspacePathCanonical';
import { readWindowRootEntry, type WindowRootEntry } from './workspaceWindowRootRegistry';
import {
  findWindowRootByPath,
  findWindowRootContainingFile,
  readIdeRootForWindow,
  windowIdentityOf,
} from './workspaceWindowRootResolve';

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
  const entry = readWindowRootEntry(yunaWinId);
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
  const targetNorm = normRootKey(opts.targetAbs);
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
    // info 文件归属窗口语义：agent/editor 持有窗口均聚焦并推送打开
    const holderEntry = readWindowRootEntry(holder);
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
  // info 多根去重：规范化 + realpath 合并同一根（含主根自身/符号链接别名），避免同一文件多份
  const uniqueRefs = dedupeWorkspacePaths([root, ...refPaths]).filter(
    (candidate) => normRootKey(candidate) !== normRootKey(root),
  );
  const refs = uniqueRefs.map((p) => buildFolder('reference', p));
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
