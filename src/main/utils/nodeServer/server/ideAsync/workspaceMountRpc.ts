import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import { existsSync as nodeFsExistsSync } from 'node:fs';
import {
  writeSnapshot,
  updateRoot,
  hasWindowScope,
  isEditorSurfaceWindow,
  sameAbsolutePath,
  pickDirectory,
  asString,
  argAt,
  type WorkspaceHandlerMap,
} from './workspaceRpcShared';
import {
  folderIdentityOf,
  isUntitledConfigPath,
} from './workspaceSnapshot';
import {
  registerWindowRoot,
  readWindowRootEntry,
  recordRecentPath,
} from './workspaceWindowRoots';
import {
  ensureYunaAiWorkspaces,
  resolveYunaAiFeatureRoot,
  yunaAiRootPath,
} from './yunaFeatureWorkspaces';
import { openWorkspaceFileByPath } from './workspaceOpenCore';
import { notifyWorkspaceRootChanged } from './workspaceRootChangeNotifier';
import { WORKSPACE_FILE_EXT } from './workspaceFileCore';
import { prewarmWorkspaceMcpServers } from '../../../aiRuntime/mcp/workspaceMcpWarmup';
import { guardWorkspaceRoot } from './workspaceRootGuard';

/** 工作区挂载与打开类动作 */
export const mountHandlers: WorkspaceHandlerMap = {
  // info 当前工作区根与 folder 列表（无挂载时 root 为 null，渲染层展示欢迎引导）
  'workspace:get': ({ folders, root, winRootEntry, snapshot }) => ({
    ok: true,
    root,
    // info 各 folder 同步存在性检查（失联检测：目录不可达时保留条目，由渲染层降级展示）
    folders: folders.map((f) => ({ ...f, exists: nodeFsExistsSync(f.absPath) })),
    // info 来源工作区文件绝对路径（扩展宿主多根投射用；无挂载来源为 null）
    configPath: winRootEntry?.configPath ?? null,
    // info 已注册窗口按自身挂载来源返回 untitled 标记（editor 窗口不读全局 untitled 态）
    untitledConfigPath: winRootEntry
      ? winRootEntry.configPath && isUntitledConfigPath(winRootEntry.configPath)
        ? winRootEntry.configPath
        : null
      : snapshot.untitledConfigPath,
  }),

  // info 全局默认工作区兜底：默认使用 <用户主目录>/yuna-ai（旧主目录根自动升级）
  // info 幂等：已登记窗口（含显式关闭的空根）保持自身语义；全局已有根直接复用，不覆盖用户选择
  'workspace:ensureGlobalRoot': ({ yunaWinId, snapshot }) => {
    /** 旧默认全局根（用户主目录，用于升级判定） */
    const homeRoot = path.resolve(os.homedir());
    /** 新的全局默认根（<home>/yuna-ai，四个抽屉工作区的父目录） */
    const yunaRoot = yunaAiRootPath();
    // info 确保 yuna-ai 与四个抽屉工作区目录存在
    ensureYunaAiWorkspaces();
    // info 已登记窗口按自身条目返回（显式空根窗口不回填，避免破坏关闭工作区语义）
    const registeredEntry = hasWindowScope(yunaWinId)
      ? readWindowRootEntry(yunaWinId)
      : undefined;
    // info 旧版默认根（主目录）视为需要升级，其余显式选择保持原样
    const registeredNeedsUpgrade =
      Boolean(registeredEntry?.root) && sameAbsolutePath(registeredEntry?.root ?? '', homeRoot);
    if (registeredEntry && !registeredNeedsUpgrade) {
      return { ok: true, root: registeredEntry.root, created: false };
    }
    const existingRoot = snapshot.root ? path.resolve(snapshot.root) : null;
    // info 旧版默认根（主目录）升级为 yuna-ai；其它用户选择直接复用
    const existingNeedsUpgrade = Boolean(existingRoot) && sameAbsolutePath(existingRoot ?? '', homeRoot);
    if (existingRoot && !existingNeedsUpgrade) {
      // info 未登记窗口接入现有全局根，保证各入口共享同一工作区
      if (hasWindowScope(yunaWinId)) {
        registerWindowRoot(yunaWinId, existingRoot);
      }
      return { ok: true, root: existingRoot, created: false };
    }
    snapshot.root = yunaRoot;
    snapshot.identity = folderIdentityOf(yunaRoot);
    writeSnapshot(snapshot);
    // info 最近列表置顶（归一键去重，重复调用不产生重复条目）
    recordRecentPath(yunaRoot);
    if (hasWindowScope(yunaWinId)) {
      registerWindowRoot(yunaWinId, yunaRoot);
    }
    return { ok: true, root: yunaRoot, created: true };
  },

  // info 解析抽屉固定工作区（<home>/yuna-ai/<入口名>）：目录不存在时自动创建
  'workspace:resolveFeatureRoot': ({ args }) => {
    /** 抽屉入口标识（edge / terminal / terminal-integration / wallpaper） */
    const feature = asString(argAt(args, 0)).trim();
    /** 固定工作区绝对路径 */
    const featureRoot = resolveYunaAiFeatureRoot(feature);
    if (!featureRoot) {
      return { ok: false, error: 'invalid-feature' };
    }
    return { ok: true, path: featureRoot };
  },

  // info 打开 .yuna-workspace 文件（相对路径基准=文件所在目录；文件内容优先组装 folders）
  'workspace:openWorkspaceFile': ({ args, yunaWinId }) => {
    const target = asString(argAt(args, 0)).trim();
    if (!target) {
      return { ok: false, error: 'invalid-open-path' };
    }
    return openWorkspaceFileByPath(target, {
      windowScopedWinId: hasWindowScope(yunaWinId) ? yunaWinId : undefined,
    });
  },

  // info 纯目录选择（无挂载副作用）：仅返回所选路径；需要「选择即挂载为主项目」语义时用 workspace:pickFolder
  'workspace:pickDirectory': async ({ yunaWinId }) => {
    const picked = await pickDirectory(yunaWinId);
    if (!picked.ok || !picked.path) {
      return { ok: false, canceled: picked.canceled === true };
    }
    return { ok: true, path: picked.path };
  },

  // info 原生目录选择并挂载为主项目
  'workspace:pickFolder': async ({ yunaWinId }) => {
    const picked = await pickDirectory(yunaWinId);
    if (!picked.ok || !picked.path) {
      return { ok: false, canceled: picked.canceled === true };
    }
    const guard = guardWorkspaceRoot(picked.path);
    if (!guard.ok) {
      return { ok: false, canceled: false, error: guard.error };
    }
    // info 窗口级工作区：登记本窗口根；读取侧一律按窗口条目解析，不回落全局
    if (hasWindowScope(yunaWinId)) {
      registerWindowRoot(yunaWinId, picked.path);
      // info 项目级插件贡献随窗口根变化：根变更广播插件刷新（槽位装配/运行态重拉）
      notifyWorkspaceRootChanged(picked.path, yunaWinId);
      // info 工作区 MCP 直连发现：切换即扫描并预热，不等待面板打开
      void prewarmWorkspaceMcpServers(picked.path);
      if (isEditorSurfaceWindow(yunaWinId)) {
        // info editor 窗口不写全局工作区，仅把该目录置顶全局最近列表（recents 跨窗口共享）
        recordRecentPath(picked.path);
      } else {
        // info 非 editor 窗口沿用既有全局语义：同步全局「上次工作区」
        // info（未迁移的全局读者如插件项目根/快照文件解析，以及重启恢复种子依赖该字段）
        updateRoot(picked.path);
      }
      return { ok: true, path: path.resolve(picked.path) };
    }
    // info 无窗口身份（legacy 调用）：挂载即切全局快照
    const mountedRoot = updateRoot(picked.path);
    return { ok: true, path: mountedRoot };
  },

  // info 打开指定目录为工作区（最近列表项复选）；.yuna-workspace 文件自动路由组合工作区语义
  'workspace:openPath': async ({ args, yunaWinId }) => {
    const target = asString(argAt(args, 0));
    if (!target) {
      return { ok: false, error: 'invalid-open-path' };
    }
    // info workspace 文件后缀 → 组合工作区打开（editor 窗口走窗口级隔离语义）
    if (target.toLowerCase().endsWith(WORKSPACE_FILE_EXT)) {
      return openWorkspaceFileByPath(target, {
        windowScopedWinId: hasWindowScope(yunaWinId) ? yunaWinId : undefined,
      });
    }
    try {
      const stat = await fs.stat(target);
      if (!stat.isDirectory()) {
        return { ok: false, error: 'not-a-directory' };
      }
    } catch {
      return { ok: false, error: 'path-not-found' };
    }
    const guard = guardWorkspaceRoot(target);
    if (!guard.ok) {
      return { ok: false, error: guard.error };
    }
    // info 窗口级工作区：登记本窗口根；读取侧一律按窗口条目解析，不回落全局
    if (hasWindowScope(yunaWinId)) {
      registerWindowRoot(yunaWinId, target);
      // info 项目级插件贡献随窗口根变化：根变更广播插件刷新（槽位装配/运行态重拉）
      notifyWorkspaceRootChanged(target, yunaWinId);
      // info 工作区 MCP 直连发现：切换即扫描并预热，不等待面板打开
      void prewarmWorkspaceMcpServers(target);
      if (isEditorSurfaceWindow(yunaWinId)) {
        // info editor 窗口（编辑器页面）不写全局工作区，仅把该目录置顶全局最近列表
        recordRecentPath(target);
      } else {
        // info 非 editor 窗口沿用既有全局语义：同步全局「上次工作区」
        updateRoot(target);
      }
      return { ok: true, path: path.resolve(target) };
    }
    // info 无窗口身份（legacy 调用）：挂载即切全局快照
    const mountedRoot = updateRoot(target);
    return { ok: true, path: mountedRoot };
  },
};
