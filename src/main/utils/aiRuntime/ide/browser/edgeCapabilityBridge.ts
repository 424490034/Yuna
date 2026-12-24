// info 统一浏览器能力动作在 Edge 浏览器窗口的直达执行（含 target 标签页匹配）
// info 路由到 Edge 自身的原生视图，避免统一能力链路误开另一个内置浏览器窗口

import { readEdgeBrowserState } from './edgeBrowserControl';
import type { EdgeBrowserSurface } from './edgeBrowserSurface';
import { runEdgeBrowserTool } from './edgeBrowserToolBridge';
import { mapCapabilityBrowserAction, readCapabilityTarget } from './edgeCapabilityActions';

/** Edge 标签页摘要（readEdgeBrowserState 返回结构中实际消费的字段） */
interface EdgeTabSummary {
  /** 标签页 id */
  tabId?: unknown;
  /** 标签页 URL */
  url?: unknown;
  /** 标签页标题 */
  title?: unknown;
}

/** 读取当前 Edge 窗口的标签页摘要列表 */
function listEdgeTabs(surface: EdgeBrowserSurface): EdgeTabSummary[] {
  const state = readEdgeBrowserState(surface.window) as { tabs?: unknown } | null;
  if (!Array.isArray(state?.tabs)) {
    return [];
  }
  return state.tabs.filter(
    (tab): tab is EdgeTabSummary => !!tab && typeof tab === 'object' && !Array.isArray(tab),
  );
}

/** 按标题或 URL 片段匹配目标标签页 id */
function findTabIdByTarget(surface: EdgeBrowserSurface, target: string): string | undefined {
  const needle = target.trim().toLowerCase();
  if (!needle) {
    return undefined;
  }
  const tabs = listEdgeTabs(surface);
  const hit =
    tabs.find(
      (tab) => typeof tab.title === 'string' && tab.title.toLowerCase().includes(needle),
    ) ??
    tabs.find(
      (tab) => typeof tab.url === 'string' && tab.url.toLowerCase().includes(needle),
    );
  return hit && typeof hit.tabId === 'string' ? hit.tabId : undefined;
}

/**
 * 在 Edge 浏览器窗口上执行统一浏览器能力动作
 * @param surface 已解析的 Edge 表面
 * @param rawInput 模型侧统一能力入参
 * @param workspaceRoot 当前工作区根（截图落盘用）
 */
export async function runEdgeCapabilityTool(
  surface: EdgeBrowserSurface,
  rawInput: unknown,
  workspaceRoot?: string,
): Promise<string> {
  const mapped = mapCapabilityBrowserAction(rawInput);
  if (!mapped.ok) {
    return `error: ${mapped.reason}`;
  }
  const input = mapped.input;
  const target = readCapabilityTarget(rawInput);
  if (target && !input.tabId) {
    const tabId = findTabIdByTarget(surface, target);
    if (!tabId) {
      return `error: 找不到标题或 URL 包含「${target}」的标签页，请确认页面已打开或换一个片段重试。`;
    }
    input.tabId = tabId;
  }
  return runEdgeBrowserTool(surface, input, workspaceRoot);
}
