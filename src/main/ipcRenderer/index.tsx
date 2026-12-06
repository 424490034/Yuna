import * as pty from '@lydell/node-pty';
import fs from 'fs';
import * as http from 'node:http';
import * as https from 'node:https';
import * as os from 'node:os';
import { BrowserWindow, app, dialog, ipcMain, shell } from 'electron';
import path from 'node:path';
import kill from 'tree-kill';
import { ipcMainHandle, ipcMainOn } from './ipcMain';
import { IpcMainKey } from '../consts';
import { buildPowerShellInteractiveArgs } from '../utils/shell';
import { isExistFile } from '../utils/node/utils';
import { RECORDING_PATH } from '../config/folderAssets';
import { registerOrderListen } from './order';
import {
  runVideoGetInitCoverInWorker,
  VideoGetInitCoverInWorkerProps,
} from '../utils/node/workers/screenshot_worker';
import { runVideoGetInitCoverInFork } from '../utils/node/forks/screenshot_fork';
import { registerAIToolApprovalHandler } from './aiToolApproval';
import { registerOpenClawIpc } from './openclaw/index';
// info 拖出编辑器开新窗 IPC 装配（模块自注册 handler，通道名由 IpcMainKey 枚举收敛）
import { registerEditorWindowIpc } from '../utils/routerWin/ide/editorWindow';
import { debugLogger } from '../utils/logger';
import {
  closeCurrentEdgeBrowserWin,
  getCurrentEdgeBrowserWinBounds,
  isCurrentEdgeBrowserWinMaximized,
  minimizeCurrentEdgeBrowserWin,
  openEdgeBrowserWin,
  setCurrentEdgeBrowserWinBounds,
  toggleMaximizeCurrentEdgeBrowserWin,
  type EdgeWindowBounds,
} from '../utils/routerWin/edge/win';
import {
  getYunaHarnessWindowByWebContentsId,
  getYunaWindowIdByWebContentsId,
  openYunaHarnessWindow,
  openYunaOsaWindow,
} from '../utils/routerWin/ide/yunaAppWindow';
import {
  closeCurrentTerminalIntegrationWin,
  getCurrentTerminalIntegrationWinBounds,
  isCurrentTerminalIntegrationWinMaximized,
  minimizeCurrentTerminalIntegrationWin,
  openTerminalIntegrationWin,
  setCurrentTerminalIntegrationWinBounds,
  toggleMaximizeCurrentTerminalIntegrationWin,
  type TerminalIntegrationOpenWindowParams,
  type TerminalIntegrationWindowBounds,
} from '../utils/routerWin/terminalIntegration/win';
import {
  closeCurrentIdeWin,
  buildInitialWindowThemeParam,
  getCurrentIdeWinBounds,
  isCurrentIdeWinMaximized,
  minimizeCurrentIdeWin,
  openIdeWin,
  setCurrentIdeWinBounds,
  toggleMaximizeCurrentIdeWin,
  type IdeOpenWindowParams,
  type IdeWindowBounds,
} from '../utils/routerWin/ide/win';
import { terminalSessionManager } from '../utils/terminalSession/manager';
import type {
  TerminalSessionAttachParams,
  TerminalSessionCloseParams,
  TerminalSessionCreateParams,
  TerminalSessionDetachParams,
  TerminalSessionInputParams,
  TerminalSessionResizeParams,
} from '../utils/terminalSession/types';

let browserWindow: BrowserWindow | null = null;

/**
 * 打开文件夹选择框
 * @param oldPath - 上一次打开的路径
 */
const openFileDialog = async (oldPath: string = app.getPath('downloads')) => {
  if (!browserWindow) return oldPath;

  const { canceled, filePaths } = await dialog.showOpenDialog(browserWindow, {
    title: '选择保存位置',
    properties: ['openDirectory', 'createDirectory'],
    defaultPath: oldPath,
  });

  return !canceled ? filePaths[0] : oldPath;
};

export const openFile = (path: string): boolean => {
  if (!isExistFile(path)) return false;

  shell.openPath(path);
  return true;
};

/**
 * 打开文件选择框
 * @param oldPath  - 上一次打开的路径
 * @returns
 */
const openSeleteFile = async (
  oldPath: string = app.getPath('downloads'),
  options: Electron.OpenDialogOptions = {},
) => {
  if (!browserWindow) return oldPath;

  const { canceled, filePaths } = await dialog.showOpenDialog(browserWindow, {
    ...options,
    title: '选择保存位置',
    properties: ['openFile'],
    defaultPath: oldPath,
  });

  return !canceled ? filePaths[0] : oldPath;
};

/**
 * 打开文件所在位置
 * @param path - 文件路径
 */
export const openFileInFolder = (path: string, isSelect = false): boolean => {
  if (!isExistFile(path)) return false;

  if (isSelect) {
    shell.showItemInFolder(path);
  } else {
    shell.openPath(path);
  }
  // openExternal 桌面的默认方式打开给定的文件
  // trashItem 移动路径到操作系统特定的垃圾位置
  // writeShortcutLink 创建快捷文件
  // readShortcutLink 解析shortcutPath中的快捷链接。
  // beep 播放哔哔的声音.
  return true;
};

/**
 * 多终端用户通信
 * @param arg 传入参数根据不同参数不定
 */
export const userMessage = (event: Electron.IpcMainEvent, arg: unknown) => {
  return new Promise((resolve) => {
    // 临时代码
    const msgTemplate = (pingPong: string) => `IPC test: ${pingPong}`;

    event.reply(IpcMainKey.IpcExample, msgTemplate('pong'));

    const text = msgTemplate(arg as string);

    resolve(text);
  });
};

/**
 * cmd终端窗口
 * @param targetWebContents - 目标 webContents
 * @param path - 工作目录
 * @param extraEnv - 注入的进程环境变量（编码 CLI 启动时注入 MISE 隔离目录与凭据，避免长命令回显）
 * @param spawnOpts - 可选 spawn 覆盖（终端 profile 的 shell 与启动参数；未传时保持默认 shell 行为）
 */
export const terminalCreate = (
  targetWebContents: Electron.WebContents,
  path?: string,
  extraEnv?: Record<string, string>,
  spawnOpts?: { shell?: string; args?: string[] },
) => {
  const isWin = os.platform() === 'win32';
  const defaultShell = isWin ? 'powershell.exe' : 'bash';
  const shell = spawnOpts?.shell && spawnOpts.shell.trim() ? spawnOpts.shell.trim() : defaultShell;
  // info 未指定 args 时 PowerShell 强制 UTF-8 编码启动（与其他终端链路保持一致）：
  // info 中文 Windows 默认 GBK，agent TUI 的 UTF-8 输出会被 conpty 错误解码
  const spawnArgs = Array.isArray(spawnOpts?.args) && spawnOpts.args.length > 0
    ? spawnOpts.args
    : isWin && /powershell|pwsh/i.test(shell)
      ? buildPowerShellInteractiveArgs()
      : [];

  // info 合并注入 env 到终端进程（未传时仅继承主进程 env，兼容普通终端）
  const env = {
    ...(process as unknown as NodeJS.Process).env,
    ...(extraEnv ?? {}),
  };

  const term = pty.spawn(shell, spawnArgs, {
    name: 'xterm-color',
    cwd: path || (process as unknown as NodeJS.Process).env.PWD,
    env,
    cols: 200,
  });

  const pid = term.pid;

  const channels = [
    'terminal-accept-' + pid,
    'terminal-write-' + pid,
    'terminal-resize-' + pid,
    'terminal-close-' + pid,
    'terminal-exit' + pid,
    'terminal-error' + pid,
  ];

  term.onExit(({ exitCode, signal }) => {
    // info 正常退出 exitCode = 0
    if (exitCode === 0) {
      targetWebContents.send(channels[4], {
        exitCode,
      });
    } else {
      // info 非正常退出
      targetWebContents.send(channels[4], {
        exitCode,
        signal,
      });
    }
  });

  const termWithErrorEvent = term as typeof term & {
    on: (event: 'error', listener: (err: string) => void) => void;
  };

  termWithErrorEvent.on('error', (err: string) => {
    // info 非正常退出
    targetWebContents.send(channels[5], err);
  });

  // 命令反馈
  term.onData(function (data: string) {
    targetWebContents.send(channels[0], data);
  });
  // 命令输入
  ipcMain.on(channels[1], (_, key) => {
    term.write(key);
  });
  // 尺寸调整
  ipcMain.on(channels[2], (_, cols, rows) => {
    term.resize(cols, rows);
  });
  // 终端关闭
  ipcMain.on(channels[3], () => {
    if (os.platform() === 'win32') {
      kill(term.pid, 'SIGKILL');
    } else {
      term.kill();
    }

    ipcMain.removeAllListeners(channels[1]);
    ipcMain.removeAllListeners(channels[2]);
    ipcMain.removeAllListeners(channels[3]);
  });
  return pid;
};

export function registerIpcRendererEvent(mainWindow: BrowserWindow) {
  browserWindow = mainWindow;

  // 选择保存位置对话框
  ipcMainHandle(
    IpcMainKey.OpenFileDialog,
    async (_, oldPath?: string) => await openFileDialog(oldPath),
  );

  // 选择操作文件对话框
  ipcMainHandle(
    IpcMainKey.OpenSeleteFile,
    async (_, oldPath?: string, options?: Electron.OpenDialogOptions) =>
      await openSeleteFile(oldPath, options),
  );

  // 通用对话框打开处理器
  ipcMainHandle(IpcMainKey.DialogOpen, async (_, options?: Electron.OpenDialogOptions) => {
    if (!browserWindow) {
      return { canceled: true, filePaths: [] };
    }
    return await dialog.showOpenDialog(browserWindow, options ?? {});
  });

  // 打开路径（文件或目录）
  ipcMainHandle(IpcMainKey.ShellOpenPath, async (_, path: string) => {
    if (!path) return '';
    return await shell.openPath(path);
  });

  /** 打开外部 URL */
  ipcMainHandle(IpcMainKey.ShellOpenExternal, async (_, url: string) => {
    if (!url) return;
    await shell.openExternal(url);
  });

  /** 在文件资源管理器中显示文件 */
  ipcMainHandle(IpcMainKey.ShellShowItemInFolder, async (_, path: string) => {
    if (!path) return;
    shell.showItemInFolder(path);
  });

  // info 执行截图子任务
  ipcMainOn(
    IpcMainKey.ThumbnailChildWork,
    (_, data: VideoGetInitCoverInWorkerProps) => {
      if (data.type === 'fork') {
        runVideoGetInitCoverInFork({
          ...data,
        });
        return;
      }
      runVideoGetInitCoverInWorker({
        ...data,
      });
    },
  );

  // 打开文件
  ipcMainHandle(IpcMainKey.OpenFile, (_, path: string) => openFile(path));

  // 打开文件所在路径
  ipcMainHandle(IpcMainKey.OpenFileInFolder, (_, path: string) =>
    openFileInFolder(path),
  );

  // 多终端用户通信注册
  ipcMainOn(IpcMainKey.IpcExample, async (event, arg) => {
    await userMessage(event, arg);
  });

  // 注册窗口最小化
  ipcMainOn(IpcMainKey.MinMainWindow, async () => {
    mainWindow?.hide();
  });

  // 注册窗口最大化
  ipcMainOn(IpcMainKey.RestoreWindow, async () => {
    mainWindow.restore();
  });

  // 注册窗口最大化
  ipcMainOn(IpcMainKey.MaxMainWindow, async () => {
    const isFullScreen = mainWindow.isFullScreen();
    mainWindow.setFullScreen(!isFullScreen);
  });

  // 注册退出窗口
  ipcMainOn(IpcMainKey.ExitMainWindow, async () => {
    app.exit();
  });

  /** 打开新的 Edge 浏览器窗口（可携带初始 URL；调用方窗口作为宿主归属） */
  ipcMainHandle(
    IpcMainKey.EdgeWindowOpen,
    async (event, params?: { url?: string }) => {
      // info 调用方窗口身份：登记后 AI 侧栏可按宿主反查；未登记时不传（Edge 窗口自成一档）
      const hostYunaWinId = getYunaWindowIdByWebContentsId(event.sender.id);
      openEdgeBrowserWin({
        ...(params?.url ? { url: params.url } : {}),
        ...(hostYunaWinId ? { hostYunaWinId } : {}),
      });
    },
  );

  /** 最小化当前 Edge 浏览器窗口 */
  ipcMainHandle(IpcMainKey.EdgeWindowMinimize, async (event) => {
    minimizeCurrentEdgeBrowserWin(event.sender);
  });

  /** 切换当前 Edge 浏览器窗口最大化状态 */
  ipcMainHandle(IpcMainKey.EdgeWindowToggleMaximize, async (event) => {
    return toggleMaximizeCurrentEdgeBrowserWin(event.sender);
  });

  /** 关闭当前 Edge 浏览器窗口 */
  ipcMainHandle(IpcMainKey.EdgeWindowClose, async (event) => {
    closeCurrentEdgeBrowserWin(event.sender);
  });

  /** 获取当前 Edge 浏览器窗口最大化状态 */
  ipcMainHandle(IpcMainKey.EdgeWindowIsMaximized, async (event) => {
    return isCurrentEdgeBrowserWinMaximized(event.sender);
  });

  /** 获取当前 Edge 浏览器窗口边界 */
  ipcMainHandle(IpcMainKey.EdgeWindowGetBounds, async (event) => {
    return getCurrentEdgeBrowserWinBounds(event.sender);
  });

  /** 设置当前 Edge 浏览器窗口边界 */
  ipcMainHandle(
    IpcMainKey.EdgeWindowSetBounds,
    async (event, bounds: EdgeWindowBounds) => {
      setCurrentEdgeBrowserWinBounds(event.sender, bounds);
    },
  );

  /** 打开新的终端集成窗口 */
  ipcMainHandle(
    IpcMainKey.TerminalIntegrationWindowOpen,
    async (_, params?: TerminalIntegrationOpenWindowParams) => {
      openTerminalIntegrationWin(params);
    },
  );

  /** 最小化当前终端集成窗口 */
  ipcMainHandle(IpcMainKey.TerminalIntegrationWindowMinimize, async (event) => {
    minimizeCurrentTerminalIntegrationWin(event.sender);
  });

  /** 切换当前终端集成窗口最大化状态 */
  ipcMainHandle(IpcMainKey.TerminalIntegrationWindowToggleMaximize, async (event) => {
    return toggleMaximizeCurrentTerminalIntegrationWin(event.sender);
  });

  /** 关闭当前终端集成窗口 */
  ipcMainHandle(IpcMainKey.TerminalIntegrationWindowClose, async (event) => {
    closeCurrentTerminalIntegrationWin(event.sender);
  });

  /** 获取当前终端集成窗口最大化状态 */
  ipcMainHandle(IpcMainKey.TerminalIntegrationWindowIsMaximized, async (event) => {
    return isCurrentTerminalIntegrationWinMaximized(event.sender);
  });

  /** 获取当前终端集成窗口边界 */
  ipcMainHandle(IpcMainKey.TerminalIntegrationWindowGetBounds, async (event) => {
    return getCurrentTerminalIntegrationWinBounds(event.sender);
  });

  /** 设置当前终端集成窗口边界 */
  ipcMainHandle(
    IpcMainKey.TerminalIntegrationWindowSetBounds,
    async (event, bounds: TerminalIntegrationWindowBounds) => {
      setCurrentTerminalIntegrationWinBounds(event.sender, bounds);
    },
  );

  /** 打开新的 IDE 窗口 */
  ipcMainHandle(IpcMainKey.IdeWindowOpen, async (_, params?: IdeOpenWindowParams) => {
    openIdeWin(params);
  });

  /**
   * 打开 Harness 工作台窗口（与 IDE 平级）
   * 调用方窗口作为宿主归属，已开窗口时置前聚焦复用
   */
  ipcMainHandle(
    IpcMainKey.HarnessWindowOpen,
    async (event, params?: { jump?: { target: 'ide' | 'harness'; threadId?: string; taskId?: string } }) => {
      const hostYunaWinId = getYunaWindowIdByWebContentsId(event.sender.id);
      // info 注入首帧主题快照：Harness 与 IDE 共用户外观设置，避免冷启动先闪系统色
      const extraParams = { initialWindowTheme: buildInitialWindowThemeParam() };
      openYunaHarnessWindow({
        hostYunaWinId: hostYunaWinId ?? undefined,
        extraParams,
        jump: params?.jump,
      });
    },
  );

  /** 最小化当前 Harness 窗口 */
  ipcMainHandle(IpcMainKey.HarnessWindowMinimize, async (event) => {
    getYunaHarnessWindowByWebContentsId(event.sender.id)?.minimize();
  });

  /** 打开 Super-agent（OSA）窗口（与 IDE/Harness 平级，全局单例复用） */
  ipcMainHandle(IpcMainKey.OsaWindowOpen, async (event) => {
    const hostYunaWinId = getYunaWindowIdByWebContentsId(event.sender.id);
    // info 注入首帧主题快照：与 Harness 同源避免冷启动闪色
    const extraParams = { initialWindowTheme: buildInitialWindowThemeParam() };
    openYunaOsaWindow({
      hostYunaWinId: hostYunaWinId ?? undefined,
      extraParams,
    });
  });

  /** 最小化当前 Super-agent 窗口（与 Harness 同窗池，复用同一查找） */
  ipcMainHandle(IpcMainKey.OsaWindowMinimize, async (event) => {
    getYunaHarnessWindowByWebContentsId(event.sender.id)?.minimize();
  });

  /** 切换当前 Super-agent 窗口最大化状态 */
  ipcMainHandle(IpcMainKey.OsaWindowToggleMaximize, async (event) => {
    const win = getYunaHarnessWindowByWebContentsId(event.sender.id);
    if (!win) {
      return false;
    }
    if (win.isMaximized()) {
      win.unmaximize();
      return false;
    }
    win.maximize();
    return true;
  });

  /** 关闭当前 Super-agent 窗口 */
  ipcMainHandle(IpcMainKey.OsaWindowClose, async (event) => {
    getYunaHarnessWindowByWebContentsId(event.sender.id)?.close();
  });

  /** 切换当前 Harness 窗口最大化状态 */
  ipcMainHandle(IpcMainKey.HarnessWindowToggleMaximize, async (event) => {
    const win = getYunaHarnessWindowByWebContentsId(event.sender.id);
    if (!win) {
      return false;
    }
    if (win.isMaximized()) {
      win.unmaximize();
      return false;
    }
    win.maximize();
    return true;
  });

  /** 关闭当前 Harness 窗口 */
  ipcMainHandle(IpcMainKey.HarnessWindowClose, async (event) => {
    getYunaHarnessWindowByWebContentsId(event.sender.id)?.close();
  });

  /** 最小化当前 IDE 窗口 */
  ipcMainHandle(IpcMainKey.IdeWindowMinimize, async (event) => {
    minimizeCurrentIdeWin(event.sender);
  });

  /** 切换当前 IDE 窗口最大化状态 */
  ipcMainHandle(IpcMainKey.IdeWindowToggleMaximize, async (event) => {
    return toggleMaximizeCurrentIdeWin(event.sender);
  });

  /** 关闭当前 IDE 窗口 */
  ipcMainHandle(IpcMainKey.IdeWindowClose, async (event) => {
    closeCurrentIdeWin(event.sender);
  });

  /** 获取当前 IDE 窗口最大化状态 */
  ipcMainHandle(IpcMainKey.IdeWindowIsMaximized, async (event) => {
    return isCurrentIdeWinMaximized(event.sender);
  });

  /** 获取当前 IDE 窗口边界 */
  ipcMainHandle(IpcMainKey.IdeWindowGetBounds, async (event) => {
    return getCurrentIdeWinBounds(event.sender);
  });

  /** 设置当前 IDE 窗口边界 */
  ipcMainHandle(
    IpcMainKey.IdeWindowSetBounds,
    async (event, bounds: IdeWindowBounds) => {
      setCurrentIdeWinBounds(event.sender, bounds);
    },
  );

  // 注册终端命令创建管道
  ipcMainHandle(IpcMainKey.TerminalCreate, async (event, arg, extraEnv, spawnOpts) => {
    return terminalCreate(event.sender, arg, extraEnv, spawnOpts);
  });

  // 创建共享终端会话
  ipcMainHandle(
    IpcMainKey.TerminalSessionCreate,
    async (event, params?: TerminalSessionCreateParams) => {
      return terminalSessionManager.create(params, event.sender);
    },
  );

  // 挂载共享终端会话
  ipcMainHandle(
    IpcMainKey.TerminalSessionAttach,
    async (event, params: TerminalSessionAttachParams) => {
      return terminalSessionManager.attach(event.sender, params.sessionId);
    },
  );

  // 卸载共享终端会话
  ipcMainHandle(
    IpcMainKey.TerminalSessionDetach,
    async (event, params: TerminalSessionDetachParams) => {
      terminalSessionManager.detach(event.sender, params.sessionId);
    },
  );

  // 写入共享终端会话
  ipcMainHandle(
    IpcMainKey.TerminalSessionInput,
    async (_, params: TerminalSessionInputParams) => {
      return terminalSessionManager.input(params);
    },
  );

  // 调整共享终端会话尺寸
  ipcMainHandle(
    IpcMainKey.TerminalSessionResize,
    async (_, params: TerminalSessionResizeParams) => {
      return terminalSessionManager.resize(params);
    },
  );

  // 关闭共享终端会话
  ipcMainHandle(
    IpcMainKey.TerminalSessionClose,
    async (_, params: TerminalSessionCloseParams) => {
      return terminalSessionManager.close(params.sessionId);
    },
  );

  // 录音文件保存处理
  ipcMainHandle(
    IpcMainKey.RecordingFileSave,
    async (
      _,
      payload: {
        fileName: string;
        fileType: string;
        fileData: ArrayBuffer;
      },
    ) => {
      try {
        const defaultPath = path.join(RECORDING_PATH, payload.fileName);
        const result = await dialog.showSaveDialog(mainWindow, {
          title: '保存录音文件',
          defaultPath,
          filters: [{ name: '音频文件', extensions: ['webm', 'ogg'] }],
        });

        if (result.canceled || !result.filePath) {
          return { canceled: true };
        }

        const buffer = Buffer.from(payload.fileData);
        const recordingExt = payload.fileType.includes('ogg') ? '.ogg' : '.webm';
        const savePath = path.extname(result.filePath)
          ? result.filePath.replace(/\.[^.\\/]+$/, recordingExt)
          : `${result.filePath}${recordingExt}`;

        await fs.promises.mkdir(path.dirname(savePath), { recursive: true });
        await fs.promises.writeFile(savePath, buffer);
        return {
          canceled: false,
          filePath: savePath,
          fileName: path.basename(savePath),
          fileSize: buffer.byteLength,
        };
      } catch (error) {
        if (error instanceof Error) {
          return { canceled: true, message: error.message };
        }
        return { canceled: true, message: '保存录音文件失败' };
      }
    },
  );

  // 录音文件转码为MP3并保存
  ipcMainHandle(
    IpcMainKey.RecordingFileConvertToMp3,
    async (
      _,
      payload: {
        fileName: string;
        fileData: ArrayBuffer;
      },
    ) => {
      const { getFfmpegPath } = await import('../utils/node/ffmpeg');
      const { execFile } = await import('child_process');
      const os = await import('os');

      try {
        const tempDir = os.tmpdir();
        const webmPath = path.join(tempDir, `recording-temp-${Date.now()}.webm`);
        const mp3FileName = payload.fileName.replace(/\.[^.\\/]+$/, '.mp3');
        const mp3Path = path.join(tempDir, `recording-temp-${Date.now()}.mp3`);

        const buffer = Buffer.from(payload.fileData);
        await fs.promises.writeFile(webmPath, buffer);

        const { ffmpegPath } = getFfmpegPath();

        await new Promise<void>((resolve, reject) => {
          execFile(
            ffmpegPath,
            ['-i', webmPath, '-vn', '-ab', '192k', '-ar', '44100', '-y', mp3Path],
            { timeout: 60000 },
            (err) => {
              if (err) {
                reject(err);
              } else {
                resolve();
              }
            },
          );
        });

        await fs.promises.unlink(webmPath).catch(() => {});

        const defaultPath = path.join(RECORDING_PATH, mp3FileName);
        const result = await dialog.showSaveDialog(mainWindow, {
          title: '保存录音文件',
          defaultPath,
          filters: [{ name: 'MP3 音频文件', extensions: ['mp3'] }],
        });

        if (result.canceled || !result.filePath) {
          await fs.promises.unlink(mp3Path).catch(() => {});
          return { canceled: true };
        }

        const savePath = path.extname(result.filePath)
          ? result.filePath.replace(/\.[^.\\/]+$/, '.mp3')
          : `${result.filePath}.mp3`;

        await fs.promises.mkdir(path.dirname(savePath), { recursive: true });
        await fs.promises.rename(mp3Path, savePath);

        const stat = await fs.promises.stat(savePath);
        return {
          canceled: false,
          filePath: savePath,
          fileName: path.basename(savePath),
          fileSize: stat.size,
        };
      } catch (error) {
        if (error instanceof Error) {
          return { canceled: true, message: error.message };
        }
        return { canceled: true, message: '录音转码失败' };
      }
    },
  );

  // webview下载处理
  ipcMainHandle(
    IpcMainKey.HandleDownload,
    async (
      _,
      downloadInfo: {
        url: string;
        filename: string;
        mimeType: string;
      },
    ) => {
      try {
        // 显示保存对话框
        const result = await dialog.showSaveDialog(mainWindow, {
          title: '保存下载文件',
          defaultPath: downloadInfo.filename,
          filters: [{ name: '所有文件', extensions: ['*'] }],
        });

        if (result.canceled || !result.filePath) {
          return { success: false, message: '用户取消下载' };
        }

        const savePath = result.filePath;

        // 开始下载
        const protocol = downloadInfo.url.startsWith('https') ? https : http;

        return new Promise<{
          success: boolean;
          message?: string;
          savePath?: string;
        }>((resolve) => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const request = protocol.get(downloadInfo.url, (response: any) => {
            if (response.statusCode !== 200) {
              resolve({
                success: false,
                message: `下载失败: ${response.statusCode}`,
              });
              return;
            }

            const totalSize = parseInt(
              response.headers['content-length'] || '0',
              10,
            );
            let downloadedSize = 0;

            const fileStream = fs.createWriteStream(savePath);

            response.on('data', (chunk: Buffer) => {
              downloadedSize += chunk.length;
              fileStream.write(chunk);

              // 发送下载进度
              const progress =
                totalSize > 0 ? (downloadedSize / totalSize) * 100 : 0;
              mainWindow.webContents.send(IpcMainKey.DownloadProgress, {
                filename: downloadInfo.filename,
                progress,
                downloadedSize,
                totalSize,
              });
            });

            response.on('end', () => {
              fileStream.end();
              mainWindow.webContents.send(IpcMainKey.DownloadCompleted, {
                filename: downloadInfo.filename,
                savePath,
              });
              resolve({ success: true, savePath });
            });

            response.on('error', (error: Error) => {
              fileStream.destroy();
              fs.unlink(savePath, () => {}); // 删除不完整的文件
              mainWindow.webContents.send(IpcMainKey.DownloadFailed, {
                filename: downloadInfo.filename,
                error: error.message,
              });
              resolve({ success: false, message: error.message });
            });
          });

          request.on('error', (error: Error) => {
            mainWindow.webContents.send(IpcMainKey.DownloadFailed, {
              filename: downloadInfo.filename,
              error: error.message,
            });
            resolve({ success: false, message: error.message });
          });
        });
      } catch (error: unknown) {
        if (error instanceof Error) {
          return { success: false, message: error.message };
        }
        return { success: false, message: '未知错误' };
      }
    },
  );

  // 外部注册
  registerOrderListen(mainWindow);
  // info F36: 注册工具审批 IPC 处理器（统一通道 ai:tool-approval:respond）
  registerAIToolApprovalHandler();
  registerOpenClawIpc(mainWindow);
  // info 拖出编辑器开新窗：注册 ide-editor-window-create handler
  registerEditorWindowIpc();

  // info Notepad 编辑器 - 保存文件对话框
  ipcMainHandle(
    IpcMainKey.ShowSaveDialog,
    async (
      _,
      options?: Electron.SaveDialogOptions & { defaultPath?: string },
    ) => {
      try {
        const result = await dialog.showSaveDialog(mainWindow, {
          title: '保存文件',
          defaultPath: options?.defaultPath,
          filters: options?.filters ?? [
            { name: '文本文件', extensions: ['txt'] },
            { name: 'Markdown', extensions: ['md', 'markdown'] },
            { name: '所有文件', extensions: ['*'] },
          ],
        });
        if (result.canceled) {
          return { success: false, canceled: true };
        }
        return { success: true, filePath: result.filePath! };
      } catch (err) {
        return { success: false, error: (err as Error).message };
      }
    },
  );

  // info 日志相关 IPC 处理
  ipcMainOn(IpcMainKey.LoggerDebug, (_, ...args: unknown[]) => {
    debugLogger.debug(...args);
  });
  ipcMainOn(IpcMainKey.LoggerInfo, (_, ...args: unknown[]) => {
    debugLogger.info(...args);
  });
  ipcMainOn(IpcMainKey.LoggerWarn, (_, ...args: unknown[]) => {
    debugLogger.warn(...args);
  });
  ipcMainOn(IpcMainKey.LoggerError, (_, ...args: unknown[]) => {
    debugLogger.error(...args);
  });

  // registerChildWindowIpcRendererEvent(mainWindow);
}
