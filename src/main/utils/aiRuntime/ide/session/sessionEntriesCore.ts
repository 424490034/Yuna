// info 会话 entry 类型与树：判别联合 + parentId 链推断 leaf/branch
import { MODEL_MENTION_AGENT_RE, type ModelMention } from '../../core/modelMentionCore';
import type { SessionEntryBase, SessionSpend } from './sessionJsonlCore';
import type { MessageContentBlock } from './sessionMessageBlocksCore';

// info entry 基类
interface EntryBase {
  // info entry id
  id: string;
  // info 父 entry id（根为 null）
  parentId?: string | null;
  // info 时间戳
  timestamp: number;
}

// info 消息 entry
export interface MessageEntry extends EntryBase {
  // info 判别
  kind: 'message';
  // info 角色
  role: 'user' | 'assistant' | 'tool' | 'system';
  // info 正文
  content: string;
  // info 结构化内容块（可选；旧记录无此字段，读取端按 content/parts 回退）
  blocks?: MessageContentBlock[];
  // info 状态标注
  status?: string;
}

// info 模型用量 entry（activeLeafId 参与 leaf 推断）
export interface ModelUsageEntry extends EntryBase {
  // info 判别
  kind: 'model_usage';
  // info 活动 leaf id
  activeLeafId?: string;
}

// info 思考档位变更
export interface ThinkingLevelChangeEntry extends EntryBase {
  // info 判别
  kind: 'thinking_level_change';
  // info 档位
  level: string;
}

// info 模型变更
export interface ModelChangeEntry extends EntryBase {
  // info 判别
  kind: 'model_change';
  // info 模型 id
  modelId: string;
}

// info 模型提及授权 entry（用户为该轮授权的委派模型记录）
export interface ModelMentionEntry extends EntryBase {
  // info 判别
  kind: 'model_mention';
  // info 会话内伪名（m1、m2…）
  agent: string;
  // info 模型条目 id（提及选择器）
  selector: string;
  // info 展示名
  name: string;
}

// info 压缩 entry（非破坏性：摘要 + 首个保留 entry）
export interface CompactionEntry extends EntryBase {
  // info 判别
  kind: 'compaction';
  // info 摘要
  summary: string;
  // info 首个保留 entry id
  firstKeptEntryId: string;
  // info 压缩前 token 数
  tokensBefore: number;
  // info 压缩后 token 估算（展示与磁盘重建用，可缺省）
  tokensAfter?: number;
  // info 死路告警（压缩后仍贴近阈值时非空；进 entry 后快照丢失也可还原）
  warning?: string;
  // info 压缩来源：summary=LLM 摘要 / fallback=丢最旧兜底（可缺省）
  method?: 'summary' | 'fallback';
  // info 压缩线路（native=原生压缩产物；缺省/local-summary=本地摘要）
  line?: 'native' | 'local-summary';
  // info 原生压缩签名块（provider 绑定载荷）
  signature?: string;
  // info 压缩产物归属 provider（跨 provider 回放判定维度）
  provider?: string;
  // info 压缩产物适配器协议（provider 绑定载荷判定维度）
  apiProtocol?: string;
  // info 工具集修订号（工具变更后原生回放失效判定）
  toolsRevision?: string;
  // info provider 报告用量
  usage?: { inputTokens?: number; outputTokens?: number };
}

// info 分支摘要 entry
export interface BranchSummaryEntry extends EntryBase {
  // info 判别
  kind: 'branch_summary';
  // info 摘要
  summary: string;
  // info 上游来源分支 entry id（历史/兼容记录可能携带；缺省回退 parentId）
  fromId?: string;
  // info 可选详情正文（上游分叉摘要可能携带；缺省不展示）
  details?: string;
}

// info 重置边界 entry
export interface ResetBoundaryEntry extends EntryBase {
  // info 判别
  kind: 'reset_boundary';
}

// info 自定义 entry
export interface CustomEntry extends EntryBase {
  // info 判别
  kind: 'custom';
  // info 载荷
  data?: unknown;
}

// info 自定义消息 entry
export interface CustomMessageEntry extends EntryBase {
  // info 判别
  kind: 'custom_message';
  // info 角色
  role: 'user' | 'assistant';
  // info 正文
  content: string;
}

// info 标签 entry
export interface LabelEntry extends EntryBase {
  // info 判别
  kind: 'label';
  // info 标签
  label: string;
}

// info 标题变更 entry
export interface TitleChangeEntry extends EntryBase {
  // info 判别
  kind: 'title_change';
  // info 标题
  title: string;
}

// info 模式变更 entry
export interface ModeChangeEntry extends EntryBase {
  // info 判别
  kind: 'mode_change';
  // info 模式
  mode: string;
}

// info 会话 entry 判别联合
export type SessionEntry =
  | MessageEntry
  | BudgetTrimEntry
  | ModelUsageEntry
  | ThinkingLevelChangeEntry
  | ModelChangeEntry
  | ModelMentionEntry
  | CompactionEntry
  | BranchSummaryEntry
  | ResetBoundaryEntry
  | CustomEntry
  | CustomMessageEntry
  | LabelEntry
  | TitleChangeEntry
  | ModeChangeEntry;

// info 预算裁剪 entry（追加式：记录被裁剪条目的新正文，不改动原消息条目）
export interface BudgetTrimEntry extends EntryBase {
  // info 判别
  kind: 'budget_trim';
  // info 变更列表（entry id → 新正文）
  changes: Array<{ entryId: string; content: string }>;
}

// info 会话消息最小形状（history:// 与压缩消费）
export interface SessionChatMessage {
  // info 角色
  role: string;
  // info 正文
  content: string;
  // info 状态标注
  status?: string;
}

// info 推断 leaf：正向单次扫描，最后一条带 activeLeafId 的 model_usage 优先
export function inferLeaf(entries: Iterable<SessionEntry>): string | undefined {
  let activeLeafId: string | undefined;
  let lastId: string | undefined;
  for (const entry of entries) {
    lastId = entry.id;
    if (entry.kind === 'model_usage' && entry.activeLeafId) {
      activeLeafId = entry.activeLeafId;
    }
  }
  return activeLeafId ?? lastId;
}

// info 花费分项求差（减基线并钳制非负；基线缺省表示无基线，保持原值零漂移）
function subtractSpend(total: number | undefined, baseline: number | undefined): number {
  const t = typeof total === 'number' && Number.isFinite(total) ? Math.max(0, total) : 0;
  const b = typeof baseline === 'number' && Number.isFinite(baseline) ? Math.max(0, baseline) : 0;
  return Math.max(0, t - b);
}

/**
 * 计算 fork 后本会话花费：own/subagents 减去 fork 基线且不为负。
 * 基线缺省（旧 fork）时原样返回，保证既有会话零漂移。
 *
 * @param total 当前累计花费
 * @param baseline fork 时父会话花费基线（缺省=旧 fork，无基线）
 * @returns 本会话花费（不小于 0）
 */
export function spendSinceFork(total: SessionSpend, baseline?: SessionSpend): SessionSpend {
  const result: SessionSpend = {
    own: subtractSpend(total.own, baseline?.own),
    subagents: subtractSpend(total.subagents, baseline?.subagents),
  };
  // info AI credits 仅在基线与当前值均已知时求差，否则保留当前已知值
  if (typeof total.aiuNano === 'number') {
    result.aiuNano =
      typeof baseline?.aiuNano === 'number'
        ? subtractSpend(total.aiuNano, baseline.aiuNano)
        : Math.max(0, total.aiuNano);
  }
  return result;
}

// info entry 身份字段（父前缀去重按 entryId + 时间戳）
export interface SessionEntryIdentity {
  // info entry id
  id: string;
  // info entry 时间戳
  timestamp: number;
}

/**
 * 按 (entryId, timestamp) 去重父前缀：拼接父会话与 fork 子会话 entry 时，
 * 被复制的父前缀只保留一次，避免父子重复计费。
 *
 * @param entries 父 + 子 entry 序列（保持原顺序）
 * @returns 去重后 entry 序列（保留首条）
 */
export function dedupeInheritedEntries<T extends SessionEntryIdentity>(
  entries: readonly T[],
): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const entry of entries) {
    const key = `${entry.id}\u0000${entry.timestamp}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(entry);
  }
  return result;
}

// info 从 leaf 回溯到 fromId（含）并转为时间正序；单次遍历同时建索引和推断 leaf
export function buildBranch(entries: Iterable<SessionEntry>, fromId?: string): SessionEntry[] {
  const byId = new Map<string, SessionEntry>();
  let activeLeafId: string | undefined;
  let lastId: string | undefined;
  for (const entry of entries) {
    byId.set(entry.id, entry);
    lastId = entry.id;
    if (entry.kind === 'model_usage' && entry.activeLeafId) {
      activeLeafId = entry.activeLeafId;
    }
  }
  if (byId.size === 0) {
    return [];
  }
  const leafId = activeLeafId ?? lastId;
  if (!leafId) {
    return [];
  }
  const chain: SessionEntry[] = [];
  let cursor: string | null | undefined = leafId;
  const guard = new Set<string>();
  while (cursor && !guard.has(cursor)) {
    guard.add(cursor);
    const entry = byId.get(cursor);
    if (!entry) {
      break;
    }
    chain.push(entry);
    if (entry.id === fromId) {
      break;
    }
    cursor = entry.parentId;
  }
  return chain.reverse();
}

// info entry 序列 → 消息序列（仅 message，按 branch 顺序）
export function entriesToMessages(entries: readonly SessionEntry[]): SessionChatMessage[] {
  const branch = buildBranch(entries);
  const out: SessionChatMessage[] = [];
  for (const entry of branch) {
    if (entry.kind === 'message' || entry.kind === 'custom_message') {
      out.push({
        role: entry.role,
        content: entry.content,
        ...('status' in entry && typeof entry.status === 'string' ? { status: entry.status } : {}),
      });
    }
  }
  return out;
}

// info 模型提及授权 entry 的 kind 常量（服务层落盘与回放共用）
export const MODEL_MENTION_ENTRY_KIND = 'model_mention';

// info 步骤进度 entry 的载荷类型标识（custom entry.data.type）
export const TASK_STEPS_PROGRESS_TYPE = 'task-steps';

// info 步骤进度载荷版本
export const TASK_STEPS_PROGRESS_VERSION = 1;

// info 步骤进度载荷（prompts 首条落全量，sent/sentStepIds 随每次发送更新）
export interface TaskStepsProgressPayload {
  // info 载荷类型标识
  type: typeof TASK_STEPS_PROGRESS_TYPE;
  // info 载荷版本
  version: number;
  // info 全部步骤 prompt（图序）
  prompts: readonly string[];
  // info 已发送的步骤数（图序前缀，兼容上游 sent 计数语义）
  sent: number;
  // info 已发送步骤 id（并行图精确断点；旧记录缺省时按 prompts 前缀推导）
  sentStepIds?: readonly string[];
}

// info 回放后的步骤进度
export interface TaskStepProgress {
  // info 全部步骤 prompt（图序）
  prompts: string[];
  // info 已发送的步骤数
  sent: number;
  // info 已发送步骤 id（旧记录缺省时为空，由续跑计划按前缀推导）
  sentStepIds?: string[];
}

// info 判断载荷是否为普通对象
function isRecordLike(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// info 判断字符串数组载荷
function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

/**
 * 回放步骤进度（入参为分支正序 entry 序列；旧会话无该 entry 时返回 undefined）：
 * prompts 取最近一次合法全量记录，sent / sentStepIds 取最近一次合法增量记录。
 *
 * @param entries 会话 entry 序列
 * @returns 最新步骤进度；无记录或载荷不合法时返回 undefined
 */
export function readTaskStepProgress(
  entries: readonly SessionEntry[],
): TaskStepProgress | undefined {
  let prompts: string[] | undefined;
  let sent: number | undefined;
  let sentStepIds: string[] | undefined;
  for (const entry of entries) {
    if (entry.kind !== 'custom' || !isRecordLike(entry.data)) {
      continue;
    }
    const data = entry.data;
    if (data.type !== TASK_STEPS_PROGRESS_TYPE) {
      continue;
    }
    if (isStringArray(data.prompts) && data.prompts.length > 0) {
      prompts = [...data.prompts];
    }
    if (
      typeof data.sent === 'number'
      && Number.isInteger(data.sent)
      && data.sent >= 0
    ) {
      sent = data.sent;
    }
    if (isStringArray(data.sentStepIds)) {
      sentStepIds = [...data.sentStepIds];
    }
  }
  if (!prompts || sent === undefined) {
    return undefined;
  }
  // info 前缀计数不得超过总步数（旧记录/异常载荷钳制，续跑时不越界）
  const boundedSent = Math.min(sent, prompts.length);
  return {
    prompts,
    sent: boundedSent,
    ...(sentStepIds ? { sentStepIds: sentStepIds.slice(0, boundedSent) } : {}),
  };
}

/**
 * 回放分支内模型提及授权（入参为分支正序 entry 序列，buildBranch 产出）：
 * 仅收载荷合法条目，agent 与 selector 均取首次出现；历史会话无此类条目时回放为空
 */
export function readModelMentions(entries: readonly SessionEntry[]): ModelMention[] {
  const mentions: ModelMention[] = [];
  const agents = new Set<string>();
  const selectors = new Set<string>();
  for (const entry of entries) {
    if (entry.kind !== 'model_mention') {
      continue;
    }
    if (
      !MODEL_MENTION_AGENT_RE.test(entry.agent)
      || typeof entry.selector !== 'string'
      || typeof entry.name !== 'string'
    ) {
      continue;
    }
    if (agents.has(entry.agent) || selectors.has(entry.selector)) {
      continue;
    }
    agents.add(entry.agent);
    selectors.add(entry.selector);
    mentions.push({ agent: entry.agent, selector: entry.selector, name: entry.name });
  }
  return mentions;
}

// info entry 是否为合法判别联合成员（形状守卫；读盘容错用）
/**
 * 旧格式会话 entry 迁移（type 别名 + ISO 时间戳）
 *
 * @param value 原始 entry
 * @returns 迁移后的 entry；仍不合法返回 null
 */
export function migrateLegacySessionEntry(value: unknown): SessionEntry | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const record: Record<string, unknown> = { ...(value as Record<string, unknown>) };
  if (typeof record.kind !== 'string' && typeof record.type === 'string') {
    record.kind = record.type;
  }
  if (typeof record.timestamp === 'string') {
    const parsed = Date.parse(record.timestamp);
    if (Number.isFinite(parsed)) {
      record.timestamp = parsed;
    }
  }
  return isSessionEntry(record) ? record : null;
}

// info 按 kind 分派最小载荷校验（仅校验任务点名的必需字段；未知 kind 前向兼容放行）
function hasValidEntryPayload(entry: SessionEntryBase): boolean {
  if (entry.kind === 'message' || entry.kind === 'custom_message') {
    return typeof entry.role === 'string' && typeof entry.content === 'string';
  }
  if (entry.kind === 'compaction') {
    return typeof entry.summary === 'string' && typeof entry.firstKeptEntryId === 'string';
  }
  if (entry.kind === 'branch_summary') {
    // info 根分叉（parentId null）合法：生成端恒写入 parentId 键，键缺失即载荷残缺
    return 'parentId' in entry && (typeof entry.parentId === 'string' || entry.parentId === null)
      && typeof entry.summary === 'string';
  }
  if (entry.kind === 'model_mention') {
    return (
      typeof entry.agent === 'string'
      && MODEL_MENTION_AGENT_RE.test(entry.agent)
      && typeof entry.selector === 'string'
      && typeof entry.name === 'string'
    );
  }
  // info reset_boundary 等其余 kind 无额外载荷要求
  return true;
}

// info entry 是否为合法判别联合成员（基础字段 + 按 kind 分派的最小载荷校验；读盘容错用）
export function isSessionEntry(value: unknown): value is SessionEntry {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const shaped = value as Partial<SessionEntryBase>;
  if (
    typeof shaped.id !== 'string'
    || typeof shaped.timestamp !== 'number'
    || typeof shaped.kind !== 'string'
  ) {
    return false;
  }
  return hasValidEntryPayload(shaped as SessionEntryBase);
}
