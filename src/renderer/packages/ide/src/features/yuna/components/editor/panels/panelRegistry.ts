/**
 * panelRegistry — 底部面板注册表（id → {id, title, component}）与活动面板持久化键。
 *
 * 官方语义（panelPart.ts）：
 * - 面板 = 复合视图（PaneComposite），tab 化呈现，活动面板 id 持久化（workbench.panelpart.activepanelid）；
 * - 内置面板序：Problems / Output / 终端 / 调试控制台（本 IDE 为终端 + Debug 泊位）。
 */

import type { ComponentType } from 'react';

/** 面板 props（宿主注入的通用上下文） */
export interface PanelContextProps {
  /** 国际化文案 */
  t: (key: string, params?: Record<string, string | number>) => string;
}

/** 面板描述符 */
export interface PanelDescriptor {
  /** 面板 id（持久化键） */
  id: PanelId;
  /** 标题（官方 NLS 文案语义） */
  title: string;
  /** 面板内容组件 */
  component: ComponentType<PanelContextProps>;
}

/** 底部面板 id（内置序：问题/输出/终端/调试） */
export type PanelId = 'problems' | 'output' | 'terminal' | 'debug';

/** 活动面板持久化键 */
export const PANEL_ACTIVE_TAB_KEY = 'yuna:editor-panel-tab-v1';

/** 面板高度持久化键（沿用终端高度既有键） */
export const PANEL_HEIGHT_KEY = 'yuna:editor-terminal-height-v1';

/** 面板最大化持久化键 */
export const PANEL_MAXIMIZED_KEY = 'yuna:editor-panel-maximized-v1';

/** 内置面板注册表（注册序即 tab 序） */
const panelRegistry = new Map<PanelId, PanelDescriptor>();

/** 注册面板（同 id 覆盖注册，后注册者胜出——内置面板允许宿主侧覆盖标题等） */
export function registerPanel(descriptor: PanelDescriptor): void {
  panelRegistry.set(descriptor.id, descriptor);
}

/** 取全部面板描述（按注册序） */
export function getPanels(): PanelDescriptor[] {
  return [...panelRegistry.values()];
}

/** 按 id 取面板描述 */
export function getPanel(id: string): PanelDescriptor | undefined {
  return panelRegistry.get(id as PanelId);
}
