// info P2-3 新增：Tab 管理工具（switch_tab / open_tab / close_tab）
// info 允许 AI 模型主动切换、创建、关闭浏览器标签页

import type { AnyAgentTool } from '../../../../ai/tools/_shared/toolTypes';
import { getEdgeIpcBridge } from '../edgeIpcBridge';
import { aiLogger } from '../../../../logger';
import {
  pageSwitchTabSchema,
  pageOpenTabSchema,
  pageCloseTabSchema,
} from './pageActionSchemas';
import type {
  PageSwitchTabParams,
  PageOpenTabParams,
  PageCloseTabParams,
} from './pageActionSchemas';

// info page_switch_tab — 切换到指定 tab
const pageSwitchTabTool: AnyAgentTool<PageSwitchTabParams> = {
  name: 'page_switch_tab',
  description:
    '切换到指定标签页（tabId 为标签页标识）。切换后系统自动感知新页面的元素。',
  parameters: pageSwitchTabSchema,
  category: 'browser',
  execute: async (params: PageSwitchTabParams) => {
    const bridge = getEdgeIpcBridge();
    try {
      await bridge.switchTab(params.tabId);
      return JSON.stringify({ success: true, tabId: params.tabId });
    } catch (err) {
      aiLogger.error(`[pageTabTools] switchTab 失败: ${String(err)}`);
      return JSON.stringify({
        success: false,
        error: `切换 tab 失败: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  },
};

// info page_open_tab — 创建新 tab
const pageOpenTabTool: AnyAgentTool<PageOpenTabParams> = {
  name: 'page_open_tab',
  description:
    '创建新的浏览器标签页。background=true 在后台创建，不切换过去。创建后前端会自动注册 session，系统后续可感知。',
  parameters: pageOpenTabSchema,
  category: 'browser',
  execute: async (params: PageOpenTabParams) => {
    const bridge = getEdgeIpcBridge();
    try {
      const result = await bridge.createTab(params.url, params.background);
      return JSON.stringify({
        success: true,
        tabId: result.tabId,
        background: params.background,
      });
    } catch (err) {
      aiLogger.error(`[pageTabTools] openTab 失败: ${String(err)}`);
      return JSON.stringify({
        success: false,
        error: `创建 tab 失败: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  },
};

// info page_close_tab — 关闭指定 tab
const pageCloseTabTool: AnyAgentTool<PageCloseTabParams> = {
  name: 'page_close_tab',
  description:
    '关闭指定标签页（tabId 为标签页标识）。关闭后系统自动清理会话，后续步中不再包含该 tab。',
  parameters: pageCloseTabSchema,
  category: 'browser',
  execute: async (params: PageCloseTabParams) => {
    const bridge = getEdgeIpcBridge();
    try {
      await bridge.closeTab(params.tabId);
      return JSON.stringify({ success: true, tabId: params.tabId });
    } catch (err) {
      aiLogger.error(`[pageTabTools] closeTab 失败: ${String(err)}`);
      return JSON.stringify({
        success: false,
        error: `关闭 tab 失败: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  },
};

export { pageSwitchTabTool, pageOpenTabTool, pageCloseTabTool };