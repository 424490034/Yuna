// info page_read_page 工具：读取当前页概要（只读，无须审批）（零旧代码）
// info 定位：把当前视图的标题/URL/活动对话框/控制台事件/ARIA 快照等一次性交付给模型。

import * as z from 'zod';
import type { AnyAgentTool } from '../../../../../ai/tools/_shared/toolTypes';
import { EdgeBrowserToolDeps, formatSummary } from './types';

// info 全量 console 日志返回给模型的最大字符数（超出保留尾部，防止日志型页面刷屏灌爆上下文）
const CONSOLE_LOGS_MAX_CHARS = 30_000;

/**
 * 尾部截断保护：保留末尾内容并在头部标注省略字符数
 * @param text - 原始文本
 * @param maxChars - 最大字符数
 * @returns 截断后的文本
 */
function truncateTail(text: string, maxChars = CONSOLE_LOGS_MAX_CHARS): string {
  if (text.length <= maxChars) {
    return text;
  }
  const dropped = text.length - maxChars;
  return `（console 日志过长，已省略前 ${dropped} 字符，仅保留末尾内容）\n${text.slice(-maxChars)}`;
}

// info 参数：includeConsoleLogs 为 true 时额外返回全量 console 日志（含 info/debug 与 pageerror）
const pageReadSchema = z.object({
  includeConsoleLogs: z
    .boolean()
    .describe('是否额外返回全量 console 日志（含 info/debug 与页面错误），默认 false。')
    .optional(),
});

type PageReadParams = z.infer<typeof pageReadSchema>;

// info 创建 page_read_page 工具
// info @param deps 工具依赖
// @returns AnyAgentTool
export function createPageReadTool(deps: EdgeBrowserToolDeps): AnyAgentTool<PageReadParams> {
  return {
    name: 'page_read_page',
    description:
      '读取当前页面的概要：标题、URL、活动对话框、控制台错误/警告、页面错误与完整可访问性快照。' +
      '在每次需要观察页面最新状态时调用。设置 includeConsoleLogs=true 可额外获取全量控制台日志（超长时保留末尾内容并标注省略字符数）。',
    parameters: pageReadSchema,
    // info 只读观察类工具：explore 模式免审批
    readOnly: true,
    execute: async (params) => {
      const conversationId = deps.getConversationId();
      const viewId = deps.getActiveViewId();
      const summary = await deps.service.getSummary(conversationId, viewId, true);
      const base = formatSummary(summary);
      if (!params.includeConsoleLogs) {
        return base;
      }
      const logs = await deps.service.getConsoleLogs(conversationId, viewId);
      if (logs.length === 0) {
        return base;
      }
      return `${base}\n--- Console logs (full) ---\n${truncateTail(logs.join('\n'))}`;
    },
  };
}
