// info page_read_page 工具：读取当前页概要（只读，无须审批）（零旧代码）
// info 定位：把当前视图的标题/URL/活动对话框/控制台事件/ARIA 快照等一次性交付给模型。

import * as z from 'zod';
import type { AnyAgentTool } from '../../../../../ai/tools/_shared/toolTypes';
import { EdgeBrowserToolDeps, formatSummary } from './types';

const pageReadSchema = z.object({});

type PageReadParams = z.infer<typeof pageReadSchema>;

// info 创建 page_read_page 工具
// info @param deps 工具依赖
// info @returns AnyAgentTool
export function createPageReadTool(deps: EdgeBrowserToolDeps): AnyAgentTool<PageReadParams> {
  return {
    name: 'page_read_page',
    description:
      '读取当前页面的概要：标题、URL、活动对话框、控制台错误/警告、页面错误与完整可访问性快照。' +
      '在每次需要观察页面最新状态时调用。',
    parameters: pageReadSchema,
    execute: async () => {
      const conversationId = deps.getConversationId();
      const viewId = deps.getActiveViewId();
      const summary = await deps.service.getSummary(conversationId, viewId, true);
      return formatSummary(summary);
    },
  };
}