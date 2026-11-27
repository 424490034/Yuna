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

// info 单次操作选项
export interface McpDataPlaneCallOptions {
  signal?: AbortSignal;
  // info 工具调用 id（legacy 栈用于中止与进度）
  toolCallId?: string;
  // info 进度回调（原样收到上游进度参数）
  onProgress?: (progress: Record<string, unknown>) => void;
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
