// info F41-Edge AI 引擎替换为 AutoPilot：页面操作工具注册模块
// info AutoPilot DOM 工具集（selector 体系）替代旧的 9 个 elementIndex 工具
// info 保留：screenshot（wc.capturePage）/ Tab 管理 / agent_step 宏工具 / executeJS
// info page_perceive 已移除：感知改为 edgePageAgent 主循环每步自动执行（observeAll → generateSnapshot）

import type { AnyAgentTool } from '../../../ai/tools/_shared/toolTypes';
import { autopilotDomTools } from './pageActionTools/autopilotDomTools';
import { agentStepToolDef } from './pageActionTools/agentStepTool';
import { screenshotTool } from './pageActionTools/pageScreenshotTool';
import { pageSwitchTabTool, pageOpenTabTool, pageCloseTabTool } from './pageActionTools/pageTabTools';
import { pageExecuteJavaScriptTool } from './pageActionTools/pageExecuteJavaScriptTool';
import { pageGotoTool } from './pageActionTools/pageGotoTool';

// info Edge 工具列表：AutoPilot DOM 工具（selector）+ 保留类工具
// info 工具 name 保持 page_ 前缀（mapActionToTool 零改动）
export const pageActionTools: AnyAgentTool[] = [
  // info AutoPilot DOM 工具集（click/input/scroll/select/hover/press/get_element_detail/read_content/wait）
  ...autopilotDomTools,
  // info 保留：截图（wc.capturePage，不走 RPC）
  screenshotTool,
  // info 保留：Tab 管理（与 AutoPilot 无关）
  pageSwitchTabTool as AnyAgentTool,
  pageOpenTabTool as AnyAgentTool,
  pageCloseTabTool as AnyAgentTool,
  // info F41: goto 导航（主进程 wc.loadURL，不走 IPC/RPC）
  pageGotoTool as AnyAgentTool,
  // info 保留：agent_step 宏工具（结构化 action，schema 已切换为 selector）
  agentStepToolDef as AnyAgentTool,
  // info 保留：自定义 JS 执行（F39 调试用）
  pageExecuteJavaScriptTool as AnyAgentTool,
];
