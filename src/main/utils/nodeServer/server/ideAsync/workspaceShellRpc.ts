import path from 'node:path';
import fs from 'node:fs/promises';
import { existsSync as nodeFsExistsSync } from 'node:fs';
import { dialog, shell } from 'electron';
import { getYunaWindowById } from '../../../routerWin/ide/yunaAppWindow';
import {
  hasWindowScope,
  asRecord,
  asString,
  argAt,
  resolveWorkspaceOrAttachmentAbs,
  type WorkspaceHandlerMap,
} from './workspaceRpcShared';
import { resolveInRoot } from './workspacePath';
import { getSoftwareInfo } from '../../utils/getAppToolPath';
import {
  EDITOR_CLI_CANDIDATES,
  commandExists,
  launchExternalTerminal,
  spawnDetached,
} from './externalToolLaunchCore';

/** 外部工具打开、系统 shell 调用与原生文件选择动作 */
export const shellHandlers: WorkspaceHandlerMap = {
  // info 原生选文件（工作区内返回相对路径）
  'fs:pickOpenFile': async ({ root, yunaWinId }) => {
    if (!root) {
      return { ok: false, error: 'no-workspace' };
    }
    const parent = getYunaWindowById(yunaWinId) ?? undefined;
    const options = { properties: ['openFile'] as Array<'openFile'> };
    const result = parent
      ? await dialog.showOpenDialog(parent, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || result.filePaths.length === 0) {
      return { ok: false, canceled: true };
    }
    const picked = result.filePaths[0];
    const rel = path.relative(root, picked).replace(/\\/g, '/');
    // info 跨盘符时 path.relative 产生绝对路径，需一并拒绝
    const within = !(rel.startsWith('..') || path.isAbsolute(rel));
    // info editor surface 窗口跨项目语义：越界不拒绝，返回绝对路径由渲染层决策归属窗口
    if (hasWindowScope(yunaWinId)) {
      return {
        ok: true,
        within,
        ...(within ? { relPath: rel } : { absPath: path.resolve(picked) }),
      };
    }
    if (!within) {
      return { ok: false, error: 'path-outside-workspace' };
    }
    return { ok: true, relPath: rel };
  },

  // info 原生另存为（默认落工作区根，返回相对路径）
  'fs:pickSaveFile': async ({ root, yunaWinId, args }) => {
    const payload = asRecord(argAt(args, 0));
    if (!root) {
      return { ok: false, error: 'no-workspace' };
    }
    const defaultName = asString(payload.defaultName) || 'Untitled.txt';
    const parent = getYunaWindowById(yunaWinId) ?? undefined;
    const options = { defaultPath: path.join(root, defaultName) };
    const result = parent
      ? await dialog.showSaveDialog(parent, options)
      : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) {
      return { ok: false, canceled: true };
    }
    const rel = path.relative(root, result.filePath).replace(/\\/g, '/');
    // info 跨盘符时 path.relative 产生绝对路径，需一并拒绝
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      return { ok: false, error: 'path-outside-workspace' };
    }
    return { ok: true, relPath: rel };
  },

  // info 外部工具打开工作区（编辑器 CLI/资源管理器/外部终端）
  'workspace:openInExternalTool': async ({ root, args }) => {
    const payload = asRecord(argAt(args, 0));
    const tool = asString(payload.tool);
    if (!root) {
      return { ok: false, code: 'no-workspace' };
    }
    const relPath = asString(payload.relPath).trim();
    let targetPath: string | undefined;
    if (relPath) {
      // info 多根工作区参考项目场景：绝对路径直通使用（渲染层已解析为参考根下绝对路径；
      // info 终端通道 resolveTerminalCwd 同语义对绝对路径直通）。相对路径维持主根沙箱解析不变。
      if (path.isAbsolute(relPath)) {
        targetPath = path.resolve(relPath);
      } else {
        const abs = resolveInRoot(root, relPath.replace(/\\/g, '/'));
        if (!abs) {
          return { ok: false, code: 'outside-workspace', error: 'path is outside workspace' };
        }
        targetPath = abs;
      }
    }
    const revealLine =
      typeof payload.revealLine === 'number' ? payload.revealLine : undefined;
    try {
      if (tool === 'explorer') {
        const err = await shell.openPath(targetPath ?? root);
        return err
          ? { ok: false, code: 'launch-failed', error: err }
          : { ok: true };
      }
      if (tool === 'terminal') {
        return (await launchExternalTerminal(root))
          ? { ok: true }
          : { ok: false, code: 'tool-unavailable' };
      }
      // info Trae 打开工作区：优先已安装 exe，回退 PATH 内 trae CLI
      if (tool === 'trae') {
        const traeInfo = getSoftwareInfo('trae');
        if (traeInfo?.exePath && nodeFsExistsSync(traeInfo.exePath)) {
          // info 启动失败显式上报（含空格安装路径曾被 cmd 分词截断导致静默失效）
          if (!(await spawnDetached(traeInfo.exePath, [targetPath ?? root], root))) {
            return { ok: false, code: 'launch-failed', error: `failed to spawn: ${traeInfo.exePath}` };
          }
          return { ok: true };
        }
        if (await commandExists('trae')) {
          const traeTarget = targetPath ?? root;
          const traeArg =
            targetPath && typeof revealLine === 'number' && revealLine > 0
              ? `${traeTarget}:${Math.floor(revealLine)}`
              : traeTarget;
          if (!(await spawnDetached('trae', ['-n', traeArg], root))) {
            return { ok: false, code: 'launch-failed', error: 'failed to spawn trae cli' };
          }
          return { ok: true };
        }
        return { ok: false, code: 'tool-unavailable' };
      }
      const candidates = EDITOR_CLI_CANDIDATES[tool];
      if (!candidates) {
        return { ok: false, code: 'unsupported-tool', error: 'unsupported tool' };
      }
      let command: string | null = null;
      for (const candidate of candidates) {
        if (await commandExists(candidate)) {
          command = candidate;
          break;
        }
      }
      if (!command) {
        return { ok: false, code: 'tool-unavailable' };
      }
      const target = targetPath ?? root;
      const targetArg =
        targetPath && typeof revealLine === 'number' && revealLine > 0
          ? `${target}:${Math.floor(revealLine)}`
          : target;
      if (!(await spawnDetached(command, ['-n', targetArg], root))) {
        return { ok: false, code: 'launch-failed', error: `failed to spawn: ${command}` };
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        code: 'launch-failed',
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  // info 系统调用：默认程序打开（相对路径 → 沙箱解析；绝对路径直接使用，
  // info 支持 transcript 等应用自身数据文件（位于 workspace 之外；shellHandlers 语义））
  'shell:openDefault': async ({ root, args }) => {
    const rel = asString(argAt(args, 0)).replace(/\\/g, '/');
    if (!rel) {
      return { ok: false, error: 'empty-path' };
    }
    let abs = rel;
    if (!path.isAbsolute(abs)) {
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      // info 虚拟附件路径（.yuna/ide-attachments/）实体在 userData 附件目录：与工作区路径同口径解析
      const resolved = resolveWorkspaceOrAttachmentAbs(root, rel);
      if (!resolved) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      abs = resolved;
    }
    const st = await fs.stat(abs).catch(() => null);
    if (!st || !st.isFile()) {
      return { ok: false, error: 'not-a-file' };
    }
    const err = await shell.openPath(abs);
    return err ? { ok: false, error: err } : { ok: true };
  },

  // info 系统调用：系统浏览器打开（shell.openExternal；仅 http/https 外链）
  'shell:openInBrowser': async ({ root, args }) => {
    if (!root) {
      return { ok: false, error: 'no-workspace' };
    }
    const rel = asString(argAt(args, 0)).replace(/\\/g, '/');
    const abs = resolveInRoot(root, rel);
    if (!abs) {
      return { ok: false, error: 'path-outside-workspace' };
    }
    // info 文件路径转 file:// URL 交给系统默认浏览器
    await shell.openExternal(`file:///${abs.replace(/\\/g, '/')}`);
    return { ok: true };
  },

  // info 系统调用：文件管理器中显示（shell.showItemInFolder）
  'shell:revealInFolder': ({ root, args }) => {
    if (!root) {
      return { ok: false, error: 'no-workspace' };
    }
    const rel = asString(argAt(args, 0)).replace(/\\/g, '/');
    // info 虚拟附件路径同样可定位（实体在 userData 附件目录）
    const abs = resolveWorkspaceOrAttachmentAbs(root, rel);
    if (!abs) {
      return { ok: false, error: 'path-outside-workspace' };
    }
    shell.showItemInFolder(abs);
    return { ok: true };
  },

  // info 系统调用：绝对路径在文件管理器中显示（调用方传绝对路径，校验存在性）
  // info 目录交给系统文件管理器打开（showItemInFolder 对目录只做定位项、Windows 上常无窗口反馈）；
  // info 文件保留 showItemInFolder 定位，不在此自动创建不存在的目录
  'shell:revealAbsolutePath': async ({ args }) => {
    const abs = asString(argAt(args, 0)).trim();
    if (!abs) {
      return { ok: false, error: 'invalid-path' };
    }
    try {
      const stat = await fs.stat(abs).catch(() => null);
      if (!stat) {
        return { ok: false, error: 'path-not-found' };
      }
      if (stat.isDirectory()) {
        // info openPath 返回非空错误字符串表示打开失败，必须显式回传避免假成功
        const openError = await shell.openPath(abs);
        return openError ? { ok: false, error: openError } : { ok: true };
      }
      shell.showItemInFolder(abs);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  },
};
