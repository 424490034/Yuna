// info P3 新增：execute_javascript 工具
// info 在目标页面中执行自定义 JavaScript，获取结构化数据或执行复杂操作
// info 重构：使用 @page-agent/page-controller 的 executeJavascript 替代 IPC

import type { AnyAgentTool } from '../../../../ai/tools/_shared/toolTypes';
import { getEdgeIpcBridge } from '../edgeIpcBridge';
import { aiLogger } from '../../../../logger';
import { executeJavaScriptSchema } from './pageActionSchemas';
import type { ExecuteJavaScriptParams } from './pageActionSchemas';
import * as PageControllerBridge from '../PageControllerBridge';
import { getConversationId } from './sessionContext';

const MAX_RESULT_LENGTH = 5000;

// info page_execute_javascript — 执行自定义 JS（实验性）
const pageExecuteJavaScriptTool: AnyAgentTool<ExecuteJavaScriptParams> = {
  name: 'page_execute_javascript',
  description:
    '在页面中执行自定义 JavaScript 代码，返回执行结果。适合提取页面深层数据、操作复杂DOM、获取工具无法覆盖的信息。注意：执行的 JS 应尽量简洁，避免死循环或长时间运行。',
  parameters: executeJavaScriptSchema,
  category: 'browser',
  forceApproval: true,
  execute: async (params: ExecuteJavaScriptParams) => {
    // info 优先使用 params 中的 conversationId/tabId，否则从 requestContext 获取
    const conversationId =
      params.conversationId ?? params.tabId ?? getConversationId();
    const wc = getEdgeIpcBridge().getTabWebContents(conversationId);
    if (!wc) {
      return JSON.stringify({
        success: false,
        error: `会话 ${conversationId} 对应的 webContents 不可用`,
      });
    }

    try {
      // info 使用 PageControllerBridge 直接调用 webview 内的 PageController.executeJavascript
      const result = await PageControllerBridge.executeJavascript(
        wc.id,
        params.script,
      );
      if (!result.success) {
        return JSON.stringify({
          success: false,
          error: `JS 执行失败: ${result.message}`,
        });
      }
      const resultStr = result.message;
      if (resultStr.length > MAX_RESULT_LENGTH) {
        return resultStr.slice(0, MAX_RESULT_LENGTH) + '\n...（结果已截断）';
      }
      return resultStr;
    } catch (err) {
      aiLogger.error(`[pageExecuteJavaScript] 执行失败: ${String(err)}`);
      return JSON.stringify({
        success: false,
        error: `JS 执行异常: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  },
};

export { pageExecuteJavaScriptTool };
