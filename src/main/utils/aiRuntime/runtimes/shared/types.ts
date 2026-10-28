// info 运行时跨驱动共享类型（中性模块）
// info 供 claudeCode / dsh 及各保留模块共同依赖，避免保留模块反向依赖具体驱动目录

// info 用户输入（包含 systemReminder 标记，表示 mid-turn 注入）
export interface AgentRuntimeUserInput {
  // info 用户消息内容
  message: string;
  // info 当此消息在对话轮次中间到达（steer）时为 true
  // info 驱动将其包装为 system-reminder，让模型将其视为重定向而非新提示
  systemReminder?: boolean;
  // info 用户输入部件（可选，用于附件检测）
  // info redirect 路径会检查此字段，若包含非纯文本部件则拒绝 steer 注入
  parts?: UserInputPart[];
}

// info 用户输入部件（多模态消息的组成部分）
export interface UserInputPart {
  // info 部件类型
  type: 'text' | 'image';
  // info 文本内容（type=text 时）
  text?: string;
  // info 图片 MIME 类型（type=image 时）
  mediaType?: string;
  // info 图片 base64 数据（type=image 时）
  base64Data?: string;
  // info 文件路径（type=image 时可选，外部文件路径需通过工具读取）
  filePath?: string;
  // info 第一方文件条目 ID（可选，用于解析实际文件内容）
  fileEntryId?: string;
}

// info ============ 运行时事件类型 ============

// info 运行时事件类型（扩展 RuntimeEvent）
// info 包含 resume-token（恢复令牌）、turn-complete（轮次完成）、
// info context-usage（上下文使用情况）、supported-commands（支持的命令列表）
export type RuntimeEventType =
  | 'state-change'
  | 'chunk'
  | 'done'
  | 'error'
  | 'steer-boundary'
  | 'steer-undelivered'
  | 'compaction-start'
  | 'compaction-complete'
  | 'compaction-error'
  | 'resume-token'
  | 'turn-complete'
  | 'context-usage'
  | 'supported-commands'
  // info 以下为 dsh 运行时扩展事件（由 DshRuntimeConnection 发出）
  | 'background-tasks'
  | 'background-task-event'
  | 'background-work-state'
  | 'background-flow-chunk'
  | 'api-retry'
  | 'autonomous-turn-state'
  | 'usage'
  | 'tool-approval-request';

// info 扩展的运行时事件（包含 Steer 事件和 Compaction 事件）
export interface RuntimeEventExt {
  type: RuntimeEventType;
  data?: unknown;
}

// info Compaction 锚点数据（记录上下文压缩的详细结果）
export interface CompactionAnchorData {
  // info 触发方式：manual（手动触发）或 auto（自动触发）
  trigger: 'manual' | 'auto';
  // info 压缩完成时间戳
  completedAt: string;
  // info 压缩前的 token 数
  preTokens?: number;
  // info 压缩后的 token 数
  postTokens?: number;
  // info 压缩耗时（毫秒）
  durationMs?: number;
}
