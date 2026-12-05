// info MCP 唯一数据面门面类型：legacy | host | auto 三态与请求上下文

// info 数据面模式
// info legacy：全部走 McpClientRuntime（旧栈，保留 OAuth/内置/未信任 stdio）
// info host：全部走 host 栈（modern 共享上游）
// info auto：按 server 能力自动选择，host 失败按单 server 回退 legacy
export type McpDataPlaneMode = 'legacy' | 'host' | 'auto';

// info 单个 server 的实际执行栈
export type McpDataPlaneTarget = 'legacy' | 'host';

// info 一次会话的上下文
export interface McpSessionContext {
  // info 会话标识：host link 按会话缓存，同一会话复用同一条链路
  sessionId: string;
  // info stdio 工作目录；省略时用进程工作目录
  cwd?: string;
}

// info elicitation 表单字段可选值
export interface McpElicitOption {
  value: string;
  label?: string;
}

// info elicitation 表单字段 schema（由 server 的 JSON Schema 子集拍平）
export interface McpElicitFieldSchema {
  type: 'string' | 'number' | 'integer' | 'boolean' | 'array';
  title?: string;
  description?: string;
  required?: boolean;
  enum?: string[];
  oneOf?: Array<{ const: string; title?: string }>;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  format?: 'email' | 'uri' | 'date' | 'date-time';
  minItems?: number;
  maxItems?: number;
  items?: { enum?: string[]; anyOf?: Array<{ const: string; title?: string }> };
  default?: McpElicitValue;
}

// info elicitation 表单提交值
export type McpElicitValue = string | number | boolean | string[];

// info server 发起的 elicitation/create 请求
export interface McpElicitRequest {
  mode?: 'form';
  message: string;
  requestedSchema: {
    type: 'object';
    properties: Record<string, McpElicitFieldSchema>;
    required?: string[];
  };
}

// info elicitation 应答
export type McpElicitResult =
  | { action: 'accept'; content: Record<string, McpElicitValue> }
  | { action: 'decline' | 'cancel' };

// info elicitation handler 入参
export interface McpElicitInput {
  serverName: string;
  serverId: string;
  // info 会话标识：统一表单队列按会话串行，省略时归入默认会话
  sessionId?: string;
  request: McpElicitRequest;
  signal?: AbortSignal;
}

// info elicitation 表单处理器（由 UI 层注入）
export type McpElicitHandler = (input: McpElicitInput) => Promise<McpElicitResult>;

// info 本地 roots
export interface McpRootEntry {
  uri: string;
  name?: string;
}

// info MRTR 输入解析器：roots 自动回答，elicit 交给 UI
export interface McpInputResolver {
  elicit?: McpElicitHandler;
  roots?: () => McpRootEntry[];
}

// info 媒体落盘结果
export interface McpMediaSaveResult {
  savedPath?: string;
  bytes: number;
}

// info 媒体落盘注入点：无目录或写失败时只返回字节数，不失败工具调用
export interface McpMediaSink {
  saveMedia(input: { data: string; mimeType?: string; uri?: string }): Promise<McpMediaSaveResult>;
}

// info 单次操作选项
export interface McpDataPlaneCallOptions {
  signal?: AbortSignal;
  // info 工具调用 id（legacy 栈用于中止与进度）
  toolCallId?: string;
  // info 进度回调（原样收到上游进度参数）
  onProgress?: (progress: Record<string, unknown>) => void;
  // info MRTR 输入解析器；缺省时 input_required 仍以错误上抛
  resolveInput?: McpInputResolver;
  // info 媒体落盘注入点
  mediaSink?: McpMediaSink;
}

// info 选择结果
export interface McpDataPlaneDecision {
  target: McpDataPlaneTarget;
  // info 选择原因，便于日志与诊断
  reason: string;
}

// info MRTR 待补输入错误：resultType=input_required 时携带 requestState
export class McpInputRequiredError extends Error {
  // info 服务端回传的请求状态
  readonly requestState: string | undefined;
  // info 待补输入请求
  readonly inputRequests: unknown;

  constructor(requestState: string | undefined, inputRequests: unknown) {
    super('MCP server requires additional input (MRTR)');
    this.name = 'McpInputRequiredError';
    this.requestState = requestState;
    this.inputRequests = inputRequests;
  }
}
