// info 语音讨论会话契约类型（讨论深度 / 状态机 / Rail / Brief / SSE 事件域：discussion）
// info 主进程与渲染层共用本文件，避免两侧形状漂移

/** 讨论深度 */
export type DiscussionDepth = 1 | 2 | 3;

/** 讨论状态机阶段 */
export type DiscussionPhase =
  | 'idle'
  | 'listening'
  | 'finalizing'
  | 'agent-speaking'
  | 'converging'
  | 'brief-ready'
  | 'closed';

/** 发言者标识（主持人模式下标注该条消息来自哪位专家/主持人） */
export interface DiscussionSpeaker {
  /** 发言者 id（builtinTeamCatalog 角色 id，主持人为固定 moderator） */
  id: string;
  /** 发言者展示名 */
  name: string;
  /** 发言者角色类型（专家角色 type 或 moderator） */
  roleType: string;
}

/** 主持人本轮角色状态（状态条逐个角色展示） */
export type ModeratorParticipantStatus =
  | 'analyzing'
  | 'thinking'
  | 'speaking'
  | 'done'
  | 'skipped'
  | 'failed';

/** 主持人本轮角色状态项（主持人固定第一项，后续为本轮点名专家） */
export interface ModeratorParticipant {
  /** 角色 */
  speaker: DiscussionSpeaker;
  /** 当前状态 */
  status: ModeratorParticipantStatus;
}

/** 讨论会话消息 */
export interface DiscussionMessage {
  /** 消息 id */
  id: string;
  /** 角色 */
  role: 'user' | 'assistant';
  /** 类型：文本 / 附件 */
  kind: 'text' | 'file';
  /** 文本（file 时为文件名） */
  text: string;
  /** 创建时间戳（毫秒；检查点逐字稿标题输出 ISO 时间，旧消息缺失时省略） */
  createdAt?: number;
  /** 附件内容 */
  attachment?: { name: string; content: string };
  /** AI 消息已播到的句子边界（打断记录） */
  spokenUntilSentence?: number;
  /** 被打断残句标记（不进 LLM 上下文） */
  discarded?: boolean;
  /** 发言者（主持人模式下的专家/主持人标注；普通模式省略） */
  speaker?: DiscussionSpeaker;
}

/** Rail 状态（主进程 LLM 回合末提取） */
export interface DiscussionRail {
  /** 当前工作焦点 */
  focus: string;
  /** 根问题（未锁定时为'未锁定'） */
  rootQuestion: string;
  /** 用户已明确（决定/否定项/非目标/评价标准） */
  you: string;
  /** 当前理解（候选方案与证据） */
  understanding: string;
  /** 建议与下一步 */
  advice: string;
  /** 落盘状态 */
  persisted: boolean;
}

/** 根问题未锁定哨兵值（主进程默认 Rail / 变更检测判定与渲染层 RailBar 展示共用） */
export const UNLOCKED_ROOT_QUESTION = '未锁定';

/** Pending 根问题变更 */
export interface PendingFrameChange {
  /** 变更 id */
  id: string;
  /** 旧根问题 */
  oldQuestion: string;
  /** 新根问题 */
  newQuestion: string;
  /** 状态 */
  status: 'pending' | 'accepted' | 'rejected';
}

/** Design Brief（收敛产物） */
export interface DesignBrief {
  /** 会话 id */
  sessionId: string;
  /** 8 节完整 Markdown */
  markdown: string;
  /** 根问题 */
  rootQuestion: string;
  /** 根问题变更次数 */
  changeCount: number;
  /** 是否已注入 */
  injected: boolean;
  /** 检查点路径 */
  checkpointPath: string;
}

/** 渲染层会话快照（SSE 首帧全量） */
export interface DiscussionSnapshot {
  /** 会话 id */
  sessionId: string;
  /** 当前阶段 */
  phase: DiscussionPhase;
  /** 讨论深度 */
  depth: DiscussionDepth;
  /** 已过秒数 */
  elapsedSec: number;
  /** 消息历史 */
  messages: DiscussionMessage[];
  /** Rail 状态 */
  rail: DiscussionRail;
  /** Pending 变更（无则为 null） */
  pending: PendingFrameChange | null;
  /** 当前打断世代 */
  epoch: number;
  /** Brief（brief-ready 后） */
  brief: DesignBrief | null;
  /** 麦克风静音 */
  muted: boolean;
  /** 生效模型名（Rail 芯片只读展示） */
  modelLabel: string;
  /** 主持人模式开关（主持人模式开启时为 true；旧快照缺省视为 false） */
  moderatorOn: boolean;
  /** 发言即打断开关（默认 true；关闭后 VAD 不打断当前播报；旧快照缺省视为 true） */
  interruptOn: boolean;
  /** 本轮主持人/专家状态（旧快照缺省视为无） */
  moderatorRoster?: ModeratorParticipant[];
}

/** SSE 单通道事件 union（每个变体交叉可选 sessionId 归属字段，多窗口按会话过滤用） */
export type DiscussionEvent = (
  | { type: 'snapshot'; state: DiscussionSnapshot }
  | { type: 'state'; phase: DiscussionPhase; elapsedSec: number }
  | { type: 'asr-final'; segmentId: string; text: string }
  | { type: 'asr-error'; segmentId: string; message: string }
  | { type: 'llm-delta'; turnId: string; delta: string }
  | { type: 'tts-frame'; epoch: number; sentenceId: number; seq: number; final: boolean; audio: string; mime: string }
  | { type: 'tts-skip'; sentenceId: number }
  | { type: 'interrupted'; epoch: number }
  | { type: 'rail'; rail: DiscussionRail }
  | { type: 'pending-change'; change: PendingFrameChange }
  | { type: 'message'; message: DiscussionMessage }
  | { type: 'brief-ready'; brief: DesignBrief }
  | { type: 'agent-working'; toolName: string; speaker?: DiscussionSpeaker }
  | { type: 'moderator-roster'; participants: ModeratorParticipant[] }
  | { type: 'moderator-fallback'; message: string }
  | { type: 'error'; code: string; message: string }
) & {
  /** 事件归属会话 id（主进程广播时注入；缺省为无归属，订阅端不过滤） */
  sessionId?: string;
};

/** SSE 事件的合法 type 字面量集合 */
const DISCUSSION_EVENT_TYPES: readonly string[] = [
  'snapshot',
  'state',
  'asr-final',
  'asr-error',
  'llm-delta',
  'tts-frame',
  'tts-skip',
  'interrupted',
  'rail',
  'pending-change',
  'message',
  'brief-ready',
  'agent-working',
  'moderator-roster',
  'moderator-fallback',
  'error',
];

/** 判断未知值是否为指定 type 的事件（渲染层 SSE 解析守卫） */
export function isDiscussionEvent(raw: unknown): raw is DiscussionEvent {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return false;
  }
  const type = (raw as { type?: unknown }).type;
  return typeof type === 'string' && DISCUSSION_EVENT_TYPES.includes(type);
}
