import path from 'node:path';
import fs from 'node:fs/promises';
import {
  readSnapshot,
  writeSnapshot,
  recentsLimit,
  isEditorSurfaceWindow,
  type IdeWorkspaceRpcResp,
} from './workspaceRpcShared';
import {
  readIdeWorkspaceIdentity,
  workspaceFileIdentityOf,
} from './workspaceSnapshot';
import {
  readIdeIdentityForWindow,
  registerWindowRoot,
  recordRecentPath,
} from './workspaceWindowRoots';
import { notifyWorkspaceRootChanged } from './workspaceRootChangeNotifier';
import { prewarmWorkspaceMcpServers } from '../../../aiRuntime/mcp/workspaceMcpWarmup';
import { buildFolder } from '../../types/ide/workspaceFolders';
import { parseWorkspaceFileContent } from './workspaceFileCore';
import { applyWorkspaceFileFolders } from './workspaceReferenceCore';
import { guardWorkspaceRoot } from './workspaceRootGuard';

/**
 * 读取并挂载 .yuna-workspace 组合工作区文件（openWorkspaceFile 与 openPath 自动路由共用）：
 * 文件内容优先组装 folders，主项目目录校验通过后写快照并把文件路径置顶 recents。
 * 同身份工作区已在当前挂载态时幂等短路（不重写快照/recents，防止第二窗口重置全局快照）。
 * 窗口级隔离（windowScopedWinId 传入时）：仅注册窗口根 + 写身份键 refs 记忆，不切换全局快照。
 */
export async function openWorkspaceFileByPath(
  target: string,
  opts?: { windowScopedWinId?: string },
): Promise<IdeWorkspaceRpcResp> {
  const abs = path.resolve(target);
  let content: string;
  try {
    content = await fs.readFile(abs, 'utf-8');
  } catch {
    return { ok: false, error: 'path-not-found' };
  }
  const parsed = parseWorkspaceFileContent(content, abs);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error };
  }
  try {
    const stat = await fs.stat(parsed.mainRoot);
    if (!stat.isDirectory()) {
      return { ok: false, error: 'not-a-directory' };
    }
  } catch {
    return { ok: false, error: 'path-not-found' };
  }
  const guard = guardWorkspaceRoot(parsed.mainRoot);
  if (!guard.ok) {
    return { ok: false, error: guard.error };
  }
  // info 打开 .yuna-workspace 文件 → file 身份：refs 记忆直接挂 file 键（applyFolders 传身份键）
  const identity = workspaceFileIdentityOf(abs);
  const windowScopedWinId = opts?.windowScopedWinId;
  // info 幂等短路：窗口态按窗口身份比较，全局态按全局身份比较（防第二窗口重置挂载态）
  if (
    identity ===
    (windowScopedWinId
      ? readIdeIdentityForWindow(windowScopedWinId)
      : readIdeWorkspaceIdentity())
  ) {
    return {
      ok: true,
      root: path.resolve(parsed.mainRoot),
      // info path 与 root 同值：渲染层统一按 r.path 消费（目录/文件挂载响应形状一致）
      path: path.resolve(parsed.mainRoot),
      configPath: abs,
      alreadyOpen: true,
    };
  }
  // info editor 窗口独立语义：refs 记忆按身份键写入（跨窗口共享），注册窗口根，不切换全局 root/identity
  if (windowScopedWinId) {
    const winSnapshot = readSnapshot();
    winSnapshot.refsByProject = {
      ...winSnapshot.refsByProject,
      [identity]: parsed.refEntries.map((r) => path.resolve(r.absPath)),
    };
    writeSnapshot(winSnapshot);
    registerWindowRoot(windowScopedWinId, parsed.mainRoot, abs);
    // info 项目级插件贡献随窗口根变化：组合工作区打开也广播（槽位装配/运行态重拉）
    notifyWorkspaceRootChanged(parsed.mainRoot, windowScopedWinId);
    // info 组合工作区打开即扫描并预热工作区 MCP
    void prewarmWorkspaceMcpServers(parsed.mainRoot);
    recordRecentPath(abs);
    // info 非 editor 窗口沿用既有全局语义：全局根/身份跟随本窗口挂载（未迁移的全局读者与重启种子依赖）
    if (!isEditorSurfaceWindow(windowScopedWinId)) {
      applyWorkspaceFileFolders(parsed.mainRoot, parsed.mainName, parsed.refEntries, identity);
      const afterScoped = readSnapshot();
      // info 挂载工作区文件即弃 untitled 临时态（与全局分支同语义）
      afterScoped.untitledConfigPath = null;
      writeSnapshot(afterScoped);
    }
    const scopedFolders = [
      buildFolder('main', parsed.mainRoot, parsed.mainName),
      ...parsed.refEntries.map((r) => buildFolder('reference', r.absPath, r.name)),
    ];
    const scopedHasCustomName =
      Boolean(parsed.mainName) || parsed.refEntries.some((e) => e.name);
    return {
      ok: true,
      root: path.resolve(parsed.mainRoot),
      path: path.resolve(parsed.mainRoot),
      configPath: abs,
      ...(scopedHasCustomName ? { folders: scopedFolders } : {}),
    };
  }
  // info 文件夹自定义名响应层组装（name 不入库；parsed folders 带 name 时渲染层立即展示）
  const respFolders = applyWorkspaceFileFolders(
    parsed.mainRoot,
    parsed.mainName,
    parsed.refEntries,
    identity,
  );
  const after = readSnapshot();
  after.untitledConfigPath = null;
  after.recents = [abs, ...after.recents.filter((p) => p !== abs)].slice(0, recentsLimit());
  writeSnapshot(after);
  // info 组合工作区打开即扫描并预热工作区 MCP
  void prewarmWorkspaceMcpServers(parsed.mainRoot);
  // info folders 仅在文件携带自定义名时返回（纯路径文件的渲染层消费 workspace:get 即可）
  const hasCustomName = Boolean(parsed.mainName) || parsed.refEntries.some((e) => e.name);
  return {
    ok: true,
    root: path.resolve(parsed.mainRoot),
    // info path 与 root 同值：渲染层统一按 r.path 消费（目录/文件挂载响应形状一致）
    path: path.resolve(parsed.mainRoot),
    configPath: abs,
    ...(hasCustomName ? { folders: respFolders } : {}),
  };
}
