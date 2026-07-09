import type { AIKKApiResponse } from './api';

export interface AIKKDesktopBounds {
  /** 窗口横坐标 */
  x: number;
  /** 窗口纵坐标 */
  y: number;
  /** 窗口宽度 */
  width: number;
  /** 窗口高度 */
  height: number;
}

export type AIKKDesktopLyricMode = 'inline' | 'window';

export interface AIKKDesktopWindowConfig {
  /** 是否启用桌面窗口 */
  isEnabled: boolean;
  /** 是否显示桌面窗口 */
  isVisible: boolean;
  /** 窗口边界 */
  bounds: AIKKDesktopBounds;
  /** 是否置顶 */
  alwaysOnTop: boolean;
  /** 字幕模式 */
  lyricMode: AIKKDesktopLyricMode;
  /** 更新时间 */
  updateTime?: number;
  /** 创建时间 */
  createTime?: number;
}

export interface AIKKDesktopStatus {
  /** 桌面窗口是否已创建 */
  isCreated: boolean;
  /** 桌面窗口是否可见 */
  isVisible: boolean;
  /** 桌面窗口是否已销毁 */
  isDestroyed: boolean;
  /** 桌面窗口是否聚焦 */
  isFocused: boolean;
  /** 桌面窗口边界 */
  bounds: AIKKDesktopBounds | null;
  /** 桌面窗口配置 */
  config: AIKKDesktopWindowConfig;
  /** 最近错误 */
  error: string | null;
}

export interface AIKKDesktopBoundsSetRequest {
  /** 窗口边界 */
  bounds: AIKKDesktopBounds;
}

export type AIKKDesktopStatusResponse = AIKKApiResponse<AIKKDesktopStatus>;
