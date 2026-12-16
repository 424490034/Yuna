/**
 * 上下文条目模型（条目化重写的类型基座）
 *
 * 覆盖本仓既有 12 类会话条目（`ide/session/sessionEntriesCore`），并新增三类
 * 内核条目：预算裁剪（`budget_trim`）、steer（`steer`）、上下文编辑（`context_edit`）。
 *
 * 关键口径：
 * - 条目是**追加式**的：压缩与裁剪只追加记录，不物理删除原消息；
 * - 每条条目带 `version`（迁移依据）与 `id` / `parentId`（树结构）；
 * - 条目 → 消息的派生是纯函数（同一输入必得同一字节序列）。
 */
import type { SessionEntry } from '../../session/sessionEntriesCore';
import type {
  MessageContentBlock,
  SessionImageBlock,
  SessionImageRefBlock,
  SessionFileRefBlock,
  SessionPasteRefBlock,
  SessionTextBlock,
  SessionThinkingBlock,
  SessionToolCallBlock,
  SessionToolResultBlock,
} from '../../session/sessionMessageBlocksCore';

/** 当前条目版本号 */
export const CONTEXT_ENTRY_VERSION = 1;

/** 条目判别（既有 12 类 + 内核新增 3 类） */
export type ContextEntryKind =
  | 'message'
  | 'model_usage'
  | 'thinking_level_change'
  | 'model_change'
  | 'compaction'
  | 'branch_summary'
  | 'reset_boundary'
  | 'custom'
  | 'custom_message'
  | 'label'
  | 'title_change'
  | 'mode_change'
  | 'budget_trim'
  | 'steer'
  | 'context_edit';

/** 条目基类 */
export interface ContextEntryBase {
  /** 条目 id */
  id: string;
  /** 父条目 id（根为 null） */
  parentId?: string | null;
  /** 时间戳（毫秒） */
  timestamp: number;
  /** 条目版本号（迁移依据） */
  version: number;
}

/**
 * 块类型与联合统一引用持久层定义（sessionMessageBlocksCore）：
 * 持久层唯一事实、条目视图为投影——块形状不再双处维护；旧出口名保留为类型别名。
 */
export type TextContentBlock = SessionTextBlock;
export type ThinkingContentBlock = SessionThinkingBlock;
export type ToolCallContentBlock = SessionToolCallBlock;
export type ToolResultContentBlock = SessionToolResultBlock;
export type ImageContentBlock = SessionImageBlock;
export type ImageRefContentBlock = SessionImageRefBlock;
export type FileRefContentBlock = SessionFileRefBlock;
export type PasteRefContentBlock = SessionPasteRefBlock;
export type { MessageContentBlock };

/** 消息条目 */
export interface MessageContextEntry extends ContextEntryBase {
  /** 判别 */
  kind: 'message';
  /** 角色 */
  role: 'user' | 'assistant' | 'tool' | 'system';
  /** 正文（文本投影，供旧消费方与纯文本场景使用） */
  content: string;
  /** 结构化内容块（缺省时按 content 投影为单个文本块） */
  blocks?: MessageContentBlock[];
  /** 状态标注 */
  status?: string;
}

/** 模型用量条目 */
export interface ModelUsageContextEntry extends ContextEntryBase {
  /** 判别 */
  kind: 'model_usage';
  /** 活动叶子 id */
  activeLeafId?: string;
}

/** 思考档位变更条目 */
export interface ThinkingLevelChangeContextEntry extends ContextEntryBase {
  /** 判别 */
  kind: 'thinking_level_change';
  /** 档位 */
  level: string;
}

/** 模型变更条目 */
export interface ModelChangeContextEntry extends ContextEntryBase {
  /** 判别 */
  kind: 'model_change';
  /** 模型 id */
  modelId: string;
}

/** 压缩条目（追加式：原消息保留，摘要是发送视图投影） */
export interface CompactionContextEntry extends ContextEntryBase {
  /** 判别 */
  kind: 'compaction';
  /** 摘要正文 */
  summary: string;
  /** 首个保留条目 id */
  firstKeptEntryId: string;
  /** 压缩前 token 数 */
  tokensBefore: number;
  /** 压缩后 token 估算 */
  tokensAfter?: number;
  /** 死路告警 */
  warning?: string;
  /** 压缩来源 */
  method?: 'summary' | 'fallback';
  /** 压缩线路（原生压缩 / 本地摘要） */
  line?: 'native' | 'local-summary';
  /** 原生压缩签名块（原样回放，禁止归一化） */
  signature?: string;
  /** provider 报告的用量（原生线路可用） */
  usage?: {
    /** 输入 token */
    inputTokens?: number;
    /** 输出 token */
    outputTokens?: number;
  };
  /** 压缩时的工具集修订号（工具变更后原生回放失效） */
  toolsRevision?: string;
}

/** 分支摘要条目 */
export interface BranchSummaryContextEntry extends ContextEntryBase {
  /** 判别 */
  kind: 'branch_summary';
  /** 摘要正文 */
  summary: string;
}

/** 重置边界条目 */
export interface ResetBoundaryContextEntry extends ContextEntryBase {
  /** 判别 */
  kind: 'reset_boundary';
}

/** 自定义条目 */
export interface CustomContextEntry extends ContextEntryBase {
  /** 判别 */
  kind: 'custom';
  /** 载荷 */
  data?: unknown;
}

/** 自定义消息条目 */
export interface CustomMessageContextEntry extends ContextEntryBase {
  /** 判别 */
  kind: 'custom_message';
  /** 角色 */
  role: 'user' | 'assistant';
  /** 正文 */
  content: string;
}

/** 标签条目 */
export interface LabelContextEntry extends ContextEntryBase {
  /** 判别 */
  kind: 'label';
  /** 标签文本 */
  label: string;
}

/** 标题变更条目 */
export interface TitleChangeContextEntry extends ContextEntryBase {
  /** 判别 */
  kind: 'title_change';
  /** 标题文本 */
  title: string;
}

/** 模式变更条目 */
export interface ModeChangeContextEntry extends ContextEntryBase {
  /** 判别 */
  kind: 'mode_change';
  /** 模式标识 */
  mode: string;
}

/** 预算裁剪条目内的单条工具结果精确替换（保留头尾/多模态块，按 toolCallId 定位） */
export interface BudgetTrimReplacement {
  /** 工具调用 id（与 tool-result 块配对） */
  toolCallId: string;
  /** 替换后的工具结果 output 载荷 */
  output: unknown;
}

/** 预算裁剪条目（追加式：记录目标 / 释放量 / 占位说明） */
export interface BudgetTrimContextEntry extends ContextEntryBase {
  /** 判别 */
  kind: 'budget_trim';
  /** 裁剪目标 token 上限 */
  targetTokens: number;
  /** 释放的 token 数 */
  freedTokens: number;
  /** 占位说明（发送视图替换文本） */
  placeholder?: string;
  /** 被裁剪条目 id 列表（按裁剪顺序） */
  trimmedEntryIds: string[];
  /** 单条工具结果精确替换列表（缺省整条替换为 placeholder） */
  replacements?: BudgetTrimReplacement[];
}

/** steer 条目（流式纠偏消息） */
export interface SteerContextEntry extends ContextEntryBase {
  /** 判别 */
  kind: 'steer';
  /** 正文 */
  content: string;
  /** 消费状态 */
  consumed?: boolean;
}

/** 上下文编辑条目（用户手动删除 / 替换历史条目） */
export interface ContextEditContextEntry extends ContextEntryBase {
  /** 判别 */
  kind: 'context_edit';
  /** 操作类型 */
  action: 'delete' | 'replace';
  /** 目标条目 id */
  targetEntryId: string;
  /** 替换正文（replace 时有效） */
  replacement?: string;
}

/** 条目联合 */
export type ContextEntry =
  | MessageContextEntry
  | ModelUsageContextEntry
  | ThinkingLevelChangeContextEntry
  | ModelChangeContextEntry
  | CompactionContextEntry
  | BranchSummaryContextEntry
  | ResetBoundaryContextEntry
  | CustomContextEntry
  | CustomMessageContextEntry
  | LabelContextEntry
  | TitleChangeContextEntry
  | ModeChangeContextEntry
  | BudgetTrimContextEntry
  | SteerContextEntry
  | ContextEditContextEntry;

/** 既有会话条目（12 类）到内核条目的映射键 */
export const LEGACY_ENTRY_KINDS: readonly ContextEntryKind[] = [
  'message',
  'model_usage',
  'thinking_level_change',
  'model_change',
  'compaction',
  'branch_summary',
  'reset_boundary',
  'custom',
  'custom_message',
  'label',
  'title_change',
  'mode_change',
];

/** 判定条目是否为消息型（参与上下文派生） */
export function isMessageEntry(
  entry: ContextEntry,
): entry is MessageContextEntry | CustomMessageContextEntry {
  return entry.kind === 'message' || entry.kind === 'custom_message';
}

/** 判定既有会话条目是否可无损映射为内核条目 */
export function isLegacyEntryKind(kind: string): kind is (typeof LEGACY_ENTRY_KINDS)[number] {
  return (LEGACY_ENTRY_KINDS as readonly string[]).includes(kind);
}

/** 既有会话条目类型别名（便于调用方统一引用） */
export type LegacySessionEntry = SessionEntry;
