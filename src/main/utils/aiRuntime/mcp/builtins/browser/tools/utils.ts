// info 浏览器 MCP 工具 - 响应辅助函数
// info 提供 successResponse / errorResponse / imageResponse 统一格式

// info 工具内容类型
export type ToolContent = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };

// info 工具返回结果类型
export interface ToolResult {
  content: ToolContent[];
  isError: boolean;
}

// info 工具定义类型
export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: string;
    properties: Record<string, { type: string; description: string; enum?: string[] }>;
    required?: string[];
  };
}

// info 成功响应(文本)
export function successResponse(text: string): ToolResult {
  return {
    content: [{ type: 'text' as const, text }],
    isError: false,
  };
}

// info 图像响应(base64)
export function imageResponse(base64: string, mimeType = 'image/png'): ToolResult {
  return {
    content: [{ type: 'image' as const, data: base64, mimeType }],
    isError: false,
  };
}

// info 错误响应
export function errorResponse(error: Error | string): ToolResult {
  const message = error instanceof Error ? error.message : error;
  return {
    content: [{ type: 'text' as const, text: message }],
    isError: true,
  };
}