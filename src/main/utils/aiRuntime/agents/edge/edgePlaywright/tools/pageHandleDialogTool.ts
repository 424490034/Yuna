// info page_handle_dialog 工具：应答页面模态对话框或文件选择器（零旧代码）
// info 定位：对 alert/confirm/prompt 做接受/拒绝与 prompt 文本注入；对文件选择器注入文件路径列表。
// info 约束：selectFiles 与 acceptModal/promptText 互斥。
// info 对齐 VS Code：参数采用 camelCase（acceptModal/promptText/selectFiles），无效参数返回错误而非抛错。

import * as z from 'zod';
import type { AnyAgentTool } from '../../../../../ai/tools/_shared/toolTypes';
import { EdgeBrowserToolDeps } from './types';

const pageHandleDialogSchema = z.object({
  acceptModal: z
    .boolean()
    .describe('对模态对话框是否接受（true）或拒绝（false）。文件选择器场景不可用。')
    .optional(),
  promptText: z
    .string()
    .describe('注入 prompt 对话框的文本。仅 prompt 对话框需要。')
    .optional(),
  selectFiles: z
    .array(z.string())
    .describe('文件选择器要选中的文件绝对路径列表。空数组表示取消。与 acceptModal/promptText 互斥。')
    .optional(),
});

type PageHandleDialogParams = z.infer<typeof pageHandleDialogSchema>;

// info 创建 page_handle_dialog 工具
// info @param deps 工具依赖
// info @returns AnyAgentTool
export function createPageHandleDialogTool(
  deps: EdgeBrowserToolDeps,
): AnyAgentTool<PageHandleDialogParams> {
  return {
    name: 'page_handle_dialog',
    description:
      '应答页面上的待处理对话框：参数 acceptModal(+promptText)应答模态框，' +
      '参数 selectFiles 应答文件选择器（二者互斥）。先从页面概要判断是普通对话框还是文件选择器。',
    parameters: pageHandleDialogSchema,
    execute: async (params) => {
      const conversationId = deps.getConversationId();
      const viewId = deps.getActiveViewId();
      if (params.selectFiles !== undefined) {
        if (params.acceptModal !== undefined || params.promptText !== undefined) {
          return "Invalid parameters. 'selectFiles' cannot be used with 'acceptModal' or 'promptText'.";
        }
        return deps.service.replyToFileChooser(conversationId, viewId, params.selectFiles);
      }
      if (params.acceptModal === undefined) {
        return "Invalid parameters. Either 'selectFiles' or 'acceptModal' must be provided.";
      }
      return deps.service.replyToDialog(conversationId, viewId, params.acceptModal, params.promptText);
    },
  };
}