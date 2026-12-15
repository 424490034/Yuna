import { BrowserWindow } from 'electron';

// info 壁纸窗口数组(外部只读，内部通过 setWallpaperWindows 修改)
export let WallpaperWindows: BrowserWindow[] = [];

// info 设置壁纸窗口数组(用于内部模块重赋值)
export function setWallpaperWindows(windows: BrowserWindow[]): void {
  WallpaperWindows = windows;
}

// info 壁纸窗口开启防重入标记
let isOpening = false;

// info 获取防重入标记
export function getIsOpening(): boolean {
  return isOpening;
}

// info 设置防重入标记
export function setIsOpening(value: boolean): void {
  isOpening = value;
}

// info 取消令牌：closeWallpaper 时递增，使正在执行的 openDesktopWindow 失效
let openCancelToken = 0;

// info 获取取消令牌
export function getOpenCancelToken(): number {
  return openCancelToken;
}

// info 递增取消令牌
export function incrementOpenCancelToken(): void {
  openCancelToken += 1;
}

// info 音量延迟应用定时器引用(用于 closeWallpaper 时取消)
let volumeApplyTimer: NodeJS.Timeout | null = null;

// info 获取音量延迟应用定时器
export function getVolumeApplyTimer(): NodeJS.Timeout | null {
  return volumeApplyTimer;
}

// info 设置音量延迟应用定时器
export function setVolumeApplyTimer(timer: NodeJS.Timeout | null): void {
  volumeApplyTimer = timer;
}

// info 音量重试计数器
let volumeRetryCount = 0;

// info 获取音量重试计数器
export function getVolumeRetryCount(): number {
  return volumeRetryCount;
}

// info 设置音量重试计数器
export function setVolumeRetryCount(count: number): void {
  volumeRetryCount = count;
}

// info 音量最大重试次数
export const VOLUME_MAX_RETRY = 5;

// info 音量重试间隔(ms)
export const VOLUME_RETRY_INTERVAL = 2000;

// info 显示器变化重建防重入标记
let isAdjusting = false;

// info 获取显示器变化防重入标记
export function getIsAdjusting(): boolean {
  return isAdjusting;
}

// info 设置显示器变化防重入标记
export function setIsAdjusting(value: boolean): void {
  isAdjusting = value;
}

// info 游戏模式中的显示器集合
export const gamingDisplays = new Set<number>();

// info 上次游戏状态缓存
export const lastGamingState = new Map<number, boolean>();

// info 壁纸健康检查定时器引用
let healthCheckTimer: NodeJS.Timeout | null = null;

// info 获取健康检查定时器
export function getHealthCheckTimer(): NodeJS.Timeout | null {
  return healthCheckTimer;
}

// info 设置健康检查定时器
export function setHealthCheckTimer(timer: NodeJS.Timeout | null): void {
  healthCheckTimer = timer;
}
