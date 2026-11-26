import { homedir } from 'node:os';
import path from 'path';
import { getElectronRuntime } from '../utils/electronRuntime';

// Headless 进程没有 Electron，按需获取桌面运行时
const electronApp = getElectronRuntime().app;

export const appPath =
  electronApp && typeof electronApp.getAppPath === 'function'
    ? electronApp.getAppPath()
    : (process as unknown as NodeJS.Process).cwd?.() || process.cwd();

// info 调试会话强制开发判定（YUNA_DEBUG_FORCE_DEV=1，由 start:debug* 脚本注入）：
// info Electron 42 在本机 pnpm 布局下 dev 运行时 app.isPackaged 误报 true
// info （纯净最小 app 可复现，defaultApp=true 与 isPackaged=true 并存的上游回归），
// info 致使调试会话走生产分支加载构建产物、源码改动不生效；显式环境变量优先矫正
const isDebugForceDev =
  (process as unknown as NodeJS.Process).env.YUNA_DEBUG_FORCE_DEV === '1';

export const isDevelopment = isDebugForceDev
  ? true
  : electronApp && typeof electronApp.isPackaged === 'boolean'
    ? !electronApp.isPackaged
    : (process as unknown as NodeJS.Process).env.NODE_ENV !== 'production';

// info assets地址
export const ASSETS_FOLDER_PATH = path.join(
  appPath,
  isDevelopment ? './assets' : '../assets',
);

// info 图标路径，Windows 使用 ico 格式，其他平台使用 png 格式
export const RESOURCES_PATH_ICON = path.join(
  ASSETS_FOLDER_PATH,
  process.platform === 'win32' ? 'icon.ico' : 'icon.png',
);

// info ffmpeg 文件地址
export const MERGE_CONFIG_TOOL_PATH = path.join(
  appPath,
  isDevelopment ? './assets/video.exe' : '../assets/video.exe',
);

// info skills 文件夹地址
export const SKILLS_FOLDER_PATH = path.join(
  appPath,
  isDevelopment ? './assets/skills' : '../assets/skills',
);

// info models.json文件地址
export const MODELS_JSON_PATH = path.join(
  appPath,
  isDevelopment ? './assets/models.json' : '../assets/models.json',
);

// info update-user-path.ps1 文件路径
export const UPDATE_USER_PATH_SCRIPT_PATH = path.join(
  appPath,
  isDevelopment
    ? './assets/update-user-path.ps1'
    : '../assets/update-user-path.ps1',
);

// info 字幕下载工具 文件地址
export const LTC_CONFIG_TOOL_PATH = path.join(
  appPath,
  isDevelopment ? './assets/ltc.exe' : '../assets/ltc.exe',
);

export const MERGE_CONFIG_TOOL_FFPROBE_PATH = path.join(
  appPath,
  isDevelopment ? './assets/ffprobe.exe' : '../assets/ffprobe.exe',
);

// info 子线程文件相关
export const NODE_WORKER_VIDEO_SCREENSHOT_WORKER = path.join(
  appPath,
  isDevelopment
    ? './assets/node_worker/video-worker.js'
    : '../assets/node_worker/video-worker.js',
);

export const NODE_WORKER_AI_AUDIO_ENHANCED_WORKER = path.join(
  appPath,
  isDevelopment
    ? './assets/node_worker/ai-audio-enhanced-worker.js'
    : '../assets/node_worker/ai-audio-enhanced-worker.js',
);

// info 字体文件存放路径
export const FONT_FOLDER_PATH = path.join(
  appPath,
  isDevelopment
    ? './assets/SourceHanSansCN-Regular.ttf'
    : '../assets/SourceHanSansCN-Regular.ttf',
);

// info 子进程文件相关
export const NODE_WORKER_VIDEO_SCREENSHOT_FORK = path.join(
  appPath,
  isDevelopment
    ? './assets/node_worker/video-fork.js'
    : '../assets/node_worker/video-fork.js',
);

// info ncm 解密文件
export const NCM_DECODE_TOOL_PATH = path.join(
  appPath,
  isDevelopment ? './assets/ncmdump-go.exe' : '../assets/ncmdump-go.exe',
);

// info thumbarIcons 文件夹路径
export const THUMBAR_FOLDER_PATH = path.join(
  appPath,
  isDevelopment ? './assets/thumbarIcons' : '../assets/thumbarIcons',
);

export const DOCS_PATH = path.join(homedir(), 'Documents');

// info 用户文件目录：按环境隔离，避免开发与生产数据混写（生产路径保持 Yuna Files 不变）
export const PEAR_FILES_PATH = path.join(
  DOCS_PATH,
  isDevelopment ? 'Yuna Files (Dev)' : 'Yuna Files',
);

export const LOG_PATH = path.join(PEAR_FILES_PATH, 'log');

// info 为隐藏窗口配置
export const dev_main = {
  width: 1400,
  height: 920,
  frame: (process as unknown as NodeJS.Process).env.NODE_ENV === 'development', // 模型自带顶部取消
  transparent: false,
  maximizable: true,
  // skipTaskbar: true,
  resizable: true, // 禁止改变主窗口尺寸
  webPreferences: {
    webSecurity: false,
    enableRemoteModule: true, // 打开remote模块
    devTools: true,
    nodeIntegration: false,
    nodeIntegrationInWorker: true,
    // nodeIntegrationInSubFrames: true,
    contextIsolation: true,
    webviewTag: true,
  },
};

export const prod_main = {
  width: 1400,
  height: 920,
  frame: false, // 自带窗口调整 true 带窗口顶部
  // frame: (process as unknown as NodeJS.Process).env.NODE_ENV === 'development', // 模型自带顶部取消
  transparent: false, // 窗口是否透明 false 不透明
  maximizable: true, // 窗口是否支持最大化 false 不支持
  // skipTaskbar: true,
  resizable: true, // 禁止改变主窗口尺寸 - false为不可调整
  webPreferences: {
    webSecurity: false,
    enableRemoteModule: true, // 打开remote模块
    devTools: true,
    nodeIntegration: true,
    nodeIntegrationInWorker: true,
    // nodeIntegrationInSubFrames: true,
    contextIsolation: true,
    webviewTag: true,
  },
};

export const main =
  (process as unknown as NodeJS.Process).env.NODE_ENV === 'development'
    ? dev_main
    : prod_main;

export const HDR_TONEMAP_EXPOSURE: number = (() => {
  const v = (process as unknown as NodeJS.Process).env.YUAN_HDR_EXPOSURE;
  const n = v ? Number(v) : 0.8;
  return Number.isFinite(n) && n > 0 ? n : 0.8;
})();

export const HDR_TONEMAP_ALGORITHM: 'reinhard' | 'aces' | 'hable' = (() => {
  const v = (
    (process as unknown as NodeJS.Process).env.YUAN_HDR_ALGORITHM || ''
  )
    .toString()
    .toLowerCase();
  if (v === 'aces' || v === 'hable') return v;
  return 'aces';
})();

export const HDR_WGC_BGRA_FALLBACK: boolean = (() => {
  const v = (
    (process as unknown as NodeJS.Process).env.YUAN_HDR_WGC_BGRA_FALLBACK || '1'
  ).toString();
  return v !== '0' && v.toLowerCase() !== 'false';
})();
