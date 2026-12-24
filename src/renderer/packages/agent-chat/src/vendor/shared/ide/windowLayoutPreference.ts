/** 上次布局偏好模式（系统默认启动窗口读取） */
export type LastLayoutMode = 'agent' | 'editor';

/** 上次布局偏好键：主进程与渲染层共用，避免键名漂移 */
export const SHELL_LAYOUT_MODE_PREFERENCE_KEY = 'yuna:shell-layout-mode-v1';

/**
 * 判断值是否为可启动的布局模式
 * @param value 待判断值
 * @returns 是否为 agent/editor
 */
export function isLastLayoutMode(value: unknown): value is LastLayoutMode {
  return value === 'agent' || value === 'editor';
}
