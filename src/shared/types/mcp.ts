// info MCP 共享类型定义
// info 定义主进程与渲染进程之间的 MCP 协议契约类型
// info 与 cherry-studio 的 src/shared/types/mcp.ts 对齐

// info MCP 工具调用进度事件
export type McpProgressEvent = {
  // info 工具调用 ID
  callId: string;
  // info 进度 0-1
  progress: number;
};

// info MCP Server 日志条目
export type McpServerLogEntry = {
  // info 时间戳
  timestamp: number;
  // info 日志级别
  level: 'debug' | 'info' | 'warn' | 'error' | 'stderr' | 'stdout';
  // info 日志消息
  message: string;
  // info 附加数据
  data?: Record<string, unknown>;
  // info 来源
  source?: string;
};

// info MCP 工具描述符（渲染进程通过共享缓存获取）
// info 主进程 McpCatalogService 是唯一生产者
export interface McpTool {
  // info 线名称: `${serverName}__${toolName}`
  id: string;
  // info 原始协议工具名
  name: string;
  // info 工具描述
  description?: string;
  // info 类型标识
  type: 'mcp';
  // info Server ID
  serverId: string;
  // info Server 名称
  serverName: string;
  // info JSON-Schema 形式的输入描述符
  inputSchema: {
    type: 'object';
    properties?: Record<string, unknown>;
    required?: string[];
  };
  // info 可选的 JSON-Schema 输出描述符
  outputSchema?: {
    type: 'object';
    properties?: Record<string, unknown>;
    required?: string[];
  };
}

// info MCP Prompt 参数
export interface McpPromptArguments {
  // info 参数名
  name: string;
  // info 参数描述
  description?: string;
  // info 是否必填
  required?: boolean;
}

// info MCP Prompt
export interface McpPrompt {
  // info Prompt ID
  id: string;
  // info Prompt 名称
  name: string;
  // info Prompt 描述
  description?: string;
  // info Prompt 参数
  arguments?: McpPromptArguments[];
  // info Server ID
  serverId: string;
  // info Server 名称
  serverName: string;
}

// info MCP 资源
export interface McpResource {
  // info Server ID
  serverId: string;
  // info Server 名称
  serverName: string;
  // info 资源 URI
  uri: string;
  // info 资源名称
  name: string;
  // info 资源描述
  description?: string;
  // info MIME 类型
  mimeType?: string;
  // info 资源大小
  size?: number;
  // info 文本内容
  text?: string;
  // info 二进制内容（base64）
  blob?: string;
}