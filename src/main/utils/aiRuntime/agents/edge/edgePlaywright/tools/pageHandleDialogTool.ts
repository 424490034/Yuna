// info page_handle_dialog 工具：应答页面模态对话框或文件选择器（零旧代码）
// info 定位：对 alert/confirm/prompt 做接受/拒绝与 prompt 文本注入；对文件选择器注入文件路径列表。
// info 约束：select_files 与 accept_modal/prompt_text 互斥。

import * as z from 'zod';
import type { AnyAgentTool } from '../../../../../ai/tools/_shared/toolTypes';
import { EdgeBrowserToolDeps } from './types';

const pageHandleDialogSchema = z.object({
  acceptModal: z
    .boolean()
    .describe('对模态对话框是否接受（true）或拒绝（false）。文件选择器场景不可用。')
    .optional(),
  prompt_text: z
    .string()
    .describe('注入 prompt 对话框的文本。仅 prompt 对话框需要。')
    .optional(),
  select_files: z
    .array(z.string())
    .describe('文件选择器要选中的文件绝对路径列表。空数组表示取消。与 accept_modal/prompt_text 互斥。')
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
      '应答页面上的待处理对话框：参数 enter(accept_modal + prompt_text)应答模态框，' +
      '参数 select_files 应答文件选择器（二者互斥）。先从页面概要判断是普通对话框还是文件选择器。',
    parameters: pageHandleDialogSchema,
    execute: async (params) => {
      const conversationId = deps.getConversationId();
      const viewId = deps.getActiveViewId();
      if (params.select_files !== undefined) {
        if (params.acceptModal !== undefined || params.prompt_text !== undefined) {
          throw new Error("Invalid parameters. 'select_files' cannot be used with 'acceptModal' or 'prompt_text'.");
        }
        return deps.service.replyToFileChooser(conversationId, viewId, params.select_files);
      }
      if (params.acceptModal === undefined) {
        throw new Error("Invalid parameters. Either 'select_files' or 'acceptModal' must be provided.");
      }
      return deps.service.replyToDialog(conversationId, viewId, params.acceptModal, params.prompt_text);
    },
  };
}