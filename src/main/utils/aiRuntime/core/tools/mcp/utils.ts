// info MCP 工具调用结果格式化工具
// info 提供 MCP 响应的多模态检测与文本摘要转换,供模型可读输出使用

import type { McpCallToolResponse } from '../../../mcp/types';

// info MCP 结果文本上限（对齐 McpToolAdapter 私有实现与 Async toolResultPersistence 落盘阈值语义）：
// info 超大结果（大文件内容/长日志）截断，避免撑爆模型上下文；chat 与 ToolRegistry 两路径共享
export const MAX_MCP_RESULT_SUMMARY_LENGTH = 32 * 1024;

// info 判断 MCP 响应是否包含多模态内容(图片/音频/二进制资源)
// info @param result MCP 工具调用响应
// info @returns 包含任意多模态内容时返回 true
export function hasMultimodalContent(result: McpCallToolResponse): boolean {
  return (
    Array.isArray(result?.content) &&
    result.content.some(
      (item) =>
        item.type === 'image' ||
        (item.type === 'resource' && !!item.resource?.blob),
    )
  );
}

// info 将 MCP 响应展平为模型可读的文本摘要
// info 文本内容原样保留,图片/二进制资源转为占位符描述,文本资源取其 text 字段
// info 未知类型退化为 JSON 字符串,避免信息丢失
// info @param result MCP 工具调用完整响应
// info @returns 模型可读的文本摘要,多 part 用换行连接；超过上限时截断并标注原始长度
export function mcpResultToTextSummary(result: McpCallToolResponse): string {
  // info 响应异常时退化为 JSON 字符串,避免模型读到空内容
  if (!result || !result.content || !Array.isArray(result.content)) {
    return JSON.stringify(result).slice(0, MAX_MCP_RESULT_SUMMARY_LENGTH);
  }

  const parts: string[] = [];
  for (const item of result.content) {
    switch (item.type) {
      case 'text':
        // info 文本内容原样保留
        parts.push(item.text || '');
        break;
      case 'image':
        // info 图片标注为已交付给用户,模型据此理解上下文
        parts.push(
          `[Image: ${item.mimeType || 'image/png'}, delivered to user]`,
        );
        break;
      case 'resource':
        // info blob 资源(二进制)标注为已交付,text 资源直接取文本
        if (item.resource?.blob) {
          parts.push(
            `[Resource: ${item.resource.mimeType || 'application/octet-stream'}, uri=${item.resource.uri || 'unknown'}, delivered to user]`,
          );
        } else {
          parts.push(item.resource?.text || JSON.stringify(item));
        }
        break;
      default:
        // info 未知类型(如 audio)退化为 JSON 字符串,避免信息丢失
        parts.push(JSON.stringify(item));
        break;
    }
  }

  const summary = parts.join('\n');
  // info 正常分支同受上限约束（此前仅异常分支截断，注释与实现不符）：超大结果撑爆模型上下文
  if (summary.length > MAX_MCP_RESULT_SUMMARY_LENGTH) {
    return (
      summary.slice(0, MAX_MCP_RESULT_SUMMARY_LENGTH) +
      `\n...[MCP 工具结果过长已截断，原始长度 ${summary.length} 字符]`
    );
  }
  return summary;
}
