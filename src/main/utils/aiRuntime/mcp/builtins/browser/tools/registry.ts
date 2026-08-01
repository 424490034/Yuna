// info 浏览器 MCP 工具 - 注册表
// info 汇总所有工具定义和处理器,供 server.ts 使用

import type { IBrowserController } from '../types';
import type { ToolDefinition, ToolResult } from './utils';

import { executeToolDefinition, handleExecute } from './execute';
import { handleOpen, openToolDefinition } from './open';
import { handleReset, resetToolDefinition } from './reset';
import { handleScreenshot, screenshotToolDefinition } from './screenshot';
import { handleSnapshot, snapshotToolDefinition } from './snapshot';
import {
  closeTabToolDefinition,
  handleCloseTab,
  handleListTabs,
  handleSwitchTab,
  listTabsToolDefinition,
  switchTabToolDefinition,
} from './tabs';

// info 所有工具定义(供 ListTools 请求使用)
export const toolDefinitions: ToolDefinition[] = [
  openToolDefinition,
  executeToolDefinition,
  screenshotToolDefinition,
  snapshotToolDefinition,
  listTabsToolDefinition,
  switchTabToolDefinition,
  closeTabToolDefinition,
  resetToolDefinition,
];

// info 工具处理器映射(toolName → handler)
export const toolHandlers: Record<
  string,
  (controller: IBrowserController, args: Record<string, unknown>) => Promise<ToolResult>
> = {
  open: handleOpen,
  execute: handleExecute,
  screenshot: handleScreenshot,
  snapshot: handleSnapshot,
  list_tabs: handleListTabs,
  switch_tab: handleSwitchTab,
  close_tab: handleCloseTab,
  reset: handleReset,
};