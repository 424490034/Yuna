import path from 'node:path';
import fs from 'node:fs/promises';
import { app } from 'electron';
import { getYunaWindowById } from '../../../routerWin/ide/yunaAppWindow';
import {
  pickDirectory,
  argAt,
  type WorkspaceHandlerMap,
} from './workspaceRpcShared';
import {
  buildMemoryEntrypoint,
  MEMORY_DIR,
  MEMORY_ENTRYPOINT_NAME,
  scanMemoryTopicFiles,
} from '../../../aiRuntime/ide/memory/memdir';
import {
  readIdePrefixDumpSettingForRpc,
  collectPrefixDumpStats,
  clearPrefixDumpDir,
} from './workspacePrefixDumpCore';

/** 会话记忆、应用信息、标题栏与诊断目录动作 */
export const miscHandlers: WorkspaceHandlerMap = {
  // info 会话记忆统计（memdir：主题文件数 + 入口索引行数）
  'workspace:memory:stats': async ({ root }) => {
    if (!root) {
      return { ok: false, error: 'no-workspace' };
    }
    const memoryDir = path.join(root, MEMORY_DIR);
    const entrypointPath = path.join(memoryDir, MEMORY_ENTRYPOINT_NAME);
    let entrypointExists = false;
    let entryCount = 0;
    try {
      const stat = await fs.stat(entrypointPath);
      if (stat.isFile()) {
        entrypointExists = true;
        const raw = await fs.readFile(entrypointPath, 'utf-8');
        entryCount = raw
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean).length;
      }
    } catch {
      entrypointExists = false;
    }
    const topicFiles = (await scanMemoryTopicFiles(memoryDir)).length;
    return {
      ok: true,
      workspaceRoot: root,
      memoryDir,
      entrypointPath,
      entrypointExists,
      topicFiles,
      entryCount,
    };
  },

  // info 重建记忆入口索引（重扫主题文件并覆写 MEMORY.md）
  'workspace:memory:rebuild': async ({ root }) => {
    if (!root) {
      return { ok: false, error: 'no-workspace' };
    }
    const memoryDir = path.join(root, MEMORY_DIR);
    const entrypointPath = path.join(memoryDir, MEMORY_ENTRYPOINT_NAME);
    try {
      await fs.mkdir(memoryDir, { recursive: true });
      const headers = await scanMemoryTopicFiles(memoryDir);
      await fs.writeFile(entrypointPath, buildMemoryEntrypoint(headers), 'utf-8');
      return { ok: true, memoryDir, entrypointPath, topicFiles: headers.length };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  // info 应用路径（home/userData/temp，供渲染端初始化与默认目录）
  'app:getPaths': () => ({
    ok: true,
    home: app.getPath('home'),
    userData: app.getPath('userData'),
    temp: app.getPath('temp'),
  }),

  // info 应用版本（关于面板与自动更新面板）
  'app:getVersion': () => ({ ok: true, version: app.getVersion() }),

  // info 原生标题栏着色（Windows titleBarOverlay；其余平台诚实降级）
  'theme:applyChrome': ({ args, yunaWinId }) => {
    const payload = (argAt(args, 0) ?? {}) as {
      backgroundColor?: string;
      symbolColor?: string;
    };
    const win = getYunaWindowById(yunaWinId);
    if (!win) {
      return { ok: false, error: 'window-not-found' };
    }
    try {
      win.setTitleBarOverlay({
        color: payload.backgroundColor,
        symbolColor: payload.symbolColor,
      });
      return { ok: true, applied: true };
    } catch (err) {
      // info 非 Windows 或窗口未启用 overlay 时抛错：如实返回，不假成功
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  // info 用量统计数据目录选择（原生目录对话框；路径由渲染端经 settings:set 持久化）
  'usageStats:pickDirectory': async ({ yunaWinId }) => {
    const picked = await pickDirectory(yunaWinId);
    if (!picked.ok || !picked.path) {
      return { ok: false, canceled: picked.canceled === true };
    }
    return { ok: true, path: picked.path };
  },

  // info 诊断目录选择（前缀快照/wire 落盘；复用同一原生对话框，路径由渲染端持久化）
  'prefixDump:pickDirectory': async ({ yunaWinId }) => {
    const picked = await pickDirectory(yunaWinId);
    if (!picked.ok || !picked.path) {
      return { ok: false, canceled: picked.canceled === true };
    }
    return { ok: true, path: picked.path };
  },

  // info 诊断状态查询（开关/目录/快照份数/占用字节；面板展示与「打开文件夹」按钮数据源）
  'prefixDump:getStatus': () => {
    const setting = readIdePrefixDumpSettingForRpc();
    const dir = setting.dir.trim();
    const stats = dir ? collectPrefixDumpStats(dir) : { files: 0, bytes: 0, threads: 0 };
    return {
      ok: true,
      enabled: setting.enabled,
      dir,
      ...stats,
    };
  },

  // info 清空诊断记录（删除目录内容保留目录本身；返回释放的文件数）
  'prefixDump:clear': () => {
    const setting = readIdePrefixDumpSettingForRpc();
    const dir = setting.dir.trim();
    if (!dir) {
      return { ok: false, error: 'no-dir' };
    }
    const cleared = clearPrefixDumpDir(dir);
    return { ok: true, cleared };
  },
};
