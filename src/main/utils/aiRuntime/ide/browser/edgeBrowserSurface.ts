// info Edge 独立浏览器表面解析
// info 职责：判定「发起请求的 yuna 窗口」是否就是 Edge 独立浏览器窗口，并解析其目标标签页
// info 与 yuna 内置浏览器（kind='browser' 子窗口）严格区分：两者视图内核不同，不能混用
// info 判定口径统一为窗口 kind（edgeBrowser）：不按「挂了 Edge 视图」兜底，
// info 避免主窗口等非 Edge 窗口反向劫持自己的 browser_control 目标

import type { BrowserWindow } from 'electron';
import {
  getYunaWindowById,
  getYunaWindowKindById,
} from '../../../routerWin/ide/yunaAppWindow';
import { resolveEdgeViewTabId } from '../../agents/edge/edgeIpc/edgeWebViewHost';

/** 表面解析结果 */
export interface EdgeBrowserSurface {
  /** Edge 浏览器窗口 */
  window: BrowserWindow;
  /** 目标标签页 id（无标签页时为空） */
  tabId?: string;
}

/**
 * 判定会话来源是否为 Edge 独立浏览器窗口
 * 构建期调用一次即可确定「本会话是否属于 Edge 宿主」，窗口事后关闭不影响该快照
 */
export function isEdgeBrowserSessionWindow(
  yunaWinId: string | undefined,
): boolean {
  if (!yunaWinId) {
    return false;
  }
  return getYunaWindowKindById(yunaWinId) === 'edgeBrowser';
}

/**
 * 解析请求方窗口对应的 Edge 浏览器表面
 * 命中条件：窗口登记种类为 edgeBrowser 且窗口存活；
 * 不命中返回 null（调用方继续走 yuna 内置浏览器链路）
 */
export function resolveEdgeBrowserSurface(
  yunaWinId: string | undefined,
): EdgeBrowserSurface | null {
  if (!yunaWinId || getYunaWindowKindById(yunaWinId) !== 'edgeBrowser') {
    return null;
  }
  const win = getYunaWindowById(yunaWinId);
  if (!win || win.isDestroyed()) {
    return null;
  }
  const tabId = resolveEdgeViewTabId(win);
  return tabId ? { window: win, tabId } : { window: win };
}
