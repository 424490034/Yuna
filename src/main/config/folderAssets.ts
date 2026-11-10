import path from 'path';
import os from 'os';
import { isDevelopment } from './config';

// info 获取文档目录路径
const documentsDir =
  (os.platform() === 'win32'
    ? (process as unknown as NodeJS.Process).env.ProgramData ||
      (process as unknown as NodeJS.Process).env.SystemDrive
    : '/') || '/';

// info 调试实例可显式指定 ProgramData 目录后缀，避免与并行开发实例共用数据（仅开发态生效）
const debugProgramDataName = (process as unknown as NodeJS.Process).env.YUNA_DEBUG_PROGRAM_DATA_NAME;

// info 实时静态资源文件名称
export const PROGRAM_DATA_NAME = isDevelopment
  ? debugProgramDataName || 'YuanPlatform-Dev'
  : 'YuanPlatform';

// info 视频合并存放名称
export const MERGE_VIDEO = 'mergeVideo';

// info 视频和图片应用静态截图
export const IMAGE_AND_VIDEO_SCREENSHOT = 'imageAndVideoScreenshot';

// info 视频桌面静态截图
export const WALLPAPER_SCREENSHOT = 'wallpaperScreenshot';

// info EXE合并存放名称
export const EXE_FOLDER = 'exeFolder';

// info EXE缓存文件存放地址
export const EXE_CACHE_FOLDER = 'exeCacheFolder';

// info database存放地址
export const DATABASE_FOLDER = 'databaseFolder';

// info downloadFiles存放地址
export const DOWNLOAD_FOLDER = 'downloadFolder';

// info 日志存放地址
export const LOG_FOLDER = 'logFolder';

// info 缓存文件存放地址
export const CACHE_FOLDER = 'cacheFolder';

// info KK语音缓存存放地址
export const KK_VOICE_CACHE_FOLDER = 'kkVoiceCache';

// info 录音文件存放地址
export const RECORDING_FOLDER = 'recording';

// info 剪贴板历史存放地址
export const CLIPBOARD_FOLDER = 'clipboardHistory';

// info 剪贴板图片存放地址
export const CLIPBOARD_IMAGE_FOLDER = 'images';

// info aiRuntime 主文件夹名称（存放 AI 运行时相关数据）
export const AI_RUNTIME_FOLDER = 'aiRuntime';

// info 记忆文件夹名称（存放模型记忆文件：MEMORY.md + notes/*.md）
export const MEMORY_FOLDER = 'memory';

// info 性格文件夹名称（存放 agent 性格规则文件：SOUL.md / AGENTS.md / USER.md）
export const PERSONALITY_FOLDER = 'personality';

// info 多人设根文件夹名称（每套人设一个独立子目录）
export const PERSONAS_FOLDER = 'personas';

// info aiRuntime Skills 文件夹名称（存放 AI 运行时独立技能）
export const AI_RUNTIME_SKILLS_FOLDER = 'skills';

// info 静态资源文件路径
export const PROGRAM_PATH = path.join(documentsDir, PROGRAM_DATA_NAME);

// info 静态icon资源图标提取
export const EXE_ICON_PATH = path.join(PROGRAM_PATH, EXE_FOLDER);

// info 静态icon资源图标提取
export const EXE_ICON_CACHE_PATH = path.join(PROGRAM_PATH, EXE_CACHE_FOLDER);

// info 桌面合并视频资源文件路径
export const MERGE_VIDEO_PATH = path.join(PROGRAM_PATH, MERGE_VIDEO);

// info 桌面静态资源文件路径
export const WALLPAPER_SCREENSHOT_PATH = path.join(
  PROGRAM_PATH,
  WALLPAPER_SCREENSHOT,
);

// info 桌面静态资源文件路径
export const IMAGE_AND_VIDEO_SCREENSHOT_PATH = path.join(
  PROGRAM_PATH,
  IMAGE_AND_VIDEO_SCREENSHOT,
);

//info 下载器本地文件路径
export const DOWNLOAD_FILES_PATH = path.join(PROGRAM_PATH, DOWNLOAD_FOLDER);

// info 数据库文件路径
export const DATABASE_PATH = path.join(PROGRAM_PATH, DATABASE_FOLDER);

// info 日志存放路径
export const LOG_PATH = path.join(PROGRAM_PATH, LOG_FOLDER);

// info 缓存文件存放路径
export const CACHE_PATH = path.join(PROGRAM_PATH, CACHE_FOLDER);

// info KK语音缓存存放路径
export const KK_VOICE_CACHE_PATH = path.join(
  PROGRAM_PATH,
  KK_VOICE_CACHE_FOLDER,
);

// info 录音文件存放路径
export const RECORDING_PATH = path.join(PROGRAM_PATH, RECORDING_FOLDER);

// info 剪贴板历史存放路径
export const CLIPBOARD_PATH = path.join(PROGRAM_PATH, CLIPBOARD_FOLDER);

// info 剪贴板图片存放路径
export const CLIPBOARD_IMAGE_PATH = path.join(
  CLIPBOARD_PATH,
  CLIPBOARD_IMAGE_FOLDER,
);

// info aiRuntime 主文件夹路径（存放 AI 运行时相关数据）
export const AI_RUNTIME_FOLDER_PATH = path.join(
  PROGRAM_PATH,
  AI_RUNTIME_FOLDER,
);

// info 记忆文件夹路径（存放模型记忆文件：MEMORY.md + notes/*.md）
export const MEMORY_FOLDER_PATH = path.join(
  AI_RUNTIME_FOLDER_PATH,
  MEMORY_FOLDER,
);

// info 性格文件夹路径（存放 agent 性格规则文件：SOUL.md / AGENTS.md / USER.md）
export const PERSONALITY_FOLDER_PATH = path.join(
  AI_RUNTIME_FOLDER_PATH,
  PERSONALITY_FOLDER,
);

// info 多人设根路径（personas/registry.json + personas/<id>/）
export const PERSONAS_FOLDER_PATH = path.join(
  AI_RUNTIME_FOLDER_PATH,
  PERSONAS_FOLDER,
);

// info aiRuntime Skills 文件夹路径（存放 AI 运行时独立技能）
export const AI_RUNTIME_SKILLS_PATH = path.join(
  AI_RUNTIME_FOLDER_PATH,
  AI_RUNTIME_SKILLS_FOLDER,
);

// info 静态资源文件下子文件夹名称
export const PROGRAM_DATA_CHILD_FOLDER_LIST = [
  WALLPAPER_SCREENSHOT_PATH,
  IMAGE_AND_VIDEO_SCREENSHOT_PATH,
  MERGE_VIDEO_PATH,
  EXE_ICON_PATH,
  EXE_ICON_CACHE_PATH,
  DATABASE_PATH,
  DOWNLOAD_FILES_PATH,
  LOG_PATH,
  CACHE_PATH,
  KK_VOICE_CACHE_PATH,
  RECORDING_PATH,
  CLIPBOARD_PATH,
  CLIPBOARD_IMAGE_PATH,
  AI_RUNTIME_FOLDER_PATH,
  MEMORY_FOLDER_PATH,
  PERSONALITY_FOLDER_PATH,
  PERSONAS_FOLDER_PATH,
  AI_RUNTIME_SKILLS_PATH,
];
