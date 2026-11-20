/**
 * auxViewContainerRegistry — 辅助侧栏视图容器注册表。
 *
 * 官方语义（auxiliaryBarPart.ts / views.ts）：
 * - auxbar = 第二侧栏，可停靠多个视图容器（ViewContainer），顶部 tab 列表（图标+标题）；
 * - 容器 id：内置容器直接命名，扩展容器为 `extension.<extId>.<containerId>`；
 * - 活动容器 id 持久化（workbench.auxiliarybar.activepanelid）。
 */

import type { ComponentType, ReactNode } from 'react';

/** 辅助侧栏视图容器描述（官方 AuxViewContainerDescriptor 语义） */
export interface AuxViewContainerDescriptor {
  /** 容器 id（扩展容器为 extension.<extId>.<containerId>） */
  id: string;
  /** 标题 */
  title: string;
  /** 图标（主题化节点：内联 SVG 或图标组件；不使用 emoji 字符） */
  icon?: ReactNode;
  /** 渲染组件 */
  render: ComponentType<AuxViewProps>;
}

/** 视图容器渲染上下文 */
export interface AuxViewProps {
  /** 容器是否激活（visible 语义） */
  active: boolean;
}

/** 活动容器持久化键（官方 activepanelid 语义） */
export const AUX_BAR_ACTIVE_KEY = 'yuna:auxbar-active-v1';

/** auxbar 宽度持久化键 */
export const AUX_BAR_WIDTH_KEY = 'yuna:auxbar-width-v1';

/** auxbar 显隐持久化键（v3：清除历史自动弹出写入的 true；默认不展示） */
export const AUX_BAR_VISIBLE_KEY = 'yuna:auxbar-visible-v3';

/** auxbar 最小宽度（官方 auxiliaryBarPart minimumWidth = 170） */
export const AUX_BAR_MIN_WIDTH = 170;

/** auxbar 默认宽度（缺省持久化时的初始值） */
export const AUX_BAR_DEFAULT_WIDTH = 280;

/** 内置容器注册表 */
const containerRegistry = new Map<string, AuxViewContainerDescriptor>();

/** 注册视图容器（同 id 覆盖） */
export function registerAuxViewContainer(descriptor: AuxViewContainerDescriptor): void {
  containerRegistry.set(descriptor.id, descriptor);
}

/** 取全部容器（按注册序） */
export function getAuxViewContainers(): AuxViewContainerDescriptor[] {
  return [...containerRegistry.values()];
}

/** 按 id 取容器 */
export function getAuxViewContainer(id: string): AuxViewContainerDescriptor | undefined {
  return containerRegistry.get(id);
}

/** 移除容器（扩展卸载场景） */
export function removeAuxViewContainer(id: string): void {
  containerRegistry.delete(id);
}
