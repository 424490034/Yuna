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

// info 标准化 AgentTaskEventPart 数据 — 对齐 cherry-studio 的 DataAgentTaskEventPart 格式
export interface AgentTaskEventPartData {
  // info 子智能体标识
  agentId: string;
  // info 子智能体显示名称
  agentName: string;
  // info 子任务描述
  task: string;
  // info 执行状态
  status: 'running' | 'completed' | 'error';
  // info 子智能体的输出 parts
  parts: Record<string, unknown>[];
  // info 错误信息
  error?: string;
  // info 输出内容
  output?: string;
  // info token 用量
  tokenUsage?: { input: number; output: number };
}

// info 标准化 AgentTaskEventPart — 新格式，数据嵌套在 data 字段中
export interface DataAgentTaskEventPart extends BasePart {
  // info 判别属性
  type: 'data-agent-task-event';
  // info 标准化数据载荷
  data: AgentTaskEventPartData;
}

// info 检测 part 是否为子智能体类型（兼容旧格式 subagent 和新格式 data-agent-task-event）
export function isSubagentPart(part: Record<string, unknown>): boolean {
  return part?.type === 'subagent' || part?.type === 'data-agent-task-event';
}

// info 将旧格式 subagent part 转换为新格式 data-agent-task-event
export function toAgentTaskEventPart(old: SubagentPart): DataAgentTaskEventPart {
  return {
    id: old.id,
    type: 'data-agent-task-event',
    timestamp: old.timestamp,
    data: {
      agentId: old.agentId,
      agentName: old.agentName,
      task: old.task,
      status: old.status === 'failed' ? 'error' : old.status,
      parts: old.parts || [],
      error: old.error,
    },
  };
}

// info 将新格式 data-agent-task-event 转换为旧格式 subagent part
export function fromAgentTaskEventPart(newPart: DataAgentTaskEventPart): SubagentPart {
  return {
    id: newPart.id,
    type: 'subagent',
    timestamp: newPart.timestamp,
    agentId: newPart.data.agentId,
    agentName: newPart.data.agentName,
    task: newPart.data.task,
    status: newPart.data.status === 'error' ? 'failed' : newPart.data.status,
    parts: newPart.data.parts || [],
    error: newPart.data.error,
  };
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

// info 知识引用块 — 知识库搜索结果的引用来源
export interface KnowledgeRefPart extends BasePart {
  // info 判别属性
  type: 'knowledge-ref';
  // info 知识引用列表
  references: KnowledgeRefItem[];
}

// info 知识引用项 — 单个知识库引用来源信息
export interface KnowledgeRefItem {
  /** 来源标识（知识库名称） */
  source: string;
  /** 文档标题 */
  title: string;
  /** 引用的块内容 */
  chunkContent: string;
  /** 相关度分数（0-1） */
  score: number;
  /** 知识库 ID */
  baseId: string;
  /** 知识项 ID */
  itemId: string;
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
  | KnowledgeRefPart
  | SubagentPart
  | DataAgentTaskEventPart
  | DataTranslationPart;
