// info YuanMessagePart 联合类型 — 覆盖 text / reasoning / tool-call / tool-result / error / file / citation

// info 基础 Part 标记（所有 part 共有字段）
export interface BasePart {
  // info 唯一标识
  id: string;
  // info 判别属性（用于 switch type narrowing）
  type: string;
  // info 创建时间戳
  timestamp: number;
}

// info 文本块
export interface TextPart extends BasePart {
  // info 判别属性
  type: 'text';
  // info 文本内容
  text: string;
}

// info 推理/思考块
export interface ReasoningPart extends BasePart {
  // info 判别属性
  type: 'reasoning';
  // info 思考内容
  text: string;
  // info 是否默认折叠
  collapsed?: boolean;
  // info 思考耗时（ms）
  duration?: number;
}

// info 工具调用块
export interface ToolCallPart extends BasePart {
  // info 判别属性
  type: 'tool-call';
  // info 工具调用 ID
  toolCallId: string;
  // info 工具名称
  toolName: string;
  // info 调用参数
  args: Record<string, unknown>;
  // info F36: 审批状态（approval-requested / approval-responded）
  approvalState?: 'approval-requested' | 'approval-responded';
  // info F36: 审批 ID
  approvalId?: string;
  // info F36: 审批决策
  approval?: {
    approved: boolean;
    reason?: string;
  };
}

// info 工具结果块
export interface ToolResultPart extends BasePart {
  // info 判别属性
  type: 'tool-result';
  // info 工具调用 ID
  toolCallId: string;
  // info 工具名称
  toolName: string;
  // info 返回结果
  result: string;
  // info 是否为错误
  isError?: boolean;
}

// info 错误块
export interface ErrorPart extends BasePart {
  // info 判别属性
  type: 'error';
  // info 错误消息
  message: string;
  // info 错误码
  code?: string;
  // info 是否可重试
  retryable?: boolean;
}

// info 文件块
export interface FilePart extends BasePart {
  // info 判别属性
  type: 'file';
  // info 文件 URL
  url: string;
  // info MIME 类型（如 image/png）
  mediaType: string;
  // info 文件名
  filename?: string;
  // info 原始本地路径（用户消息文件卡片展示用，可选）
  path?: string;
}

// info 引用/来源块
export interface CitationPart extends BasePart {
  // info 判别属性
  type: 'citation';
  // info 引用标题
  title: string;
  // info 引用 URL
  url?: string;
  // info 引用内容
  content?: string;
}

// info 子智能体输出块 — 主 Agent 调用子智能体产生的完整输出
export interface SubagentPart extends BasePart {
  // info 判别属性
  type: 'subagent';
  // info 子智能体标识（builtin:xxx / custom:xxx）
  agentId: string;
  // info 子智能体显示名称
  agentName: string;
  // info 子任务描述
  task: string;
  // info 执行状态
  status: 'running' | 'completed' | 'failed';
  // info 子智能体的输出 parts（reasoning/tool-call/tool-result 等）
  parts: Record<string, unknown>[];
  // info 错误信息（status=failed 时）
  error?: string;
}

// info 数据翻译块 — 翻译结果的源文本/译文/目标语言
export interface DataTranslationPart extends BasePart {
  // info 判别属性
  type: 'data-translation';
  // info 源文本
  sourceText: string;
  // info 翻译后的文本
  translatedText: string;
  // info 目标语言
  targetLanguage: string;
  // info 源语言（可选，自动检测时可能缺失）
  sourceLanguage?: string;
}

// info YuanMessagePart 联合类型 — 所有消息块的联合
export type YuanMessagePart =
  | TextPart
  | ReasoningPart
  | ToolCallPart
  | ToolResultPart
  | ErrorPart
  | FilePart
  | CitationPart
  | SubagentPart
  | DataTranslationPart;
