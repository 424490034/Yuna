// info MCP 工具调用结果格式化工具
// info 提供 MCP 响应的多模态内容与文本摘要转换，供模型可读输出使用

import type { McpCallToolResponse } from '../../../mcp/types';

// info 文本摘要与 structuredContent 渲染统一收口到 MCP 结果摘要核心
export {
  MAX_MCP_RESULT_SUMMARY_LENGTH,
  mcpResultToTextSummary,
} from '../../../mcp/mcpResultSummaryCore';

// info 判断 MCP 响应是否包含多模态内容(图片/音视频/二进制资源)
// info @param result MCP 工具的调用响应
// info @returns 包含多模态内容时返回 true
export function hasMultimodalContent(result: McpCallToolResponse): boolean {
  return (
    Array.isArray(result?.content) &&
    result.content.some(
      (item) =>
        item.type === 'image' ||
        item.type === 'audio' ||
        (item.type === 'resource' && !!item.resource?.blob),
    )
  );
}
