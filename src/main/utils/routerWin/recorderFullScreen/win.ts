import {
  app,
  shell,
  BrowserWindow,
  dialog,
  SaveDialogReturnValue,
} from 'electron';
import path from 'node:path';
import { writeFile, existsSync, mkdirSync, unlink } from 'node:fs';
import ffmpeg from 'fluent-ffmpeg';
import { isDevelopment } from '../../../config/config';
import { getDisplayBoundsUnderCursor } from '../../windowUnderCursor';
import { PreloadPath, RecorderFullPath } from '../../../main';
import { IpcMainKey } from '../../../consts';
import { ipcMainOn } from '../../../ipcRenderer/ipcMain';
import { sendNotification } from '../../ElectronNotification';

let recorderFullScreenWin: BrowserWindow | null = null;
let recorderFullIpcRegistered = false;

function registerRecorderFullScreenIPC() {
  if (recorderFullIpcRegistered) return;

  ipcMainOn(
    IpcMainKey.RecorderFullScreenDownloadVideo,
    async (
      _event,
      file: { fileName: string; fileData: string; isShow?: boolean },
    ) => {
      await downloadRecorderVideo(file);
    },
  );

  recorderFullIpcRegistered = true;
}

function createRecorderFullScreenWin(): BrowserWindow {
  // 初始尺寸，后续由渲染层 ResizeObserver 动态调整
  const initialWidth = 450;
  const initialHeight = 120;

  recorderFullScreenWin = new BrowserWindow({
    title: 'Yuna 录制控制栏',
    show: false,
    useContentSize: false,
    thickFrame: false,
    opacity: 0,
    movable: true,
    frame: false,
    resizable: false,
    hasShadow: false,
    transparent: true,
    fullscreenable: false,
    fullscreen: false,
    simpleFullscreen: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    backgroundColor: 'rgba(0, 0, 0, 0)',
    width: initialWidth,
    height: initialHeight,
    webPreferences: {
      webSecurity: false,
      devTools: true,
      // info 录屏页仅通过 preload 桥接与 nodeServer 通信，关闭渲染层 Node 集成以降低每窗口内存
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      contextIsolation: true,
      // info preload 依赖 node 内置模块（electron-store/fs 等），沙箱会禁用其 require 能力，
      // info 故须显式关闭沙箱，否则 window.electron 桥接缺失、录屏 IPC 全链路失效
      sandbox: false,
      webviewTag: false,
      preload: PreloadPath,
    },
  });

  recorderFullScreenWin.loadURL(RecorderFullPath);

  recorderFullScreenWin.once('ready-to-show', async () => {
    if (
      isDevelopment &&
      (process as unknown as NodeJS.Process).env.NODE_ENV === 'development'
    ) {
      recorderFullScreenWin?.webContents.openDevTools();
    }

    // 将窗口定位到鼠标所在屏幕的左上角附近（非全屏）
    const displayBounds = getDisplayBoundsUnderCursor();
    const x = Math.max(displayBounds.x + 40, displayBounds.x);
    const y = Math.max(displayBounds.y + 40, displayBounds.y);
    recorderFullScreenWin?.setPosition(x, y);

    // 确保窗口在ready-to-show时展示
    recorderFullScreenWin?.setOpacity(1);
    recorderFullScreenWin?.show();
    // 确保窗口始终保持置顶状态
    recorderFullScreenWin?.setAlwaysOnTop(true, 'screen-saver');

    // 注册一次 IPC 处理（若尚未注册）
    registerRecorderFullScreenIPC();
  });

  // 添加窗口焦点事件处理，确保始终保持置顶
  recorderFullScreenWin.on('blur', () => {
    if (recorderFullScreenWin && !recorderFullScreenWin.isDestroyed()) {
      recorderFullScreenWin.setAlwaysOnTop(true, 'screen-saver');
    }
  });

  recorderFullScreenWin.on('focus', () => {
    if (recorderFullScreenWin && !recorderFullScreenWin.isDestroyed()) {
      recorderFullScreenWin.setAlwaysOnTop(true, 'screen-saver');
    }
  });

  return recorderFullScreenWin;
}

// 关闭全屏录制窗口
function closeRecorderFullScreenWin() {
  if (recorderFullScreenWin && !recorderFullScreenWin.isDestroyed()) {
    recorderFullScreenWin.close();
  }
  recorderFullScreenWin = null;
}

// 打开全屏录制窗口
function openRecorderFullScreenWin() {
  if (!recorderFullScreenWin || recorderFullScreenWin?.isDestroyed()) {
    recorderFullScreenWin = createRecorderFullScreenWin();
    return;
  }

  closeRecorderFullScreenWin();
  recorderFullScreenWin = createRecorderFullScreenWin();
}

// 显示全屏录制窗口
function showRecorderFullScreenWin() {
  if (!recorderFullScreenWin || recorderFullScreenWin?.isDestroyed()) {
    recorderFullScreenWin = createRecorderFullScreenWin();
  }

  recorderFullScreenWin?.show();
}

// 隐藏全屏录制窗口
function hideRecorderFullScreenWin() {
  recorderFullScreenWin?.hide();
}

// 最小化全屏录制窗口
function minimizeRecorderFullScreenWin() {
  recorderFullScreenWin?.minimize();
}

// 最大化全屏录制窗口
function maximizeRecorderFullScreenWin() {
  recorderFullScreenWin?.maximize();
}

// 取消最大化全屏录制窗口
function unmaximizeRecorderFullScreenWin() {
  recorderFullScreenWin?.unmaximize();
}

// 设置窗口是否可移动
function setMovableRecorderFullScreenWin(movable: boolean) {
  recorderFullScreenWin?.setMovable(movable);
}

// 设置窗口是否始终置顶
function setAlwaysOnTopRecorderFullScreenWin(isAlwaysOnTop: boolean) {
  recorderFullScreenWin?.setAlwaysOnTop(isAlwaysOnTop, 'screen-saver');
}

// 设置窗口边界
function setRecorderFullScreenBounds(bounds: Electron.Rectangle) {
  if (!recorderFullScreenWin || recorderFullScreenWin.isDestroyed()) return;
  recorderFullScreenWin.setBounds(bounds);
}

// 下载录制的视频文件：先暂存 webm，再转码为 mp4，成功后删除 webm
async function downloadRecorderVideo(file: {
  fileName: string;
  fileData: string;
  isShow?: boolean;
}) {
  // 确保输出文件名以 .mp4 结尾
  const ensureMp4Extension = (fileName: string): string => {
    const ext = path.extname(fileName).toLowerCase();
    if (ext !== '.mp4') {
      const nameWithoutExt = path.basename(fileName, ext);
      return `${nameWithoutExt}.mp4`;
    }
    return fileName;
  };

  // 确保临时文件名以 .webm 结尾
  const ensureWebmExtension = (fileName: string): string => {
    const ext = path.extname(fileName).toLowerCase();
    if (ext !== '.webm') {
      const nameWithoutExt = path.basename(fileName, ext);
      return `${nameWithoutExt}.webm`;
    }
    return fileName;
  };

  const defaultPath = ensureMp4Extension(file.fileName);
  const isShow = file.isShow;
  const defaultFullPath = path.join(app.getPath('downloads'), defaultPath);

  const res = (isShow &&
    (await dialog.showSaveDialog({
      defaultPath: defaultFullPath,
      filters: [{ name: 'MP4 Videos', extensions: ['mp4'] }],
    }))) as SaveDialogReturnValue;

  if (!res?.canceled || !isShow) {
    let mp4OutputPath = isShow
      ? (res?.filePath ?? defaultFullPath)
      : defaultFullPath;

    // 确保最终保存的文件也是 .mp4 格式
    mp4OutputPath = ensureMp4Extension(mp4OutputPath);

    const outputDir = path.dirname(mp4OutputPath);
    if (!existsSync(outputDir)) {
      mkdirSync(outputDir, { recursive: true });
    }

    // 确保临时下载目录存在（系统默认下载文件夹）
    const downloadsDir = app.getPath('downloads');
    if (!existsSync(downloadsDir)) {
      mkdirSync(downloadsDir, { recursive: true });
    }

    // 计算临时 webm 路径（保留传入的文件名，仅确保扩展名为 .webm）
    const tempWebmName = ensureWebmExtension(file.fileName);
    const tempWebmPath = path.join(downloadsDir, tempWebmName);

    // 如果是 base64 数据，需要转换
    let webmData: Buffer;
    if (file.fileData.startsWith('data:')) {
      const base64Data = file.fileData.split(',')[1];
      webmData = Buffer.from(base64Data, 'base64');
    } else {
      webmData = Buffer.from(file.fileData);
    }
    sendNotification({
      title: '开始进行视频导出!',
      body: '请耐心等待视频转码完成,完成后会自动打开对应保存目录',
    });
    // 先写入临时 webm 文件
    writeFile(tempWebmPath, webmData as unknown as string, async (writeErr) => {
      if (writeErr) {
        // 写入失败直接返回（保留失败时的 webm 数据在内存，不落盘）
        return;
      }
      try {
        // 使用 ffmpeg 将 webm 转码为 mp4，开启 faststart 便于拖动进度条
        ffmpeg(tempWebmPath)
          .withVideoCodec('libx264')
          .withAudioCodec('aac')
          .size('1920x1080') // 设置视频分辨率
          .save(mp4OutputPath)
          .on('start', () => {
            console.log('!!!!!!!!');
          })
          .on('end', () => {
            sendNotification({
              title: '转码完成!',
              body: '视频已在对应目录保存',
            });
            // 转码成功，删除临时 webm
            unlink(tempWebmPath, () => {
              // 删除失败也不阻断后续操作
              shell.openPath(outputDir);
            });
          })
          .on('error', (_e) => {
            // 转码失败：不删除临时 webm，便于后续排查或重试
            shell.openPath(outputDir);
          });
      } catch {
        // 转码流程异常：不删除临时 webm
        shell.openPath(outputDir);
      }
    });
  }
}

export {
  closeRecorderFullScreenWin,
  createRecorderFullScreenWin,
  openRecorderFullScreenWin,
  showRecorderFullScreenWin,
  hideRecorderFullScreenWin,
  minimizeRecorderFullScreenWin,
  maximizeRecorderFullScreenWin,
  unmaximizeRecorderFullScreenWin,
  setMovableRecorderFullScreenWin,
  setAlwaysOnTopRecorderFullScreenWin,
  setRecorderFullScreenBounds,
  downloadRecorderVideo,
};
