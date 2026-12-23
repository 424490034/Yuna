/** LEGACY-v2: 旧 8 阶段团队编排器（不再被 chatRpc 派发）。仅剩旧 Team UI / 旧 RPC 引用，待随旧 UI 一起下线，勿再新增调用。 */
/**
 * ideTeamOrchestrator — IDE 团队多专家编排（完整 8 阶段状态机）
 *
 * 阶段契约采用渲染层 TeamSessionPhase（useTeamSession.ts）：
 *   researching → planning → preflight(可选) → proposing → executing
 *   → reviewing → synthesizing → delivering；任意阶段 → cancelled
 *
 * 事件推送：12 种 team_* 事件 + teamRoleScope 流式事件，形状严格一致
 * ipcTypes.ts（ChatStreamPayloadCore）与 applyTeamPayload 消费逻辑。
 * 专家执行：AI SDK streamText/generateText + buildIdeToolSet（与 ideChatService 同栈）。
 */
import { randomUUID } from 'node:crypto';
import {
  claimExpertTask,
  completeExpertTask,
  initExpertTeamBoard,
  type ExpertPlanTask,
  type ExpertTeamMember,
} from './expertTeamBridge';
import Store from 'electron-store';
import { generateText, streamText, stepCountIs, type ToolSet } from 'ai';
import { StoreStorageKey } from '../../../../consts';
import { aiLogger } from '../../../logger';
import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge';
import { createLanguageModel } from '../../core/modelFactory';
import {
  resolveIdeModelRuntimeConfig,
  pushIdeChatEvent,
  buildIdeToolSet,
  buildTeamInteractionContext,
  registerTeamGateObserver,
  costGateStore,
  resolveCostGateBudgets,
  resolveCostGatePricing,
} from '../chat/ideChatService';
import { clearLiveTurnSnapshot } from '../chat/liveTurnSnapshotStore';
import { formatMoney } from '../chat/costGateCore';
import { extractSubagentGateUsage } from '../chat/subAgentCostGateCore';
// info 只读形态设备传输补位（外移设备在专家/规划工具面保持可达）
import { ensureDeviceOnlyWriteTransport } from '../chat/ideXdevRuntimeCore';
import { emitObserve } from '../../core/strategy-events/strategyEventBus';
import { STRATEGY_OBSERVE_ERROR_CLASSIFIED } from '../../core/strategy-events/eventTypes';
import { ensureFreshIdeProviderToken } from '../chat/providerTokenRefreshService';
import { getIdeYunaSettingsStore } from '../chat/ideYunaSettingsStore';
import { temperatureForIdeComposerMode } from '../chat/chatModeCore';
import { interpolatePromptVars, resolvePromptText, type PromptOverrideMap } from '../prompts/builtinPromptCatalog';
import {
  buildIdeThinkingApply,
  type IdeThinkingApply,
  type IdeThinkingLevel,
} from '../chat/thinkingProviderOptionsCore';
import {
  canTransitionPhase,
  computeReadyTasks,
  diffRevisionTasks,
  syncBlockedStatus,
  topoSortTasks,
  type TeamCoreTask,
  type TeamPhase,
  type RevisionCandidateTask,
} from './teamCore';
import { isSimpleGoal } from './simpleGoalCore';
import { waitBeforeModelCall } from '../../core/pause/pauseBoundary';
import { isDiscussIntentGoal } from './discussIntentCore';
import { rankReadyTasks } from './teamSchedulerCore';
import { extractRevisionFeedback, parseReviewVerdict } from './teamReviewCore';
import {
  teamExpertAffinityRole,
  teamLeadAffinityRole,
  teamPeerAffinityRole,
  teamReviewAffinityRole,
} from './teamAffinityCore';
import { extractNarrative, normalizeAgentSummary } from './teamNarrativeCore';
import { buildSpecialistToolNames } from './teamToolPoolCore';
import { extractStepUsage } from '../../core/usageObserver';
import { adaptChatStream } from '../../core/chatStreamAdapter';
import { recordUsageEvent } from '../chat/usageStatsService';
import {
  resolveStreamTimeoutConfig,
  withLlmTransportRetry,
} from '../../core/llmTransportCore';
import {
  waitPlanQuestion,
  waitUserInput,
} from '../chat/agentInteractionCore';
import {
  ASK_NO_NAMED_CONTROLS_ERROR,
  ASK_TOOL_DESCRIPTION,
  askInputSchema,
  formatAskResult,
  type AskToolInput,
} from '../chat/askToolSchema';
import { resolveAskFormMedia } from '../chat/askFormMedia';
import { readAskSettings } from '../chat/askSettings';
import { parseAskForm } from '../../../../../shared/ide/askForm/parse';
import { normalizePlanQuestionArgs } from '../chat/planDraftCore';
import {
  buildEscalateAnswerPrompt,
  buildPeerAnswerPrompt,
  formatPeerAnswer,
  normalizePeerRequestArgs,
  type PeerCompletionFn,
} from './teamPeerCore';
import { tool as aiTool } from 'ai';
import { z } from 'zod';

/** 团队专家配置（渲染层 TeamExpertConfig 同构） */
export interface IdeTeamExpert {
  /** 专家 id */
  id: string;
  /** 专家名 */
  name: string;
  /** 角色类型 */
  roleType: 'team_lead' | 'frontend' | 'backend' | 'qa' | 'reviewer' | 'custom';
  /** 分派键 */
  assignmentKey?: string;
  /** 专家 system prompt */
  systemPrompt: string;
  /** 专家简介（花名册与讨论降级视角判定素材；渲染层提供） */
  summary?: string;
  /** 首选模型（缺省回退全局模型 → 会话模型） */
  preferredModelId?: string;
  /** 是否启用 */
  enabled?: boolean;
  /** 工具白名单（缺省/空 = 全量工具） */
  allowedTools?: string[];
}

/** 团队设置（渲染层 TeamSettings 的编排必需子集） */
export interface IdeTeamSettings {
  /** 启用专家列表 */
  experts?: IdeTeamExpert[];
  /** 团队全局模型（builtinGlobalModelId；缺省回退会话模型） */
  builtinGlobalModelId?: string;
  /** 计划审批门控（缺省/true = 需审批；显式 false 才免审批） */
  requirePlanApproval?: boolean;
  /** 执行前预检 */
  enablePreflightReview?: boolean;
  /** 计划评审专家 */
  planReviewer?: IdeTeamExpert | null;
  /** 交付评审专家 */
  deliveryReviewer?: IdeTeamExpert | null;
  /** 简单目标短路（明显单轮请求由 lead 直答，跳过拆分审批全流程） */
  enableSimpleGoalShortCircuit?: boolean;
  /** 执行阶段任务调度策略（缺省 dependency-first 依赖优先） */
  taskSchedulingStrategy?: 'fifo' | 'round-robin' | 'least-busy' | 'dependency-first' | 'capability-match';
  /** 执行阶段单批并发专家数上限（缺省 3） */
  maxParallelExperts?: number;
}

/** 团队会话持久化记录（electron-store） */
export interface IdeTeamSessionRecord {
  /** 关联聊天线程 id */
  threadId: string;
  /** 本轮用户消息 id（历史时间线按轮次锚定混排） */
  userMessageId?: string;
  /** 本轮 assistant 终态消息 id（历史时间线锚定与去重） */
  assistantMessageId?: string;
  /** 当前阶段 */
  phase: TeamPhase;
  /** 任务列表 */
  tasks: TeamCoreTask[];
  /** 用户原始请求 */
  originalUserRequest: string;
  /** 澄清后用户请求（澄清答案并入；规划澄清后专家 packet 的 userRequest 数据源） */
  clarifiedUserRequest?: string;
  /** 线程对话历史文本块（规划/重规划上下文；调用方渲染后传入） */
  threadHistoryText?: string;
  /** 用户本轮选中的知识库 id（渲染为知识库上下文段注入专家/规划 packet） */
  knowledgeBaseIds?: number[];
  /** 预检结论（提案载荷附带；纯 discuss 计划跳过预检时无值） */
  preflightVerdict?: 'ok' | 'needs_clarification';
  /** 预检摘要（提案载荷附带） */
  preflightSummary?: string;
  /** 计划摘要 */
  planSummary: string;
  /** lead 叙事消息（plan/done 时更新；恢复链路重建详情用） */
  leaderMessage: string;
  /** 交付评审摘要 */
  reviewSummary: string;
  /** 交付评审结论 */
  reviewVerdict: 'approved' | 'revision_needed' | null;
  /** lead 最终综合总结 */
  finalSummary: string;
  /** 审批提案 id（挂起时有值） */
  pendingProposalId: string | null;
  /** 时间线落库条目（plan 提案/修订/任务卡事件点写入；恢复后渲染层重建时间线） */
  timeline?: TeamTimelineRecordEntry[];
  /** 已用修订轮次 */
  revisions: number;
  /** 开始时间 */
  startedAt: number;
  /** 更新时间 */
  updatedAt: number;
}

/** 时间线落库条目（渲染层 TeamTimelineEntry 的主进程持久化形态） */
export interface TeamTimelineRecordEntry {
  id: string;
  kind: 'plan_proposal' | 'plan_revision' | 'task_card';
  proposalId?: string;
  revisionId?: string;
  taskId?: string;
}

/** 审批挂起 resolver */
interface PendingApproval {
  threadId: string;
  proposalId: string;
  resolve: (approved: boolean, feedbackText: string | undefined) => void;
}

/** 审批决定（挂起 Promise 的 resolve 值） */
interface ApprovalDecision {
  approved: boolean;
  feedbackText?: string;
  /** 中止标记：abort 触发的 not-approved（上层据此终止状态机，不再走修订续命） */
  aborted?: boolean;
}

/** 专家升级载荷（reason/proposedChange/blockingEvidence 三字段） */
interface TeamEscalation {
  /** 升级原因（当前任务为何无法安全继续） */
  reason: string;
  /** 建议规划器采纳的调整方案 */
  proposedChange: string;
  /** 阻塞证据（文件路径/缺失符号/冲突输出等） */
  blockingEvidence: string[];
}

/** 升级记录（含来源任务上下文，驱动重规划注入） */
interface TeamEscalationRecord {
  /** 升级任务 id（当批边界重规划失败时定位任务标 revision） */
  taskId: string;
  /** 上报专家展示名 */
  expertName: string;
  /** 上报专家角色 */
  roleType: string;
  /** 升级时的任务描述 */
  taskDescription: string;
  /** 结构化升级载荷 */
  escalation: TeamEscalation;
}

/** 团队会话运行时上下文（内存态） */
interface TeamRuntimeContext {
  /** 宿主窗口 id */
  yunaWinId: string;
  /** 流序号透传 */
  streamNonce?: number;
  /** 工作区根 */
  workspaceRoot?: string;
  /** 多根工作区参考项目根（只读白名单 + glob/grep 候选扩展；与单 agent 链路一致） */
  referenceRoots?: string[];
  /** 多根工作区可写额外根（参考项目根按 referencesEditable 门禁；写工具白名单扩展） */
  writableExtraRoots?: string[];
  /** 会话模型 id（专家模型兜底） */
  sessionModelId?: string;
  /** 团队设置 */
  settings: IdeTeamSettings;
  /** 中止控制器 */
  controller: AbortController;
  /** 持久化记录 */
  record: IdeTeamSessionRecord;
  /** 轮次收尾回调（assistant 消息落库 + done 事件，由 chatRpc 注入） */
  onFinish: (finalText: string) => void;
  /** 专家升级记录（escalate_to_lead 触发；评审前驱动重规划闭环） */
  escalations: TeamEscalationRecord[];
  /** escalation 重规划剩余预算（独立预算，不与审批修订轮次共享） */
  escalationReplanBudget: number;
  /** 评审重规划剩余预算（独立预算，不与审批修订轮次共享） */
  reviewReplanBudget: number;
  /** 团队门持久化观察者注销函数（SP-1；会话终态调用） */
  unregisterTeamGates?: () => void;
  /** 团队任务板（IDE 侧 Team Core 权威）的团队命名空间与任务映射 */
  board?: { teamId: string; byTaskId: Record<string, { taskId: string; revision: number }> };
}

/** 团队会话存储（electron-store 单键） */
const teamStore = new Store<Record<string, unknown>>({
  name: 'ide-yuna-team',
});

/** 存储快照形状（每线程按轮次保存，兼容旧版单条记录） */
interface TeamStoreSnapshot {
  sessions: Record<string, IdeTeamSessionRecord[]>;
}

/** 归一化线程记录：旧版单条对象迁移为单元素数组，脏数据丢弃 */
function normalizeThreadRecords(value: unknown): IdeTeamSessionRecord[] {
  const list = Array.isArray(value) ? value : value && typeof value === 'object' ? [value] : [];
  return list.filter(
    (item): item is IdeTeamSessionRecord =>
      Boolean(item) && typeof item === 'object' && typeof (item as IdeTeamSessionRecord).threadId === 'string',
  );
}

/** 本轮记录定位键：优先用户消息 id，其次 assistant 消息 id，最后回退最近一轮 */
function findRecordIndex(records: IdeTeamSessionRecord[], record: IdeTeamSessionRecord): number {
  if (record.userMessageId) {
    const index = records.findIndex((item) => item.userMessageId === record.userMessageId);
    if (index >= 0) {
      return index;
    }
  }
  if (record.assistantMessageId) {
    const index = records.findIndex((item) => item.assistantMessageId === record.assistantMessageId);
    if (index >= 0) {
      return index;
    }
  }
  return records.length - 1;
}

/** 读取快照（缺省兜底 + 旧数据迁移） */
function readTeamSnapshot(): TeamStoreSnapshot {
  const raw = teamStore.get(StoreStorageKey.IdeYunaTeamStore) as
    | { sessions?: Record<string, unknown> }
    | undefined;
  const sessions: Record<string, IdeTeamSessionRecord[]> = {};
  for (const [threadId, value] of Object.entries(raw?.sessions ?? {})) {
    const records = normalizeThreadRecords(value);
    if (records.length > 0) {
      sessions[threadId] = records;
    }
  }
  return { sessions };
}

/** 写入快照 */
function writeTeamSnapshot(snapshot: TeamStoreSnapshot): void {
  teamStore.set(
    StoreStorageKey.IdeYunaTeamStore,
    snapshot as unknown as Record<string, unknown>,
  );
}

/** 持久化会话记录（同一轮更新，新轮追加；刷新 updatedAt） */
function persistRecord(record: IdeTeamSessionRecord): void {
  const snapshot = readTeamSnapshot();
  record.updatedAt = Date.now();
  const records = snapshot.sessions[record.threadId] ?? [];
  const index = findRecordIndex(records, record);
  if (index >= 0) {
    records[index] = record;
  } else {
    records.push(record);
  }
  snapshot.sessions[record.threadId] = records;
  writeTeamSnapshot(snapshot);
}

/** 回填本轮 assistant 终态消息 id（历史时间线锚定用） */
export function markTeamTurnAssistantMessage(
  threadId: string,
  userMessageId: string | undefined,
  assistantMessageId: string,
): void {
  if (!threadId || !assistantMessageId) {
    return;
  }
  const snapshot = readTeamSnapshot();
  const records = snapshot.sessions[threadId] ?? [];
  const matched = userMessageId
    ? records.filter((item) => item.userMessageId === userMessageId)
    : [];
  const pool = matched.length > 0 ? matched : records;
  const record = pool[pool.length - 1];
  if (!record || record.assistantMessageId === assistantMessageId) {
    return;
  }
  record.assistantMessageId = assistantMessageId;
  record.updatedAt = Date.now();
  writeTeamSnapshot(snapshot);
}

/** 清空团队会话存储与运行态（IDE 数据目录重置用） */
export function clearIdeTeamStore(): void {
  for (const threadId of [...runtimeSessions.keys()]) {
    abortTeamSessionIfRunning(threadId);
  }
  runtimeSessions.clear();
  pendingApprovals.clear();
  teamStore.delete(StoreStorageKey.IdeYunaTeamStore);
}

/** 删除单线程团队持久化记录（线程删除联动；运行中会话先取消） */
export function removeIdeTeamSessionRecord(threadId: string): void {
  if (!threadId) {
    return;
  }
  abortTeamSessionIfRunning(threadId);
  const snapshot = readTeamSnapshot();
  if (!snapshot.sessions[threadId]) {
    return;
  }
  delete snapshot.sessions[threadId];
  writeTeamSnapshot(snapshot);
}

/** 运行时会话表（threadId → 上下文） */
const runtimeSessions = new Map<string, TeamRuntimeContext>();

/** 审批挂起表（proposalId → resolver） */
const pendingApprovals = new Map<string, PendingApproval>();

/** 修订轮次上限 */
const MAX_REVISION_ROUNDS = 3;

/** 独立重规划预算（escalation/评审各 2 次） */
const TEAM_REPLAN_BUDGET = 2;

/** 非流式 completion 请求超时（防挂起阻塞团队状态机） */
const COMPLETION_TIMEOUT_MS = 600_000;

/** 专家执行最大工具步数（默认值；设置域 maxToolRounds 可覆盖） */
const EXPERT_MAX_STEPS = 25;

// info agent 设置域快照存储（专家步数预算读取源；与渲染层设置同文件）
// info 进程级单例：与 settingsRpc/审批门共享实例，设置写入即时生效
const agentSettingsStore = getIdeYunaSettingsStore();

/** 读取 agent 设置域快照（历史键回退与 ideChatService 同语义） */
function readAgentSettingsSnapshot(): Record<string, unknown> {
  const snapshot = agentSettingsStore.get(
    StoreStorageKey.IdeYunaSettingsStore,
  ) as Record<string, unknown> | undefined;
  if (!snapshot || typeof snapshot !== 'object') {
    return {};
  }
  const agent = snapshot.agent;
  if (agent && typeof agent === 'object' && !Array.isArray(agent)) {
    return agent as Record<string, unknown>;
  }
  const legacy = snapshot.agentCustomization;
  if (legacy && typeof legacy === 'object' && !Array.isArray(legacy)) {
    return legacy as Record<string, unknown>;
  }
  return {};
}

/**
 * 解析专家工具步数预算：设置域 maxToolRounds > 默认 25
 * 采用「宽预算 + 自然收束」语义（设置域 maxToolRounds 可覆盖，默认 25）；预算内未完成由收尾调用兜底
 */
function resolveExpertMaxSteps(): number {
  const raw = readAgentSettingsSnapshot().maxToolRounds;
  if (
    raw === 0 ||
    raw === 'unlimited' ||
    raw === 'off' ||
    (typeof raw === 'string' &&
      ['0', 'unlimited', 'off'].includes(raw.trim().toLowerCase()))
  ) {
    return Number.POSITIVE_INFINITY;
  }
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : EXPERT_MAX_STEPS;
}

// info 任务包单段文本截断上限
const TEAM_PACKET_TEXT_LIMIT = 4000;
// info 依赖 handoff / 任务输出截断上限
const TEAM_HANDOFF_TEXT_LIMIT = 2200;

/** 任务包文本截断（空回退占位、超长尾部标注） */
function clampTeamPacketText(
  text: string | undefined,
  maxChars = TEAM_PACKET_TEXT_LIMIT,
): string {
  const normalized = String(text ?? '').trim();
  if (!normalized) {
    return '(none)';
  }
  if (normalized.length <= maxChars) {
    return normalized;
  }
  return `${normalized.slice(0, Math.max(0, maxChars - 32)).trimEnd()}\n\n[truncated for team context]`;
}

/**
 * 构建已选知识库上下文段（团队 packet 注入）
 *
 * 供 lead 与专家直接按 ID 调 kb__search，无需先 kb__list 反查；
 * 单库查询失败或全部查不到时零注入。
 * @param knowledgeBaseIds 用户本轮选中的知识库 id 列表
 */
async function buildTeamKnowledgeBaseSection(
  knowledgeBaseIds: number[] | undefined,
): Promise<string> {
  if (!knowledgeBaseIds || knowledgeBaseIds.length === 0) {
    return '';
  }
  const lines: string[] = [];
  for (const id of knowledgeBaseIds) {
    try {
      const base = await AIKnowledgeStore.getKnowledgeDetail(id);
      if (base) {
        const desc = base.description?.trim();
        lines.push(`- ${base.name}（ID: ${id}${desc ? `，${desc}` : ''}）`);
      }
    } catch {
      // info 单个知识库查询失败不影响整体
    }
  }
  if (lines.length === 0) {
    return '';
  }
  return (
    `【已选知识库】\n${lines.join('\n')}\n` +
    '需要这些知识库的资料时，直接用上述 ID 调用 kb__search 做语义检索；' +
    '拿到 itemId 后用 kb__read 分页读取正文。\n\n'
  );
}

/** 依赖 handoff 段：被依赖任务的输出作为权威输入 */
function buildDependencyHandoffSection(
  task: TeamCoreTask,
  tasksById: Map<string, TeamCoreTask>,
): string {
  const items = task.dependencies
    .map((depId) => tasksById.get(depId))
    .filter((depTask): depTask is TeamCoreTask => Boolean(depTask))
    .map((depTask) =>
      [
        `### ${depTask.expertName} (${depTask.roleType})`,
        `Status: ${depTask.status}`,
        `Task: ${depTask.description}`,
        'Output:',
        clampTeamPacketText(depTask.result, TEAM_HANDOFF_TEXT_LIMIT),
      ].join('\n'),
    );
  return items.length > 0 ? items.join('\n\n') : 'None.';
}

/** 全计划分解段（当前任务标注 ←YOU，依赖关系展开） */
function buildFullPlanBreakdown(
  task: TeamCoreTask,
  allTasks: TeamCoreTask[],
): string {
  if (allTasks.length === 0) {
    return '(no other specialists assigned)';
  }
  return allTasks
    .map((other, index) => {
      const marker = other.id === task.id ? ' ← YOU' : '';
      const deps = other.dependencies?.length
        ? ` (depends on: ${other.dependencies
            .map(
              (depId) =>
                allTasks.find((c) => c.id === depId)?.expertName ?? depId,
            )
            .join(', ')})`
        : '';
      return `${index + 1}. ${other.expertName} (${other.roleType})${marker}${deps}\n   ${other.description}`;
    })
    .join('\n');
}

/** lead 计划解析结果（宽松形状） */
interface LeadPlanJson {
  summary?: string;
  /** 模式标记：answer=直答；clarify=需向用户澄清（三态决策语义） */
  mode?: string;
  /** 直答内容（mode=answer 时的交付文本） */
  text?: string;
  answer?: string;
  tasks?: Array<{
    expertId?: string;
    expertName?: string;
    roleType?: string;
    task?: string;
    description?: string;
    kind?: string;
    dependencies?: string[];
    acceptanceCriteria?: string[];
  }>;
}

/** 生成任务 id（rev<轮次>-t<序号>） */
function makeTaskId(revision: number, seq: number): string {
  return `rev${revision}-t${seq}`;
}

/** 生成提案 id */
function makeProposalId(): string {
  return `prop-${randomUUID().slice(0, 8)}`;
}

/** 生成修订 id */
function makeRevisionId(): string {
  return `rev-${randomUUID().slice(0, 8)}`;
}

/** 角色类型宽松解析（未知回退 custom） */
function toRoleType(raw: unknown): TeamCoreTask['roleType'] {
  const value = String(raw ?? '').trim();
  const valid: TeamCoreTask['roleType'][] = [
    'team_lead',
    'frontend',
    'backend',
    'qa',
    'reviewer',
    'custom',
  ];
  return valid.includes(value as TeamCoreTask['roleType'])
    ? (value as TeamCoreTask['roleType'])
    : 'custom';
}

/** 从 lead 输出提取 JSON 计划（宽松截取首尾大括号 + 任务条目必填校验） */
function parseLeadPlan(raw: string): LeadPlanJson | null {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) {
    return null;
  }
  let parsed: LeadPlanJson;
  try {
    parsed = JSON.parse(raw.slice(start, end + 1)) as LeadPlanJson;
  } catch {
    return null;
  }
  // info 任务条目必填校验（决策工具 schema 相同约束）：缺任务描述或承接专家的条目整条丢弃，
  // info 防脏计划静默流入调度；全部非法且非直答/澄清模式时视为解析失败走重试
  if (Array.isArray(parsed.tasks)) {
    const validTasks = (parsed.tasks ?? []).filter((t) => {
      const taskText = String(t?.task ?? t?.description ?? '').trim();
      const expertRef =
        String(t?.expertId ?? '').trim() || String(t?.expertName ?? '').trim();
      return taskText !== '' && expertRef !== '';
    });
    if (validTasks.length === 0 && !parsed.mode) {
      return null;
    }
    return { ...parsed, tasks: validTasks };
  }
  return parsed;
}

/** lead 直答出口提取：mode=answer 且文本非空时返回交付文本，否则 null */
function leadAnswerText(plan: LeadPlanJson | null): string | null {
  if (!plan || String(plan.mode ?? '').trim().toLowerCase() !== 'answer') {
    return null;
  }
  const text = String(plan.text ?? plan.answer ?? '').trim();
  return text || null;
}

/**
 * 推送 team 事件到宿主窗口（threadId/streamNonce 自动补齐）
 */
function pushTeamEvent(ctx: TeamRuntimeContext, payload: Record<string, unknown>): void {
  pushIdeChatEvent(ctx.yunaWinId, {
    threadId: ctx.record.threadId,
    ...(ctx.streamNonce !== undefined ? { streamNonce: ctx.streamNonce } : {}),
    ...payload,
  });
}

/**
 * 阶段切换（状态机转移守卫 + 落库 + team_phase 推送）
 */
function transitionPhase(ctx: TeamRuntimeContext, next: TeamPhase): void {
  if (!canTransitionPhase(ctx.record.phase, next)) {
    aiLogger.warn(`[ide-team] 非法阶段转移已拦截: ${ctx.record.phase} → ${next}`);
    return;
  }
  ctx.record.phase = next;
  persistRecord(ctx.record);
  pushTeamEvent(ctx, { type: 'team_phase', phase: next });
}

/**
 */
function buildRoleScope(
  expert: IdeTeamExpert,
  taskId: string,
  roleKind: 'specialist' | 'reviewer' | 'lead',
): Record<string, unknown> {
  return {
    teamTaskId: taskId,
    teamExpertId: expert.id,
    teamRoleKind: roleKind,
    teamExpertName: expert.name,
    teamRoleType: expert.roleType,
  };
}

/** 团队目录文本取值（覆盖优先；目录缺失回退 fallback；缺参保留占位可观测） */
function teamPromptText(key: string, fallback: string, vars?: Record<string, string>): string {
  // info 惰性 require：promptCatalogStore 携带 electron 主进程启动链，静态引入会拖垮纯 Node 测试环境
  let overrides: PromptOverrideMap = {};
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { readPromptOverridesSafe } = require('../prompts/promptCatalogStore') as {
      readPromptOverridesSafe: () => PromptOverrideMap;
    };
    overrides = readPromptOverridesSafe();
  } catch {
    overrides = {};
  }
  const resolved = resolvePromptText(key, overrides);
  const raw = resolved?.text ?? fallback;
  return vars ? interpolatePromptVars(raw, vars) : raw;
}

/** 专家 system prompt（团队协作语境 + 角色职责注入；框架文本目录覆盖优先） */
function buildExpertSystemPrompt(expert: IdeTeamExpert): string {
  const frame = teamPromptText(
    'team.expert.systemFrame',
    `你是 IDE 团队中的专家「${expert.name}」（角色：${expert.roleType}）。\n` +
      '与团队其他专家协作完成任务，输出聚焦、务实；全部叙述使用与用户请求一致的语言（默认中文），技术名词/标识符/命令保持原文。\n' +
      '需要工作区信息时可调用工具检索；不要重复执行其他专家已完成的工作。',
    { expertName: expert.name, roleType: expert.roleType },
  );
  return [frame, expert.systemPrompt]
    .filter((s) => s.trim().length > 0)
    .join('\n');
}

/** 解析专家实际使用的模型 id（preferred → global → session） */
function resolveExpertModelId(
  ctx: TeamRuntimeContext,
  expert: IdeTeamExpert,
): string | undefined {
  return expert.preferredModelId || ctx.settings.builtinGlobalModelId || ctx.sessionModelId;
}

/**
 * 构造团队模型调用的 thinking 参数汇总（与主对话 ideChatService 同语义）：
 * providerOptions + Anthropic 联动约束（开启思考时温度强制 1、输出上限抬到 budget 之上，
 * 官方 API 校验 budget_tokens < max_tokens 且与采样温度互斥——团队 4 处调用点统一接入防遗漏）
 */
function thinkingOptionsForResolution(resolution: {
  ok: true;
  config: { apiProtocol: 'openai-completions' | 'openai-responses' | 'anthropic-messages' | 'google-gemini'; modelId: string };
  maxOutputTokens?: number;
  thinkingLevel: IdeThinkingLevel;
}): IdeThinkingApply {
  return buildIdeThinkingApply(
    resolution.thinkingLevel,
    resolution.config.apiProtocol,
    resolution.config.modelId,
    resolution.maxOutputTokens,
  );
}

/**
 * 讨论型降级任务模板（统一文案 + 空标准会让专家视角无从分化、评审无锚点）：
 * 按专家画像关键词（分派键/名称/简介/角色）划分五类视角，任务文案与验收标准按请求语言输出
 */
type DiscussFallbackAngle = 'design' | 'psychology' | 'marketing' | 'technical' | 'general';

/** 画像关键词视角判定：分派键/名称/简介/角色拼串后按领域词命中 */
function classifyDiscussFallbackAngle(
  expert: Pick<IdeTeamExpert, 'assignmentKey' | 'name' | 'summary' | 'roleType'>,
): DiscussFallbackAngle {
  const haystack = [expert.assignmentKey, expert.name, expert.summary, expert.roleType]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  if (/game|design|designer|玩法|机制|策划|product|ux|interaction|creative/.test(haystack)) {
    return 'design';
  }
  if (/psych|behavior|research|mind|emotion|心理|行为|认知/.test(haystack)) {
    return 'psychology';
  }
  if (/market|growth|content|brand|social|viral|xiaohongshu|douyin|传播|营销|增长|社交|内容/.test(haystack)) {
    return 'marketing';
  }
  if (/frontend|backend|qa|engineer|developer|test|risk|可靠|技术|工程|测试/.test(haystack)) {
    return 'technical';
  }
  return 'general';
}

/** 按视角生成讨论降级任务（任务描述 + 验收标准；hasCjk 决定语言） */
function buildDiscussFallbackTask(
  expert: Pick<IdeTeamExpert, 'assignmentKey' | 'name' | 'summary' | 'roleType'>,
  hasCjk: boolean,
): { task: string; acceptanceCriteria: string[] } {
  const angle = classifyDiscussFallbackAngle(expert);
  if (hasCjk) {
    if (angle === 'design') {
      return {
        task: '从核心机制与体验设计角度，提出 3 个最容易形成话题传播的方向，并比较优缺点。（只读讨论，不修改文件）',
        acceptanceCriteria: [
          '至少提出 3 个具体方向或机制',
          '说明每个方向为什么容易引发讨论、分享或吐槽',
          '比较主要优缺点与风险',
        ],
      };
    }
    if (angle === 'psychology') {
      return {
        task: '从用户心理、情绪触发与行为动机角度，分析什么样的设计最容易驱动分享、复玩和社交扩散。（只读讨论，不修改文件）',
        acceptanceCriteria: [
          '总结至少 3 种有效的心理或情绪触发机制',
          '解释这些机制为什么会促发讨论、分享或复玩',
          '指出潜在反噬风险或用户厌恶点',
        ],
      };
    }
    if (angle === 'marketing') {
      return {
        task: '从传播裂变、社交平台话题与内容包装角度，提出最容易形成扩散的传播钩子与玩法包装方式。（只读讨论，不修改文件）',
        acceptanceCriteria: [
          '提出至少 5 个可传播的话题钩子或挑战方向',
          '说明这些钩子适合在哪类社交场景扩散',
          '指出最大的执行风险或平台限制',
        ],
      };
    }
    if (angle === 'technical') {
      return {
        task: '从可实现性、节奏控制、作弊风险与长期新鲜感角度，指出哪些思路更稳妥，哪些坑需要避免。（只读讨论，不修改文件）',
        acceptanceCriteria: [
          '指出最值得保留的 3 个方向或机制',
          '说明每个方向的主要实现或运营风险',
          '提醒最容易翻车的设计点',
        ],
      };
    }
    return {
      task: '从你的专业视角给出 3 个能够显著提升话题性的具体方向，并说明为什么值得优先考虑。（只读讨论，不修改文件）',
      acceptanceCriteria: [
        '至少提出 3 个具体方向',
        '说明每个方向为何有传播或讨论潜力',
        '指出最大的风险或副作用',
      ],
    };
  }
  if (angle === 'design') {
    return {
      task: 'From the mechanism and experience-design angle, propose 3 distinct directions that could naturally generate discussion and sharing, then compare the trade-offs. (Read-only discussion; do not modify files.)',
      acceptanceCriteria: [
        'Propose at least 3 concrete directions or mechanics',
        'Explain why each direction could trigger discussion or sharing',
        'Compare the main trade-offs and risks',
      ],
    };
  }
  if (angle === 'psychology') {
    return {
      task: 'From the user-psychology and emotional-trigger angle, analyze which designs are most likely to drive sharing, replay, and social spread. (Read-only discussion; do not modify files.)',
      acceptanceCriteria: [
        'Name at least 3 strong psychological or emotional triggers',
        'Explain why each trigger drives sharing or replay',
        'Call out backlash risks or fatigue risks',
      ],
    };
  }
  if (angle === 'marketing') {
    return {
      task: 'From the distribution, social-spread, and packaging angle, propose the strongest hooks or framing devices for organic discussion. (Read-only discussion; do not modify files.)',
      acceptanceCriteria: [
        'Propose at least 5 discussion hooks or challenge formats',
        'Explain where each hook spreads best',
        'Call out the main execution risk or platform constraint',
      ],
    };
  }
  if (angle === 'technical') {
    return {
      task: 'From the feasibility, pacing, anti-abuse, and longevity angle, identify which directions are safest to pursue and which traps to avoid. (Read-only discussion; do not modify files.)',
      acceptanceCriteria: [
        'Highlight 3 directions or mechanics worth keeping',
        'Explain the main execution or operational risk for each',
        'Flag the easiest ways the concept could fail',
      ],
    };
  }
  return {
    task: 'From your specialty, propose 3 concrete directions that could materially increase discussion value, and explain why they are worth prioritizing. (Read-only discussion; do not modify files.)',
    acceptanceCriteria: [
      'Propose at least 3 concrete directions',
      'Explain why each one has discussion or sharing potential',
      'Call out the biggest downside or risk',
    ],
  };
}

/** 团队轮成本闸收口：本轮用量按团队会话线程 id 归集并入累计器（预算未配置时零开销直通） */
function recordTeamCostGateTurn(input: {
  threadId: string;
  modelId: string;
  vendorId: string;
  usage: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number };
}): void {
  const budgets = resolveCostGateBudgets();
  if (!(budgets.sessionBudget > 0 || budgets.dailyBudget > 0)) {
    return;
  }
  const gateUsage = extractSubagentGateUsage({
    total: { inputTokens: input.usage.inputTokens, outputTokens: input.usage.outputTokens },
    cacheReadTokens: input.usage.cacheReadTokens,
    cacheWriteTokens: input.usage.cacheWriteTokens,
  });
  if (!gateUsage) {
    return;
  }
  const record = costGateStore.recordTurn({
    threadId: input.threadId,
    modelId: input.modelId,
    usage: gateUsage,
    ...resolveCostGatePricing(),
    nowMs: Date.now(),
  });
  // info 观测：团队轮入账发射（error_classified 复用 + action 区分 team，快照透出两档累计）
  emitObserve(
    STRATEGY_OBSERVE_ERROR_CLASSIFIED,
    {
      phase: 'cost-gate',
      action: 'team-record',
      retryable: false,
      truncated: false,
      transport: input.vendorId,
      cont: false,
      reason: `团队轮成本 ${formatMoney(record.turnCost, record.currency)}，会话累计 ${formatMoney(record.sessionSpent, record.currency)}，单日累计 ${formatMoney(record.dailySpent, record.currency)}`,
    },
    { threadId: input.threadId },
  );
}

/** 非流式 generateText 用量统计（事件级统计）：逐 step 累加落盘用量面板 + 成本闸收口 */
function recordTeamGenerateUsage(input: {
  res: { steps?: unknown[] };
  modelId: string;
  threadId: string;
  vendorId: string;
}): void {
  try {
    let inputTokens = 0;
    let outputTokens = 0;
    let cacheReadTokens = 0;
    let cacheWriteTokens = 0;
    let aiuNano: number | undefined;
    for (const step of input.res.steps ?? []) {
      const u = extractStepUsage(step as Parameters<typeof extractStepUsage>[0]);
      if (!u) continue;
      inputTokens += u.inputTokens;
      outputTokens += u.outputTokens;
      cacheReadTokens += u.cachedTokens;
      cacheWriteTokens += u.cachedWriteTokens;
      // info provider 上报 AI credits 时累加，缺省保持未知
      if (u.aiuNano !== undefined) {
        aiuNano = (aiuNano ?? 0) + u.aiuNano;
      }
    }
    if (inputTokens > 0 || outputTokens > 0) {
      recordUsageEvent({
        at: Date.now(),
        modelId: input.modelId,
        threadId: input.threadId,
        purpose: 'team',
        input: inputTokens,
        output: outputTokens,
        cacheRead: cacheReadTokens,
        cacheWrite: cacheWriteTokens,
        ...(aiuNano !== undefined ? { aiuNano } : {}),
        mode: 'team',
      });
      // info 成本闸收口：非流式调用已消耗 token 并入团队会话线程累计器（不遗漏）
      recordTeamCostGateTurn({
        threadId: input.threadId,
        modelId: input.modelId,
        vendorId: input.vendorId,
        usage: { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens },
      });
    }
  } catch {
    // info 中止等场景无用量可取，静默跳过
  }
}

/**
 * lead 规划期用户澄清回路（规划阶段澄清语义）：
 * lead 带只读工具 + ask_plan_question 规划；提问经 plan_question_request 挂起等渲染层 respond，
 * 回答注入消息流进入下一轮；最多 2 问，跳过/超限后按现有信息直接产出计划。
 * @returns 计划 JSON 文本（多轮上下文合并产出）；中止返回 null
 */
async function runLeadPlanningWithClarification(
  ctx: TeamRuntimeContext,
  lead: IdeTeamExpert,
  basePrompt: string,
  /** 致命失败回传（模型解析不可用等重试无法恢复的错误；调用方据此跳过重试走兜底） */
  failNote?: { fatalError?: string },
): Promise<string | null> {
  // info 重置回传（防御：上一轮致命失败后本轮成功时调用方不应误判）
  if (failNote) {
    failNote.fatalError = undefined;
  }
  const resolution = resolveIdeModelRuntimeConfig(
    resolveExpertModelId(ctx, lead),
    ctx.record.threadId,
    undefined,
    teamLeadAffinityRole(ctx.record.threadId),
  );
  if (!resolution.ok) {
    aiLogger.warn(`[ide-team] lead「${lead.name}」模型解析失败: ${resolution.error}`);
    // info 显式失败事件：渲染层 toast 提示用户模型不可用（原仅日志，前端零感知）
    pushTeamEvent(ctx, {
      type: 'team_error',
      scope: 'lead',
      message: `lead「${lead.name}」模型不可用：${resolution.error}`,
    });
    if (failNote) {
      failNote.fatalError = resolution.error;
    }
    return null;
  }
  // info 澄清会话消息流（user 需求起手，回答/计划以 assistant 产出衔接）
  const messages: Array<{ role: 'user' | 'assistant'; content: string }> = [
    { role: 'user', content: basePrompt },
  ];
  const planSystem = buildLeadPlanSystem(ctx.settings.experts ?? []);
  // info 规划只读探查工具（覆盖主对话只读全集）：lead 拆任务前可读文件/图片/网页/LSP/MCP 资源核实现状；
  // info Task 族为主对话专属，规划单轮场景不注册
  const readOnlyTools: Record<string, unknown> = {};
  try {
    const fullTools = await buildTeamToolSet(ctx);
    for (const name of [
      'read_file',
      'view_image',
      'glob',
      'grep',
      'lsp_diagnostics',
      'lsp',
      'list_mcp_resources',
      'read_mcp_resource',
      'web__search',
      'web__fetch',
      'memory_read',
    ]) {
      if (fullTools[name]) {
        readOnlyTools[name] = fullTools[name];
      }
    }
    // info 规划面补 device-only write 传输：只读探查工具无顶层 write，外移设备经此派发可达
    if (Object.keys(readOnlyTools).length > 0) {
      ensureDeviceOnlyWriteTransport(readOnlyTools, {
        workspaceRoot: ctx.workspaceRoot,
        threadId: ctx.record.threadId,
      });
    }
  } catch (err) {
    aiLogger.warn(
      `[ide-team] 规划只读工具构建失败（跳过）: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  const maxQuestions = 2;
  for (let round = 0; round <= maxQuestions; round += 1) {
    const isFinalRound = round === maxQuestions;
    // info 每轮工具集：只读探查 + （非最终轮）澄清提问；最终轮保留只读、移除提问强制产出计划
    const planToolSet: Record<string, unknown> = { ...readOnlyTools };
    if (!isFinalRound) {
      // info ask 表单工具（planner 工具池：HTML 表单提问，与 ask_plan_question 并用）
      planToolSet['ask'] = aiTool({
        description: ASK_TOOL_DESCRIPTION,
        inputSchema: askInputSchema,
        execute: async (input: AskToolInput): Promise<string> => {
          const rawForm = parseAskForm(input.html);
          const named = rawForm.fields.filter((field) => field.name);
          if (named.length === 0) {
            return ASK_NO_NAMED_CONTROLS_ERROR;
          }
          // info 图片与内联 SVG 统一解析成数据 URL，渲染层无需读取本地文件
          const form = await resolveAskFormMedia(rawForm, {
            cwd: ctx.workspaceRoot ?? process.cwd(),
            signal: ctx.controller.signal,
          });
          // info 由渲染层提交，user_input_request 事件下发；这里阻止 AbortError 向上冒泡
          // info teamRoleScope 回传：ask 事件附带角色域，字段缺失会被渲染层
          // info 归到普通对话（否则团队共享会话片段由 lead 发起）
          const leadScope = buildRoleScope(lead, '', 'lead');
          const submission = await waitUserInput({
            threadId: ctx.record.threadId,
            signal: ctx.controller.signal,
            // info 透传到渲染层卡片，用于展示真实的提问者（lead 名称）
            agentId: lead.id,
            agentTitle: lead.name || 'Team Lead',
            emit: (req) =>
              pushIdeChatEvent(ctx.yunaWinId, {
                type: 'user_input_request',
                threadId: ctx.record.threadId,
                teamRoleScope: leadScope,
                request: req,
              }),
            html: input.html,
            form,
            // info 团队规划器按设置超时，0=关闭
            decisionTimeoutMs: readAskSettings().timeoutMs,
          });
          return formatAskResult(submission);
        },
      });
      planToolSet['ask_plan_question'] = aiTool({
        description:
          'Ask the user ONE clarification question before finalizing the team plan. ' +
          'Exactly 3 concrete option labels are required (a custom freeform option is added automatically). ' +
          'Ask only when a key decision is unclear; do not repeat questions.',
        inputSchema: z.object({
          question: z.string().min(1).describe('Single decision question'),
          options: z
            .array(z.string().min(1))
            .length(3)
            .describe('Exactly 3 recommended option labels'),
        }),
        execute: async (input: { question: string; options: string[] }): Promise<string> => {
          const normalized = normalizePlanQuestionArgs(input);
          if (!normalized) {
            return 'error: exactly 3 concrete options are required';
          }
          const scope = buildRoleScope(lead, '', 'lead');
          // info 挂起等渲染层 plan:toolQuestionRespond（emit 发 plan_question_request 带 lead 作用域；中止即跳过）
          const { answerText, skipped } = await waitPlanQuestion({
            threadId: ctx.record.threadId,
            signal: ctx.controller.signal,
            emit: (q) =>
              pushIdeChatEvent(ctx.yunaWinId, {
                type: 'plan_question_request',
                threadId: ctx.record.threadId,
                requestId: q.requestId,
                question: q.question,
                teamRoleScope: scope,
              }),
            question: normalized,
          });
          if (skipped) {
            return '[用户已跳过 — 按当前信息继续]';
          }
          return answerText || '[用户未填写内容]';
        },
      });
    }
    try {
      // info 思考参数按请求注入（与主对话同语义；含 Anthropic 联动：温度强制 1、上限抬升）
      const thinkingOptions = thinkingOptionsForResolution(resolution);
      // info 传输重试与主循环同口径：建连瞬时失败（429/5xx/连接错误）指数退避重试
      await waitBeforeModelCall({ threadId: ctx.record.threadId, signal: ctx.controller.signal });
      const res = await withLlmTransportRetry(
        async () =>
          generateText({
            model: createLanguageModel(resolution.config),
            // info lead 角色提示注入规划系统提示：lead 定制指令在规划阶段同样生效
            system: [planSystem, lead.systemPrompt?.trim()].filter(Boolean).join('\n\n'),
            messages,
            tools: planToolSet as ToolSet,
            // info 规划步数与专家同档（规划走完整 agent loop；大仓库探查 6 步不够拆准计划）
            // info 每步前驻留：暂停期间不继续发起模型调用
            prepareStep: async () => {
              await waitBeforeModelCall({ threadId: ctx.record.threadId, signal: ctx.controller.signal });
              return {};
            },
            stopWhen: stepCountIs(resolveExpertMaxSteps()),
            // info 非流式请求超时兜底（600s）：规划挂起不再阻塞团队状态机
            abortSignal: AbortSignal.any([
              ctx.controller.signal,
              AbortSignal.timeout(COMPLETION_TIMEOUT_MS),
            ]),
            // info 团队模式采样温度（team=0.4；Anthropic thinking 开启时强制 1）
            temperature:
              thinkingOptions.temperature ??
              temperatureForIdeComposerMode('team'),
            ...(thinkingOptions.providerOptions
              ? { providerOptions: thinkingOptions.providerOptions }
              : {}),
            ...(thinkingOptions.maxOutputTokens
              ? { maxOutputTokens: thinkingOptions.maxOutputTokens }
              : resolution.maxOutputTokens
                ? { maxOutputTokens: resolution.maxOutputTokens }
                : {}),
          }),
        { signal: ctx.controller.signal },
      );
      const assistantText = res.text ?? '';
      // info 规划阶段 usage 统计（非流式调用此前不计费）
      recordTeamGenerateUsage({
        res,
        modelId: resolution.config.modelId,
        threadId: ctx.record.threadId,
        vendorId: resolution.config.vendorId,
      });
      // info 模型直接产出计划（未调提问工具或最终轮）：结束澄清回路
      if (!res.toolCalls || res.toolCalls.length === 0 || isFinalRound) {
        // info 结构化澄清兜底：lead 声明 mode=clarify 却未调用提问工具时，
        // 以其澄清问题强制追问一轮（freeform），回答注入后继续规划
        const clarifyPlan = parseLeadPlan(assistantText);
        const clarifyQuestion =
          String(clarifyPlan?.mode ?? '').trim().toLowerCase() === 'clarify'
            ? String(clarifyPlan?.text ?? clarifyPlan?.answer ?? '').trim()
            : '';
        if (clarifyQuestion && !isFinalRound && !ctx.controller.signal.aborted) {
          const forcedQuestion = normalizePlanQuestionArgs({
            question: clarifyQuestion,
            freeform: true,
            options: [{ label: '请补充说明' }],
          });
          if (forcedQuestion) {
            const scope = buildRoleScope(lead, '', 'lead');
            const { answerText, skipped } = await waitPlanQuestion({
              threadId: ctx.record.threadId,
              signal: ctx.controller.signal,
              emit: (q) =>
                pushIdeChatEvent(ctx.yunaWinId, {
                  type: 'plan_question_request',
                  threadId: ctx.record.threadId,
                  requestId: q.requestId,
                  question: q.question,
                  teamRoleScope: scope,
                }),
              question: forcedQuestion,
            });
            if (!skipped && answerText.trim()) {
              messages.push({ role: 'assistant', content: assistantText || '（澄清中）' });
              messages.push({
                role: 'user',
                content: `【用户澄清回答】\n${answerText.trim()}\n\n请基于补充信息继续输出计划。`,
              });
              ctx.record.clarifiedUserRequest = ctx.record.clarifiedUserRequest
                ? `${ctx.record.clarifiedUserRequest}\n\n【用户澄清回答】\n${answerText.trim()}`
                : `${ctx.record.originalUserRequest}\n\n【用户澄清回答】\n${answerText.trim()}`;
              persistRecord(ctx.record);
              continue;
            }
          }
        }
        return assistantText || null;
      }
      // info 收集提问工具结果（execute 返回字符串 → output.text.value）
      const answers: string[] = [];
      const resultParts = (res.steps ?? []).flatMap((s) => s.content);
      for (let i = resultParts.length - 1; i >= 0; i -= 1) {
        const part = resultParts[i] as { type?: string; output?: { value?: unknown } };
        if (part.type === 'tool-result' && typeof part.output?.value === 'string') {
          answers.push(part.output.value);
          break;
        }
      }
      if (answers.length === 0) {
        return assistantText || null;
      }
      // info 回答注入消息流（user=原需求，assistant=计划进展+回答，继续下一轮）
      messages.push({ role: 'assistant', content: assistantText || '（提问中）' });
      const answersText = answers.filter(Boolean).join('\n');
      messages.push({ role: 'user', content: `【用户澄清回答】\n${answersText}\n\n请继续完善计划。` });
      // info 澄清答案传播：并入 clarifiedUserRequest，
      // info 后续专家任务 packet 的「原始用户请求」段可见（澄清内容不再只停留在规划会话内部）
      if (answersText) {
        ctx.record.clarifiedUserRequest = ctx.record.clarifiedUserRequest
          ? `${ctx.record.clarifiedUserRequest}\n\n【用户澄清回答】\n${answersText}`
          : `${ctx.record.originalUserRequest}\n\n【用户澄清回答】\n${answersText}`;
        persistRecord(ctx.record);
      }
    } catch (err) {
      if (ctx.controller.signal.aborted) {
        return null;
      }
      aiLogger.warn(`[ide-team] lead 规划澄清轮失败: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }
  return null;
}

/**
 * 单轮非流式专家生成（lead 计划/评审/汇总用；工具集可用）
 * @param allowedTools 工具白名单（评审等角色限定工具面；缺省/空 = 全量）
 * @param opts.zeroTools 为 true 时不挂任何工具（lead 汇总零工具语义）
 * @returns 生成文本；中止/失败返回 null
 */
async function runExpertCompletion(
  ctx: TeamRuntimeContext,
  expert: IdeTeamExpert,
  system: string,
  prompt: string,
  allowedTools?: string[],
  opts?: { zeroTools?: boolean; maxSteps?: number; affinityRole?: string },
): Promise<string | null> {
  // info OAuth 凭证临期时先刷新（失败不阻断，沿用旧 token）
  await ensureFreshIdeProviderToken(resolveExpertModelId(ctx, expert));
  const resolution = resolveIdeModelRuntimeConfig(
    resolveExpertModelId(ctx, expert),
    ctx.record.threadId,
    undefined,
    opts?.affinityRole ?? teamLeadAffinityRole(ctx.record.threadId),
  );
  if (!resolution.ok) {
    aiLogger.warn(`[ide-team] 专家「${expert.name}」模型解析失败: ${resolution.error}`);
    // info 显式失败事件：评审/汇总/直答等 completion 链路失败对用户可见（原仅日志）
    pushTeamEvent(ctx, {
      type: 'team_error',
      scope: 'expert',
      message: `「${expert.name}」模型不可用：${resolution.error}`,
    });
    return null;
  }
  try {
    // info 非流式请求超时兜底（600s，请求头超时）：挂起不再阻塞整个团队状态机
    const timeoutSignal = AbortSignal.any([
      ctx.controller.signal,
      AbortSignal.timeout(COMPLETION_TIMEOUT_MS),
    ]);
    let tools: ToolSet | undefined;
    if (!opts?.zeroTools) {
      const fullTools: ToolSet = await buildTeamToolSet(
        ctx,
        // info 团队 completion 链路同样挂审批门（run_command/写类/terminal 不再绕过规则引擎）；
        // info agentId 传专家 id：审批事件标识「来自专家任务」（设计上必须等待用户操作，不设超时）
        buildTeamInteractionContext(
          ctx.yunaWinId,
          ctx.record.threadId,
          ctx.controller.signal,
          expert.id,
        ),
      );
      // info 角色白名单裁剪（与专家任务同语义：空白名单全量 + 通信工具补回）
      const allowedNames = buildSpecialistToolNames(Object.keys(fullTools), allowedTools);
      tools = Object.fromEntries(
        Object.entries(fullTools).filter(([name]) => allowedNames.includes(name)),
      );
      // info 裁剪后补 device-only write 传输（白名单移除 write 时外移设备仍可达）
      ensureDeviceOnlyWriteTransport(tools as Record<string, unknown>, {
        workspaceRoot: ctx.workspaceRoot,
        threadId: ctx.record.threadId,
      });
      // info 非 lead 的 completion 链路补注册升级上报（评审/汇总亦可 escalate）
      const lead = resolveLead(ctx.settings);
      if (lead && lead.id !== expert.id && !tools['escalate_to_lead']) {
        await registerEscalateTool(tools as Record<string, unknown>, ctx, expert, 'completion');
      }
    }
    // info 思考参数按请求注入（与主对话同语义；含 Anthropic 联动：温度强制 1、上限抬升）
    const thinkingOptions = thinkingOptionsForResolution(resolution);
    // info 传输重试与主循环同口径：建连瞬时失败指数退避重试（agentLoop 每轮重试）
    await waitBeforeModelCall({ threadId: ctx.record.threadId, signal: ctx.controller.signal });
    const result = await withLlmTransportRetry(
      async () =>
        generateText({
          model: createLanguageModel(resolution.config),
          system,
          prompt,
          ...(tools ? { tools } : {}),
          // info 工具步数：缺省 3（peer 咨询/升级直答小步快跑）；评审/预检/简单直答/重规划等
          // info 探查型调用由调用方放宽至专家同档（resolveExpertMaxSteps），与完整 agent 循环语义一致
          // info 每步前驻留：暂停期间不继续发起模型调用
          prepareStep: async () => {
            await waitBeforeModelCall({ threadId: ctx.record.threadId, signal: ctx.controller.signal });
            return {};
          },
          stopWhen: stepCountIs(opts?.maxSteps ?? 3),
          abortSignal: timeoutSignal,
          // info 团队模式采样温度（team=0.4；Anthropic thinking 开启时强制 1）
          temperature:
            thinkingOptions.temperature ??
            temperatureForIdeComposerMode('team'),
          ...(thinkingOptions.providerOptions
            ? { providerOptions: thinkingOptions.providerOptions }
            : {}),
          ...(thinkingOptions.maxOutputTokens
            ? { maxOutputTokens: thinkingOptions.maxOutputTokens }
            : resolution.maxOutputTokens
              ? { maxOutputTokens: resolution.maxOutputTokens }
              : {}),
        }),
      { signal: ctx.controller.signal },
    );
    // info 预算内停在 tool-calls 且无文本：追加无工具收尾调用，强制产出结论文本（与专家任务收尾同语义）
    // info completion 主调用 usage 统计（非流式调用此前不计费）
    recordTeamGenerateUsage({
      res: result,
      modelId: resolution.config.modelId,
      threadId: ctx.record.threadId,
      vendorId: resolution.config.vendorId,
    });
    if (result.finishReason === 'tool-calls' && !result.text.trim() && !ctx.controller.signal.aborted) {
      // info 工具轨迹注入：收尾基于已执行的工具调用而非凭空推断
      const toolTrace = (result.steps ?? [])
        .flatMap((step) => (step.toolCalls ?? []).map((c) => c.toolName))
        .filter(Boolean);
      // info 收尾同样走传输重试（无工具纯文本调用，重试无副作用）
      await waitBeforeModelCall({ threadId: ctx.record.threadId, signal: ctx.controller.signal });
      const wrapUp = await withLlmTransportRetry(
        async () =>
          generateText({
            model: createLanguageModel(resolution.config),
            system,
            prompt:
              '你的工具调用步数已用完，且尚未输出任何文本结论。请基于以上已完成的工作，立即输出最终结论文本。\n' +
              '要求：不要再调用任何工具；不要再提及"需要进一步探查"；直接给出可用的结论。\n' +
              // info 原任务若指定了输出格式（如评审的 Verdict 结论行），收尾必须保留，防格式行丢失导致解析降级
              '若任务要求了特定输出格式（如以 "### Verdict: ..." 开头的结论行），必须在输出中完整保留该格式。\n\n' +
              (toolTrace.length > 0 ? `【已执行的工具调用】${[...new Set(toolTrace)].join(', ')}\n\n` : '') +
              `【原始问题回顾】${prompt.slice(0, 1500)}`,
            abortSignal: AbortSignal.any([
              ctx.controller.signal,
              AbortSignal.timeout(COMPLETION_TIMEOUT_MS),
            ]),
            temperature:
              thinkingOptions.temperature ??
              temperatureForIdeComposerMode('team'),
            ...(thinkingOptions.providerOptions
              ? { providerOptions: thinkingOptions.providerOptions }
              : {}),
            ...(thinkingOptions.maxOutputTokens
              ? { maxOutputTokens: thinkingOptions.maxOutputTokens }
              : resolution.maxOutputTokens
                ? { maxOutputTokens: resolution.maxOutputTokens }
                : {}),
          }),
        { signal: ctx.controller.signal },
      );
      const wrapUpText = wrapUp.text.trim();
      // info completion 收尾调用 usage 统计（非流式调用此前不计费）
      recordTeamGenerateUsage({
        res: wrapUp,
        modelId: resolution.config.modelId,
        threadId: ctx.record.threadId,
        vendorId: resolution.config.vendorId,
      });
      if (wrapUpText) {
        return wrapUpText;
      }
    }
    return result.text;
  } catch (err) {
    if (ctx.controller.signal.aborted) {
      return null;
    }
    aiLogger.warn(
      `[ide-team] 专家「${expert.name}」调用失败: ${err instanceof Error ? err.message : String(err)}`,
    );
    return null;
  }
}

/**
 * 注册升级上报工具（escalate_to_lead；无 lead 或专家即 lead 时不注册）
 * 独立拆分供 completion 链路（评审/汇总）补注册使用
 * @param tools 工具集（原地追加）
 * @param ctx 编排器运行上下文
 * @param expert 当前执行专家
 * @param taskId 当前任务 id（升级记录定位；completion 链路传 'completion'）
 */
async function registerEscalateTool(
  tools: Record<string, unknown>,
  ctx: TeamRuntimeContext,
  expert: IdeTeamExpert,
  taskId: string,
): Promise<void> {
  const lead = resolveLead(ctx.settings);
  if (!lead || lead.id === expert.id) {
    return;
  }
  tools['escalate_to_lead'] = aiTool({
    description:
      'Escalate a blocker that prevents your task from continuing safely to the Team Lead. ' +
      'Use it only after you have tried reasonable alternatives yourself.',
    inputSchema: z.object({
      reason: z.string().min(1).describe('Why the current task cannot continue safely'),
      proposedChange: z
        .string()
        .min(1)
        .describe('Suggested adjustment for the planner to consider'),
      blockingEvidence: z
        .array(z.string())
        .optional()
        .describe('Concrete evidence such as file paths, missing symbols, or conflicting outputs'),
    }),
    execute: async (input: {
      reason: string;
      proposedChange: string;
      blockingEvidence?: string[];
    }): Promise<string> => {
      const reason = String(input.reason ?? '').trim();
      const proposedChange = String(input.proposedChange ?? '').trim();
      if (!reason || !proposedChange) {
        return 'error: escalate_to_lead requires both reason and proposedChange.';
      }
      // info 阻塞证据归一（宽松字段读取与去空）
      const evidence = Array.isArray(input.blockingEvidence)
        ? input.blockingEvidence.map((v) => String(v ?? '').trim()).filter(Boolean)
        : [];
      // info 记录结构化升级（当批边界驱动即时重规划闭环）
      const currentTask = ctx.record.tasks.find((t) => t.id === taskId);
      // info taskId 去重覆盖（单专家单升级语义）：同任务重复 escalate 覆盖前条，
      // info 防重规划输入重复注入同一阻塞描述、放大其权重
      const entry = {
        taskId,
        expertName: expert.name,
        roleType: expert.roleType,
        taskDescription: currentTask?.description ?? '',
        escalation: { reason, proposedChange, blockingEvidence: evidence },
      };
      const existingIdx = ctx.escalations.findIndex((e) => e.taskId === taskId);
      if (existingIdx >= 0) {
        ctx.escalations[existingIdx] = entry;
      } else {
        ctx.escalations.push(entry);
      }
      // info 升级实时可观测：进度事件即时透出（不再等到重规划卡片）
      pushTeamEvent(ctx, {
        type: 'team_expert_progress',
        taskId,
        expertId: expert.id,
        message: `已升级至 Team Lead：${reason.slice(0, 120)}`,
        teamRoleScope: buildRoleScope(expert, taskId, 'specialist'),
      });
      aiLogger.info(
        `[ide-team] lead 升级: ${expert.name} → ${lead.name} (${reason.slice(0, 60)})`,
      );
      // info 直答短超时（escalate「上报即返回」语义的折中）：lead 直答上限 30s，
      // info 超时立即返回已上报通知，答案由批边界重规划闭环——防慢 lead 无谓阻塞专家任务
      // info 最长 600s（COMPLETION_TIMEOUT）、其他专家的升级串行排队等同一个 lead
      const answer = await Promise.race([
        completionFn(
          ctx,
          expert,
          lead,
          reason,
          proposedChange,
          evidence,
          teamPeerAffinityRole(taskId),
        ),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 30_000)),
      ]);
      if (answer === null) {
        return '升级已上报 Team Lead，批边界重规划将处理该阻塞。请先继续可执行的部分。';
      }
      return formatPeerAnswer(answer, lead.name);
    },
  });
}

/** lead 裁决应答（升级上报后同步 completion 直答） */
function completionFn(
  ctx: TeamRuntimeContext,
  expert: IdeTeamExpert,
  lead: IdeTeamExpert,
  reason: string,
  proposedChange: string,
  evidence: string[],
  affinityRole: string,
): Promise<string | null> {
  return runExpertCompletion(
    ctx,
    lead,
    buildExpertSystemPrompt(lead),
    buildEscalateAnswerPrompt({
      fromExpertName: expert.name,
      blocker: reason,
      question: proposedChange,
      context: evidence.length > 0 ? evidence.join('; ') : '',
    }),
    undefined,
    { affinityRole },
  );
}

/**
 * 注册专家间通信工具（request_from_peer / escalate_to_lead；同步 completion 直答语义）
 * @param tools 专家执行工具集（原地追加）
 * @param ctx 编排器运行上下文
 * @param expert 当前执行专家
 * @param taskId 当前任务 id（升级记录定位 + 日志观测）
 */
async function registerPeerCommunicationTools(
  tools: Record<string, unknown>,
  ctx: TeamRuntimeContext,
  expert: IdeTeamExpert,
  taskId: string,
): Promise<void> {
  const peers = (ctx.settings.experts ?? []).filter(
    (e) => e.id !== expert.id && e.enabled !== false,
  );
  const completion: PeerCompletionFn = (target, prompt) =>
    runExpertCompletion(ctx, target, buildExpertSystemPrompt(target), prompt, undefined, {
      affinityRole: teamPeerAffinityRole(taskId),
    });

  // info peer 咨询：向指定同事专家提问（目标专家小轮次直答）
  tools['request_from_peer'] = aiTool({
    description:
      'Ask another team expert a specific question and wait for their answer. ' +
      'Use it when you need domain knowledge, file context, or a decision detail owned by another expert. ' +
      'Do NOT use it to delegate your own task work.',
    inputSchema: z.object({
      askExpertId: z.string().min(1).describe('Target expert id (from the team roster)'),
      // info 语义参数名兼容（normalizePeerRequestArgs 双字段归一）
      targetExpertId: z.string().optional().describe('Alias of askExpertId'),
      question: z.string().min(1).describe('Concrete question to ask'),
      context: z.string().optional().describe('Brief context the peer needs to answer'),
    }),
    execute: async (input: {
      askExpertId: string;
      question: string;
      context?: string;
    }): Promise<string> => {
      const normalized = normalizePeerRequestArgs(input);
      if (!normalized.ok) {
        return `error: ${normalized.error}`;
      }
      const target = peers.find((p) => p.id === normalized.askExpertId);
      if (!target) {
        return `error: expert "${normalized.askExpertId}" not found or disabled. Available: ${peers.map((p) => p.id).join(', ') || '(none)'}`;
      }
      aiLogger.info(
        `[ide-team] peer 咨询: ${expert.name} → ${target.name} (${normalized.question.slice(0, 60)})`,
      );
      // info 未启动 peer 显式拒绝（仅 running/completed peer 可问）——
      // info 未开工专家的即兴回答 grounding 弱，宁可提示提问方等待/改问
      const hasAnyTask = ctx.record.tasks.some((t) => t.expertId === target.id);
      const targetTask = ctx.record.tasks.find((t) => t.expertId === target.id);
      const targetStatus = targetTask?.status;
      if (!hasAnyTask || targetStatus === 'pending' || targetStatus === 'blocked') {
        return formatPeerAnswer(
          `该专家尚未开始其任务（当前状态：${targetStatus ?? '未排程'}），无法提供基于实际产出的回答。请稍后再问，或先向已完成相关工作的专家咨询。`,
          target.name,
        );
      }
      // info mailbox 等待语义：目标专家正忙时不并发打断
      // info 其流式任务（避免两个模型互抢上下文），等待其当前任务收尾（上限 30s，15s 档放宽）后以最终产出回答
      const runningTask = ctx.record.tasks.find(
        (t) => t.expertId === target.id && t.status === 'in_progress',
      );
      if (runningTask && !ctx.controller.signal.aborted) {
        const deadline = Date.now() + 30_000;
        while (
          Date.now() < deadline &&
          !ctx.controller.signal.aborted &&
          ctx.record.tasks.find((t) => t.id === runningTask.id)?.status === 'in_progress'
        ) {
          await new Promise<void>((r) => setTimeout(r, 2000));
        }
        const settled = ctx.record.tasks.find((t) => t.id === runningTask.id);
        if (
          settled &&
          settled.status === 'completed' &&
          settled.result?.trim()
        ) {
          // info 完成兜底 resolve：以最终产出回答
          return formatPeerAnswer(
            `其任务已收尾，以下为其最终产出：\n${clampTeamPacketText(settled.result, 4000)}`,
            target.name,
          );
        }
        if (settled && settled.status === 'failed') {
          // info 失败专家不回落直答（失败专家无产出上下文易瞎答），直接返回失败原因
          return formatPeerAnswer(
            `该专家任务已失败，无法基于实际产出作答。失败原因：${clampTeamPacketText(settled.result ?? '（无失败详情）', 2000)}`,
            target.name,
          );
        }
        // info 超时/未正常收尾：回落同步直答（不悬挂提问方任务）
      }
      // info 目标专家自身任务上下文注入（结合自身任务作答；targetTask 已在上方解析）
      const answer = await completion(
        target,
        buildPeerAnswerPrompt({
          fromExpertName: expert.name,
          question: normalized.question,
          context: normalized.context,
          ownTask: targetTask?.description,
        }),
      );
      return formatPeerAnswer(answer, target.name);
    },
  });

  // info lead 升级：阻塞/需要决策时上报 lead 裁决（无 lead 时不注册；实现见 registerEscalateTool）
  await registerEscalateTool(tools, ctx, expert, taskId);
}

/**
 * 运行单个专家任务（流式；delta 经 team_expert_progress + teamRoleScope 推送）
 * @returns 结果文本；失败返回 null
 */
async function runExpertTask(
  ctx: TeamRuntimeContext,
  task: TeamCoreTask,
  expert: IdeTeamExpert,
): Promise<string | null> {
  pushTeamEvent(ctx, {
    type: 'team_expert_started',
    taskId: task.id,
    expertId: expert.id,
  });
  task.status = 'in_progress';
  persistRecord(ctx.record);
  // info 升级检测基线：任务执行期间 escalate_to_lead 追加记录即视为升级（升级即失败语义）
  const escalationMark = ctx.escalations.length;

  // info OAuth 凭证临期时先刷新（失败不阻断，沿用旧 token）
  await ensureFreshIdeProviderToken(resolveExpertModelId(ctx, expert));
  const resolution = resolveIdeModelRuntimeConfig(
    resolveExpertModelId(ctx, expert),
    ctx.record.threadId,
    undefined,
    teamExpertAffinityRole(task.id),
  );
  if (!resolution.ok) {
    task.status = 'failed';
    task.result = `模型解析失败: ${resolution.error}`;
    persistRecord(ctx.record);
    pushTeamEvent(ctx, {
      type: 'team_expert_done',
      taskId: task.id,
      expertId: expert.id,
      success: false,
      result: task.result,
    });
    return null;
  }

  const scope = buildRoleScope(expert, task.id, 'specialist');
  pushTeamEvent(ctx, {
    type: 'team_expert_progress',
    taskId: task.id,
    expertId: expert.id,
    message: '开始执行任务…',
    teamRoleScope: scope,
  });

  try {
    // info 专家完整工具集（threadId 使 write_file/edit_file/快照登记可用；与单 agent 同栈）
    // info 交互门按任务作用域挂载（agentId=taskId）：审批事件带「来自专家任务」标识
    const fullTools = await buildTeamToolSet(
      ctx,
      buildTeamInteractionContext(ctx.yunaWinId, ctx.record.threadId, ctx.controller.signal, task.id),
    );
    // info 白名单过滤：allowedTools 非空才过滤；discuss 任务强制只读；通信工具强制补回
    const allowedNames = buildSpecialistToolNames(
      Object.keys(fullTools),
      expert.allowedTools,
      task.kind === 'discuss' ? 'discuss' : 'deliver',
    );
    const filteredTools: Record<string, unknown> = {};
    for (const name of allowedNames) {
      if (fullTools[name]) {
        filteredTools[name] = fullTools[name];
      }
    }
    // info 裁剪后补 device-only write 传输（白名单/discuss 只读面移除 write 时外移设备仍可达）
    ensureDeviceOnlyWriteTransport(filteredTools, {
      workspaceRoot: ctx.workspaceRoot,
      threadId: ctx.record.threadId,
    });
    const tools: ToolSet = filteredTools as ToolSet;
    // info 专家间通信工具：peer 咨询与 lead 升级（同步 completion 直答；注册前先置空以兼容无 lead 场景）
    await registerPeerCommunicationTools(
      tools as Record<string, unknown>,
      ctx,
      expert,
      task.id,
    );
    // info 步数预算：设置域 maxToolRounds > 默认 25（宽预算语义）
    const maxSteps = resolveExpertMaxSteps();
    // info 任务包依赖解析表（handoffs 权威输入）
    const tasksById = new Map(ctx.record.tasks.map((t) => [t.id, t]));
    // info 传输可靠性：建连阶段指数退避重试（专家执行与单 agent 同栈韧性）
    // info 思考参数按请求注入（与主对话同语义；含 Anthropic 联动：温度强制 1、上限抬升）
    const thinkingOptions = thinkingOptionsForResolution(resolution);
    // info 流超时配置（团队专家与主对话同口径设置；idle 档 + watchdog 开关）
    const expertTimeoutConfig = resolveStreamTimeoutConfig(readAgentSettingsSnapshot());
    // 认领任务板（若本轮已初始化 Team Core 任务板）
    if (ctx.board) {
        const claimedRev = await claimBoardTask(ctx, task);
        if (claimedRev === null) {
          task.status = 'failed';
          task.result = '任务板认领失败（任务未就绪、已有负责人或 revision 过期）。';
          persistRecord(ctx.record);
          pushTeamEvent(ctx, {
            type: 'team_expert_done',
            taskId: task.id,
            expertId: expert.id,
            success: false,
            result: task.result,
          });
          return null;
        }
    }
    await waitBeforeModelCall({ threadId: ctx.record.threadId, signal: ctx.controller.signal });
    const streamResult = await withLlmTransportRetry(
      async () =>
        streamText({
          model: createLanguageModel(resolution.config),
          system: buildExpertSystemPrompt(expert),
          // info 心跳透传：provider 保活帧（SSE 注释/ping）以 raw part 抵达 fullStream，
          // info 供流适配器看门狗续期（专家执行长静默期远端只发心跳不被误杀）
          includeRawChunks: true,
          // info 完整任务包：用户请求/计划摘要/全计划分解/任务/验收/依赖 handoffs
          prompt:
            [
              task.kind === 'discuss'
                ? '这是一次纯讨论任务（kind: discuss）：只做分析与方案探讨，不要修改任何文件、不要给出 diff 或实现代码；可用只读工具核实观点，但产出是纯文本的结构化结论（可选方案/权衡/风险/建议）。'
                : '你是在 Team Lead 下的执行专家：以被依赖任务的产出为权威输入，在分工范围内产出具体交付物；如修改文件，列出变更清单（修改前先用 read_file/grep 了解现状；变更可在会话中审阅与回滚）。',
              '',
              '## 原始用户请求',
              // info 澄清答案并入（若发生澄清）：专家可见完整需求上下文
              clampTeamPacketText(ctx.record.clarifiedUserRequest ?? ctx.record.originalUserRequest),
              '',
              '## Team Lead 计划摘要',
              clampTeamPacketText(ctx.record.planSummary),
              '',
              '## 全计划分解',
              buildFullPlanBreakdown(task, ctx.record.tasks),
              '',
              '## 你的任务',
              task.description,
              '',
              // info 验收标准恒输出（空时占位）：评审/执行格式采用一致
              '## 验收标准',
              ...(task.acceptanceCriteria?.length
                ? task.acceptanceCriteria.map((c) => `- ${c}`)
                : ['- (none provided)']),
              '',
              '## 被依赖任务产出（handoffs）',
              buildDependencyHandoffSection(task, tasksById),
              '',
              `【工具步数预算】你有最多 ${maxSteps} 步工具调用；请规划好探查节奏，无论探查是否完备，最终必须输出完整结论文本。`,
            ].join('\n'),
          tools,
          // info 每步前驻留：暂停期间不继续发起模型调用
          prepareStep: async () => {
            await waitBeforeModelCall({ threadId: ctx.record.threadId, signal: ctx.controller.signal });
            return {};
          },
          stopWhen: stepCountIs(maxSteps),
          abortSignal: ctx.controller.signal,
          // info 团队模式采样温度（team=0.4；Anthropic thinking 开启时强制 1）
          temperature:
            thinkingOptions.temperature ??
            temperatureForIdeComposerMode('team'),
          ...(thinkingOptions.providerOptions
            ? { providerOptions: thinkingOptions.providerOptions }
            : {}),
          ...(thinkingOptions.maxOutputTokens
            ? { maxOutputTokens: thinkingOptions.maxOutputTokens }
            : resolution.maxOutputTokens
              ? { maxOutputTokens: resolution.maxOutputTokens }
              : {}),
        }),
      { signal: ctx.controller.signal },
    );

    // info 流式增量转发（adaptChatStream 归一事件；textAcc 累加正文）
    // info 细粒度事件带 teamRoleScope 推送（渲染层 mutateRoleWorkflowPayload 逐条消费进专家工作流 UI）
    const textAcc = { text: '' };
    // info 内层 idle 团队专家主档（agentLoop idle 900s）：专家任务内 run_command（≤600s）、
    // info peer 忙等直答等长工具执行期间 fullStream 无事件，300s 子代理档会误杀专家流
    const events = adaptChatStream(
      streamResult,
      {
        signal: ctx.controller.signal,
        idleTimeoutMs: expertTimeoutConfig.idleWatchdogEnabled
          ? expertTimeoutConfig.idleMs
          : 0,
      },
      textAcc,
    );
    // info 工具调用轨迹收集（wrap-up 注入已执行工具，收尾不凭空推断）
    const toolTraceAcc: string[] = [];
    // info 参数流块序号（tool_input_delta 渲染层按 index 归并同一工具调用的增量）
    let streamingArgIndex = 0;
    for await (const evt of events) {
      if (evt.type === 'text-delta') {
        pushIdeChatEvent(ctx.yunaWinId, {
          type: 'delta',
          threadId: ctx.record.threadId,
          text: evt.content,
          teamRoleScope: scope,
        });
        // info 正文只走 delta 事件单通道（progress 的 delta 镜像已移除：渲染层两个通道各消费一次会导致正文双写）
      } else if (evt.type === 'think') {
        pushIdeChatEvent(ctx.yunaWinId, {
          type: 'thinking_delta',
          threadId: ctx.record.threadId,
          text: evt.content,
          teamRoleScope: scope,
        });
      } else if (evt.type === 'tool-input-start') {
        // info 工具参数流式进度（采用主对话 tool_progress phase:streaming_args 语义）
        // info 新参数流分配新块序号（同轮多工具调用互不串块）
        streamingArgIndex += 1;
        pushIdeChatEvent(ctx.yunaWinId, {
          type: 'tool_progress',
          threadId: ctx.record.threadId,
          name: evt.toolName,
          phase: 'streaming_args',
          teamRoleScope: scope,
        });
      } else if (evt.type === 'tool-input-delta') {
        // info 工具入参增量透传（；渲染层按 toolCallId 归并）
        // info 字段映射采用主对话契约（partialJson/index；delta 为渲染层未知字段）
        pushIdeChatEvent(ctx.yunaWinId, {
          type: 'tool_input_delta',
          threadId: ctx.record.threadId,
          name: evt.toolName,
          partialJson: evt.delta,
          index: streamingArgIndex,
          ...(evt.toolCallId ? { toolCallId: evt.toolCallId } : {}),
          teamRoleScope: scope,
        });
      } else if (evt.type === 'tool-call') {
        pushIdeChatEvent(ctx.yunaWinId, {
          type: 'tool_call',
          threadId: ctx.record.threadId,
          name: evt.toolName,
          args: JSON.stringify(evt.args ?? {}),
          ...(evt.toolCallId ? { toolCallId: evt.toolCallId } : {}),
          teamRoleScope: scope,
        });
        // info 汇总通道保留
        pushTeamEvent(ctx, {
          type: 'team_expert_progress',
          taskId: task.id,
          expertId: expert.id,
          message: `调用工具 ${evt.toolName}`,
          teamRoleScope: scope,
        });
      } else if (evt.type === 'tool-result') {
        pushIdeChatEvent(ctx.yunaWinId, {
          type: 'tool_result',
          threadId: ctx.record.threadId,
          name: evt.toolName,
          result: typeof evt.result === 'string' ? evt.result : JSON.stringify(evt.result) ?? '',
          success: true,
          ...(evt.toolCallId ? { toolCallId: evt.toolCallId } : {}),
          teamRoleScope: scope,
        });
        toolTraceAcc.push(evt.toolName);
      } else if (evt.type === 'tool-error') {
        pushIdeChatEvent(ctx.yunaWinId, {
          type: 'tool_result',
          threadId: ctx.record.threadId,
          name: evt.toolName,
          result: String(evt.error),
          success: false,
          ...(evt.toolCallId ? { toolCallId: evt.toolCallId } : {}),
          teamRoleScope: scope,
        });
        toolTraceAcc.push(evt.toolName);
      } else if (evt.type === 'error') {
        throw new Error(evt.message);
      }
    }
    // info 按 step 累加 token 用量并落盘（与单 agent 轮次同口径，用量面板含团队消耗）
    let inputTokens = 0;
    let outputTokens = 0;
    let cacheReadTokens = 0;
    let cacheWriteTokens = 0;
    let aiuNano: number | undefined;
    try {
      for (const step of (await streamResult.steps) ?? []) {
        const u = extractStepUsage(step as Parameters<typeof extractStepUsage>[0]);
        if (!u) continue;
        inputTokens += u.inputTokens;
        outputTokens += u.outputTokens;
        cacheReadTokens += u.cachedTokens;
        cacheWriteTokens += u.cachedWriteTokens;
        // info provider 上报 AI credits 时累加，缺省保持未知
        if (u.aiuNano !== undefined) {
          aiuNano = (aiuNano ?? 0) + u.aiuNano;
        }
      }
      if (inputTokens > 0 || outputTokens > 0) {
        recordUsageEvent({
          at: Date.now(),
          modelId: resolution.config.modelId,
          threadId: ctx.record.threadId,
          purpose: 'team',
          input: inputTokens,
          output: outputTokens,
          cacheRead: cacheReadTokens,
          cacheWrite: cacheWriteTokens,
          ...(aiuNano !== undefined ? { aiuNano } : {}),
          mode: 'team',
        });
        // info 成本闸收口：专家流式轮已消耗 token 并入团队会话线程累计器（不遗漏）
        recordTeamCostGateTurn({
          threadId: ctx.record.threadId,
          modelId: resolution.config.modelId,
          vendorId: resolution.config.vendorId,
          usage: { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens },
        });
      }
    } catch {
      // info 中止等场景无用量可取，静默跳过
    }
    // info 专家完成：带 scope 的 done 事件归档工作流流式区；
    // info 附 usage（各阶段 done 事件）供渲染层 workflow.lastTurnUsage 展示
    pushIdeChatEvent(ctx.yunaWinId, {
      type: 'done',
      threadId: ctx.record.threadId,
      text: textAcc.text.trim(),
      teamRoleScope: scope,
      ...(inputTokens > 0 || outputTokens > 0
        ? {
            usage: {
              inputTokens,
              outputTokens,
              cacheReadTokens,
              cacheWriteTokens,
            },
          }
        : {}),
    });

    // info 步数耗尽收尾（无工具纯文本产出）：
    // info finishReason 停在 tool-calls 说明预算用尽且模型仍想继续调工具，最终结论从未生成；
    // info 追加一轮无工具收尾调用，基于已完成的探查强制产出结论文本
    let result = textAcc.text.trim();
    // info 产出叙述清洗（剥离围栏/折叠块/尾部 JSON 残余；全剥离失败回退原文）
    result = normalizeAgentSummary(result, result);
    try {
      if ((await streamResult.finishReason) === 'tool-calls' && !ctx.controller.signal.aborted) {
        pushTeamEvent(ctx, {
          type: 'team_expert_progress',
          taskId: task.id,
          expertId: expert.id,
          message: '工具步数已达上限，正在生成最终结论…',
          teamRoleScope: scope,
        });
        // info 收尾走传输重试 + 600s 超时兜底（与 completion 收尾同语义，内部一致）
        await waitBeforeModelCall({ threadId: ctx.record.threadId, signal: ctx.controller.signal });
        const wrapUp = await withLlmTransportRetry(
          async () =>
            generateText({
              model: createLanguageModel(resolution.config),
              system: buildExpertSystemPrompt(expert),
              prompt:
                `你的工具调用步数已用完。请基于以上已完成的工作，立即输出本次任务的最终结论/交付文本。\n` +
                `要求：不要再提及"需要进一步探查"；未完成的部分明确说明现状与阻塞；直接给出可用的结论。\n\n` +
                (toolTraceAcc.length > 0
                  ? `【已执行的工具调用】${[...new Set(toolTraceAcc)].join(', ')}\n\n`
                  : '') +
                `【任务回顾】${task.description}`,
              abortSignal: AbortSignal.any([
                ctx.controller.signal,
                AbortSignal.timeout(COMPLETION_TIMEOUT_MS),
              ]),
              temperature:
                thinkingOptions.temperature ??
                temperatureForIdeComposerMode('team'),
              ...(thinkingOptions.providerOptions
                ? { providerOptions: thinkingOptions.providerOptions }
                : {}),
              ...(thinkingOptions.maxOutputTokens
                ? { maxOutputTokens: thinkingOptions.maxOutputTokens }
                : resolution.maxOutputTokens
                  ? { maxOutputTokens: resolution.maxOutputTokens }
                  : {}),
            }),
          { signal: ctx.controller.signal },
        );
        const wrapUpText = extractNarrative(wrapUp.text);
        // info 专家任务收尾调用 usage 统计（非流式调用此前不计费）
        recordTeamGenerateUsage({
          res: wrapUp,
          modelId: resolution.config.modelId,
          threadId: ctx.record.threadId,
          vendorId: resolution.config.vendorId,
        });
        if (wrapUpText) {
          // info 过程旁白与收尾结论都保留（全量文本 result 语义），结论在后
          result = result
            ? `${result}\n\n---\n\n【最终结论】\n${wrapUpText}`
            : wrapUpText;
        }
      }
    } catch (err) {
      // info 收尾失败不吞掉已有过程文本；中止场景直接落原文本
      if (!ctx.controller.signal.aborted) {
        aiLogger.warn(
          `[ide-team] 专家「${expert.name}」收尾生成失败: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    result = result || '（无输出）';
    // info 升级即失败语义（per-task escalation 局部变量语义）：按 taskId 精确匹配本任务新增的升级记录，
    // info 并发批内其他专家/peer 咨询 completion 的升级不会串扰本任务判定
    const escalatedSelf = ctx.escalations
      .slice(escalationMark)
      .some((r) => r.taskId === task.id);
    if (escalatedSelf) {
      task.status = 'pending';
      task.result =
        `${result}\n\n---\n\n【已升级上报 Team Lead，等待重规划处置】`.trim();
      persistRecord(ctx.record);
      pushTeamEvent(ctx, {
        type: 'team_expert_progress',
        taskId: task.id,
        expertId: expert.id,
        message: '已升级上报 Team Lead，等待重规划处置',
        teamRoleScope: scope,
      });
      return result;
    }
    task.status = 'completed';
    task.result = result;
    // info 专家完整输出归档（恢复链路详情面板重建 workflow 用）
    task.transcript = [result];
    // 任务板完成（CAS revision 由 claim 时更新后的值携带）
    await completeBoardTask(ctx, task);
    persistRecord(ctx.record);
    pushTeamEvent(ctx, {
      type: 'team_expert_done',
      taskId: task.id,
      expertId: expert.id,
      success: true,
      result,
    });
    return result;
  } catch (err) {
    const aborted = ctx.controller.signal.aborted;
    const message = aborted
      ? 'Aborted by user.'
      : err instanceof Error
        ? err.message
        : String(err);
    // info 用户中止时任务保持 in_progress（cancelTeamSession 统一收尾）；业务失败标 failed
    if (!aborted) {
      task.status = 'failed';
      task.result = message;
      // info 失败原因归档（恢复链路详情可见）
      task.transcript = [message];
    }
    persistRecord(ctx.record);
    pushTeamEvent(ctx, {
      type: 'team_expert_done',
      taskId: task.id,
      expertId: expert.id,
      success: false,
      result: message,
    });
    // info 失败/中止路径补推带 scope 的终态事件（专家 done/error 均带 scope）：
    // info 渲染层专家工作流 awaitingReply/streaming 依赖 scope done/error 收尾，缺失会永挂「进行中」
    pushIdeChatEvent(
      ctx.yunaWinId,
      aborted
        ? { type: 'done' as const, threadId: ctx.record.threadId, text: '', teamRoleScope: scope }
        : { type: 'error' as const, threadId: ctx.record.threadId, message, teamRoleScope: scope },
    );
    return null;
  }
}

/** lead 计划生成 system prompt（注入实际专家清单，从源头避免 Lead 自创 expertId） */
function buildLeadPlanSystem(experts: IdeTeamExpert[]): string {
  // info 结构性排除 Lead：Lead 编排不承接执行任务
  const enabled = experts.filter(
    (e) => e.enabled !== false && e.roleType !== 'team_lead',
  );
  const roster = enabled
    .map(
      (e) =>
        `- expertId: ${e.id} | 名称: ${e.name} | 角色类型: ${e.roleType}` +
        `${e.assignmentKey ? ` | 分派键: ${e.assignmentKey}` : ''}` +
        `${e.summary?.trim() ? ` | 简介: ${e.summary.trim()}` : ''}`,
    )
    .join('\n');
  return [
    '你是 IDE 团队的 Team Lead。分析用户需求并拆解为专家分工执行的任务计划。',
    ...(roster
      ? [
          '【可用专家清单】expertId 必须从以下清单中原样选择，禁止自创：',
          roster,
        ]
      : []),
    '只输出一个 JSON 对象（禁止 markdown 代码块包裹），形状：',
    '{"summary": string, "tasks": [{"expertId": string, "expertName": string, "roleType": "frontend"|"backend"|"qa"|"reviewer"|"custom", "kind": "discuss"|"deliver", "task": string, "dependencies": string[], "acceptanceCriteria": string[]}]}',
    '若用户请求根本不需要团队执行（纯问候、闲聊、可一句话直答的简单问题），输出直答对象：{"mode": "answer", "text": "你的完整答复"}，tasks 省略。',
    '若需求存在无法自行合理假设的关键决策（技术选型未定/范围/优先级不明），输出澄清对象：{"mode": "clarify", "text": "向用户提出的一个澄清问题"}，tasks 省略；其余情况一律输出任务计划。',
    'kind：discuss=纯讨论/调研/方案分析类任务（专家只读分析不改文件，产出观点/权衡/风险/建议）；deliver=需要产出或修改交付物（代码/配置/脚本/文档）。缺省 deliver。',
    'kind 判定对齐用户意图：用户在要思路/想法/方案对比/头脑风暴（"给我一点思路""有什么想法""你觉得""方向""options"）时，所有任务必须为 discuss，禁止直接派 deliver 写码；用户明确要求实现/修复/交付（"帮我实现""写一下""修一下""build""fix"）或已确认此前的讨论方案时，才用 deliver。',
    'acceptanceCriteria 尽量给出具体可判定的验收标准并显式声明 dependencies；discuss 类任务的验收标准描述「期望专家发表什么观点」（如「列出 3 种方案并比较优劣」），而非交付物。',
    '分派前可用只读工具（read_file/glob/grep）核实关键假设，避免基于过时信息拆分任务。',
    '绝不要为了推进流程而硬凑前后端分工；按真实需求决定是否需要多专家。',
    '持续综合各专家进度、调和专家间观点冲突，保证最终交付是单一连贯的整体；用户中途干预或要求重排优先级时，立即调整当前计划。',
    // info 编排原则（team 模式块）：相互独立的任务应当并行分派（调度器按依赖图并发执行），
    // 仅存在真实依赖关系的任务才串行排队——避免 Lead 习惯性全串行拖慢整体交付
    '相互独立（无依赖关系）的任务应当并行分派，仅真正存在依赖的任务才通过 dependencies 串行排队。',
    '全部叙述、任务文案与验收标准使用与用户请求一致的语言（默认中文），技术名词/标识符/命令保持原文。',
    roster
      ? 'expertId 必须使用上方清单中的 expertId 原文；'
      : 'expertId 使用稳定英文标识（如 frontend-1）；',
    'dependencies 引用其他任务在数组中的下标（如 "0"、"1"）；',
    '简单需求拆 1-2 个任务，复杂需求不超过 5 个；每个任务描述具体可执行。',
  ].join('\n');
}

/**
 * 从 lead 输出构建任务列表（依赖 index → 任务 id 映射，越界/自引用剔除）
 * @param plan 解析后的 lead 计划
 * @param revision 当前修订轮次（任务 id 前缀）
 */
function buildTasksFromPlan(plan: LeadPlanJson, revision: number): TeamCoreTask[] {
  const rawTasks = Array.isArray(plan.tasks) ? plan.tasks : [];
  const tasks: TeamCoreTask[] = rawTasks.map((t, i) => ({
    id: makeTaskId(revision, i + 1),
    expertId: String(t.expertId ?? `expert-${i + 1}`),
    expertName: String(t.expertName ?? t.expertId ?? `专家${i + 1}`),
    roleType: toRoleType(t.roleType),
    description: String(t.task ?? t.description ?? '').trim() || `任务 ${i + 1}`,
    status: 'pending',
    dependencies: [],
    ...(String(t.kind ?? '') === 'discuss' ? { kind: 'discuss' as const } : {}),
    ...(Array.isArray(t.acceptanceCriteria) && t.acceptanceCriteria.length > 0
      ? { acceptanceCriteria: t.acceptanceCriteria.map(String) }
      : {}),
  }));
  // info 依赖下标 → 任务 id 映射
  for (let i = 0; i < tasks.length; i += 1) {
    const rawDeps = rawTasks[i]?.dependencies ?? [];
    tasks[i].dependencies = rawDeps
      .map((d) => {
        const idx = Number(d);
        return Number.isInteger(idx) && idx >= 0 && idx < tasks.length && idx !== i
          ? tasks[idx].id
          : null;
      })
      .filter((d): d is string => d !== null);
  }
  return tasks;
}

/**
 * 把本轮 Lead 计划任务写入 IDE 侧 Team Core 任务板，建立内部 taskId → 板内 (taskId, revision) 映射。
 * 失败只记日志不阻塞执行（任务板是持久权威，执行记录仍以本记录可恢复）。
 */
async function initTeamBoardForRound(
  ctx: TeamRuntimeContext,
): Promise<{ teamId: string; byTaskId: Record<string, { taskId: string; revision: number }> } | undefined> {
  try {
    const members: ExpertTeamMember[] = (ctx.settings.experts ?? [])
      .filter((e) => e.enabled !== false)
      .map((e) => ({ id: e.id, name: e.name, isLead: e.roleType === 'team_lead', instructions: e.summary }));
    const lead = members.find((m) => m.isLead) ?? members[0];
    const planTasks: ExpertPlanTask[] = ctx.record.tasks.map((t) => ({
      key: t.id,
      title: t.expertName ? `${t.expertName}：${t.description.slice(0, 40)}` : t.description.slice(0, 40),
      description: t.description,
      dependsOn: t.dependencies,
      expertId: t.expertId,
    }));
    const board = await initExpertTeamBoard({
      threadId: ctx.record.threadId,
      workspace: ctx.workspaceRoot ?? '',
      members: members.length ? members : [{ id: 'lead', name: 'lead', isLead: true }],
      planTasks,
    });
    const byTaskId: Record<string, { taskId: string; revision: number }> = {};
    for (const t of ctx.record.tasks) {
      const boardTaskId = board.byKey[t.id];
      const found = board.tasks.find((x) => x.id === boardTaskId);
      if (boardTaskId && found) byTaskId[t.id] = { taskId: boardTaskId, revision: found.revision };
    }
    void lead;
    return { teamId: board.teamId, byTaskId };
  } catch (e) {
    aiLogger.warn(`[ide-team] 初始化 Team Core 任务板失败（不阻塞执行）: ${e instanceof Error ? e.message : String(e)}`);
    return undefined;
  }
}

/** 专家认领任务（Team Core CAS）：返回新 revision 或 null（认领失败时任务不应继续执行） */
async function claimBoardTask(
  ctx: TeamRuntimeContext,
  task: TeamCoreTask,
): Promise<number | null> {
  const bind = ctx.board?.byTaskId[task.id];
  if (!bind) return null;
  const r = await claimExpertTask({
    teamId: ctx.board!.teamId,
    expertId: task.expertId,
    taskId: bind.taskId,
    expectedRevision: bind.revision,
  });
  if (!r.ok) {
    aiLogger.warn(`[ide-team] 任务板认领被拒（${task.id}）: ${r.error}`);
    return null;
  }
  bind.revision = r.task.revision;
  return r.task.revision;
}

/** 专家完成任务（Team Core CAS） */
async function completeBoardTask(ctx: TeamRuntimeContext, task: TeamCoreTask): Promise<void> {
  const bind = ctx.board?.byTaskId[task.id];
  if (!bind) return;
  const r = await completeExpertTask({
    teamId: ctx.board!.teamId,
    expertId: task.expertId,
    taskId: bind.taskId,
    expectedRevision: bind.revision,
  });
  if (r.ok) {
    bind.revision = r.task.revision;
  } else {
    aiLogger.warn(`[ide-team] 任务板完成被拒（${task.id}）: ${r.error}`);
  }
}
/** 推送全部任务卡片（team_task_created） */
function pushTaskCreatedEvents(ctx: TeamRuntimeContext): void {
  for (const task of ctx.record.tasks) {
    pushTeamEvent(ctx, {
      type: 'team_task_created',
      task: {
        id: task.id,
        expertId: task.expertId,
        ...(task.expertAssignmentKey ? { expertAssignmentKey: task.expertAssignmentKey } : {}),
        expertName: task.expertName,
        roleType: task.roleType,
        description: task.description,
        status: task.status,
        dependencies: task.dependencies,
        ...(task.acceptanceCriteria ? { acceptanceCriteria: task.acceptanceCriteria } : {}),
      },
    });
  }
}

/** 提案任务列表视图（team_plan_proposed / team_plan_revised 载荷用） */
function proposalTasksView(tasks: TeamCoreTask[]): Array<Record<string, unknown>> {
  return tasks.map((t) => ({
    ...(t.id ? { id: t.id } : {}),
    expertId: t.expertId,
    expert: t.expertId,
    expertName: t.expertName,
    roleType: t.roleType,
    task: t.description,
    dependencies: t.dependencies,
    ...(t.acceptanceCriteria ? { acceptanceCriteria: t.acceptanceCriteria } : {}),
  }));
}

/** 时间线落库条目上限（防长会话无限增长；超限裁剪最老条目） */
const TEAM_TIMELINE_MAX_ENTRIES = 200;

/**
 * 追加时间线落库条目（按 id 去重；超限裁剪最老）
 */
function appendTeamTimelineEntry(
  record: IdeTeamSessionRecord,
  entry: TeamTimelineRecordEntry,
): void {
  if (!Array.isArray(record.timeline)) {
    record.timeline = [];
  }
  if (record.timeline.some((e) => e.id === entry.id)) {
    return;
  }
  record.timeline = [...record.timeline, entry].slice(-TEAM_TIMELINE_MAX_ENTRIES);
}

/**
 * 同步任务卡时间线条目（每个任务幂等落一条；规划/修订后调用）
 */
function syncTaskTimelineEntries(record: IdeTeamSessionRecord): void {
  for (const task of record.tasks) {
    appendTeamTimelineEntry(record, {
      id: `team-task-card-${task.id}`,
      kind: 'task_card',
      taskId: task.id,
    });
  }
}

/**
 * 推送提案并挂起等待审批
 * @returns 审批决定；免审批直接返回 approved；abort 时返回 aborted 标记（上层终止状态机）
 */
async function proposeAndWaitApproval(ctx: TeamRuntimeContext): Promise<ApprovalDecision> {
  // info 入口 abort 守卫：已中止的会话不再推送新提案/落库 pendingProposalId
  // （否则 cancelled 会话被提案事件覆盖渲染层状态，产生「自我续命」循环）
  if (ctx.controller.signal.aborted) {
    return { approved: false, aborted: true };
  }
  const proposalId = makeProposalId();
  ctx.record.pendingProposalId = proposalId;
  // info 时间线落库：提案卡 + 任务卡（恢复后渲染层重建时间线；fallback 不再生成 plan 卡，必须落库）
  syncTaskTimelineEntries(ctx.record);
  appendTeamTimelineEntry(ctx.record, {
    id: `team-plan-proposal-${proposalId}`,
    kind: 'plan_proposal',
    proposalId,
  });
  persistRecord(ctx.record);
  pushTeamEvent(ctx, {
    type: 'team_plan_proposed',
    proposalId,
    summary: ctx.record.planSummary,
    tasks: proposalTasksView(ctx.record.tasks),
    // info 预检结果随提案下发（preflightSummary/preflightVerdict；用户审批时可见）
    ...(ctx.record.preflightVerdict
      ? { preflightVerdict: ctx.record.preflightVerdict }
      : {}),
    ...(ctx.record.preflightSummary
      ? { preflightSummary: ctx.record.preflightSummary }
      : {}),
  });

  if (ctx.settings.requirePlanApproval === false) {
    // info 免审批：显式关闭审批门控才自动批准（缺省/true 均需审批）
    pushTeamEvent(ctx, { type: 'team_plan_decision', proposalId, approved: true });
    return { approved: true };
  }

  // info 挂起等待渲染层 team:planApprovalRespond resolve；abort 时立即放行避免状态机悬挂；
  // info 600s 超时兜底：渲染层重载/事件丢失时 Promise 无限挂起会卡死状态机，超时按未批准放行
  const decision = await new Promise<ApprovalDecision>((resolve) => {
    let settled = false;
    const finish = (d: ApprovalDecision): void => {
      if (!settled) {
        settled = true;
        resolve(d);
      }
    };
    const onAbort = () => {
      pendingApprovals.delete(proposalId);
      clearTimeout(timer);
      // info aborted 标记：上层区分「用户驳回」与「中止」，中止不再走修订续命
      finish({ approved: false, aborted: true });
    };
    const timer = setTimeout(() => {
      pendingApprovals.delete(proposalId);
      ctx.controller.signal.removeEventListener('abort', onAbort);
      // info 超时语义 = 中止（非用户驳回）：aborted 走上层 cancelTeamSession 终态，
      // 不以「自动放行」文案驱动驳回→修订的无监督重规划（审批超时终止语义）
      finish({
        approved: false,
        aborted: true,
        feedbackText: '计划审批超时（600 秒无响应），会话已终止；如需继续请重新发起。',
      });
    }, COMPLETION_TIMEOUT_MS);
    if (ctx.controller.signal.aborted) {
      onAbort();
      return;
    }
    ctx.controller.signal.addEventListener('abort', onAbort, { once: true });
    pendingApprovals.set(proposalId, {
      threadId: ctx.record.threadId,
      proposalId,
      resolve: (approved, feedbackText) => {
        clearTimeout(timer);
        ctx.controller.signal.removeEventListener('abort', onAbort);
        finish({ approved, feedbackText });
      },
    });
    // info 提案挂起即推送团队快照同步（采用 agent_session_sync 机制）：渲染层事件链路
    // 漂移（如窗口重载后订阅失效）时按 pendingProposalId 漂移检测重建审批卡，消除陈旧卡
    pushIdeChatEvent(ctx.yunaWinId, {
      type: 'team_session_sync',
      threadId: ctx.record.threadId,
      teamSession: getIdeTeamSessionSnapshot(ctx.record.threadId),
    });
  });
  ctx.record.pendingProposalId = null;
  persistRecord(ctx.record);
  pushTeamEvent(ctx, {
    type: 'team_plan_decision',
    proposalId,
    approved: decision.approved,
  });
  return decision;
}

/**
 * 验收标准格式化（空列表占位）
 * @param criteria 验收标准列表
 */
function formatAcceptanceCriteria(criteria?: string[]): string {
  const list = (criteria ?? []).map((item) => `- ${item}`);
  return list.length > 0 ? list.join('\n') : '- (none provided)';
}

/**
 * 已完成任务产出上下文（任务块 + 产出 2200 截断）
 * @param tasks 任务列表（仅取 completed）
 */
function buildCompletedTaskContext(tasks: TeamCoreTask[]): string {
  const completed = tasks.filter((t) => t.status === 'completed');
  if (completed.length === 0) {
    return 'None.';
  }
  return completed
    .map((task) =>
      [
        `### ${task.expertName} (${task.roleType})`,
        `Task: ${task.description}`,
        `Status: ${task.status}`,
        'Output:',
        clampTeamPacketText(task.result, TEAM_HANDOFF_TEXT_LIMIT),
      ].join('\n'),
    )
    .join('\n\n');
}

/**
 * lead 生成修订计划（驳回反馈驱动；team_plan_revised 推送 + 任务列表替换）
 * @returns 'revised' 重规划成功；'done' lead 判定无需续做；'failed' 重规划失败
 */
async function runLeadRevision(
  ctx: TeamRuntimeContext,
  lead: IdeTeamExpert,
  feedbackText?: string,
  /** kept 的 failed/revision 是否重置为 pending（评审重规划 true；升级重规划 false） */
  resetKeptFailed = true,
): Promise<'revised' | 'done' | 'failed'> {
  // info 入口 abort 守卫：中止后的修订不再发起 LLM 调用（abort 语义 = 彻底终止，非驳回）
  if (ctx.controller.signal.aborted) {
    return 'failed';
  }
  const currentTasks = ctx.record.tasks
    .map((t) => `- [${t.id}] ${t.expertName}（${t.status}）: ${t.description}`)
    .join('\n');
  // info 线程历史 + 澄清后请求并入重规划上下文（planningMessages 累积语义）
  const historySection = ctx.record.threadHistoryText?.trim()
    ? `【线程对话历史】\n${clampTeamPacketText(ctx.record.threadHistoryText.trim(), 20_000)}\n\n`
    : '';
  // info 已完成任务产出入包（appendPlannerReviewRevisionMessage 的 buildCompletedTaskContext
  // info 注入）：lead 不知哪些已完成会改写已完成任务描述 → 被判新增而重跑已完成工作
  const completedContext = buildCompletedTaskContext(ctx.record.tasks);
  const completedSection =
    completedContext !== 'None.'
      ? `【已完成任务产出】\n${completedContext}\n\n`
      : '';
  const raw = await runExpertCompletion(
    ctx,
    lead,
    buildLeadPlanSystem(ctx.settings.experts ?? []),
    `${historySection}` +
      `${await buildTeamKnowledgeBaseSection(ctx.record.knowledgeBaseIds)}` +
      `【原始用户请求】\n${clampTeamPacketText(ctx.record.clarifiedUserRequest ?? ctx.record.originalUserRequest)}\n\n` +
      `【原计划】\n${ctx.record.planSummary}\n\n【当前任务】\n${currentTasks}\n\n` +
      completedSection +
      `【重规划输入】\n${feedbackText?.trim() || '用户未给出具体理由，请优化计划。'}\n\n` +
      '请输出修订后的 JSON 计划（形状同原计划；不需要修改的任务保持 task 描述原文；已完成任务保持原样不要重做）。\n' +
      '若评审/升级反馈表明无需再派任务（已完成成果足以满足需求），直接输出 {"mode": "done"}，不再拆解任务。',
    // info 重规划步数与专家同档（重规划走完整 agent loop；3 步只读探查不够拆准计划）
    undefined,
    {
      maxSteps: resolveExpertMaxSteps(),
      affinityRole: teamLeadAffinityRole(ctx.record.threadId),
    },
  );
  // info 修订后 abort 守卫：LLM 调用期间被中止（raw 可能为完成结果）时不得继续推修订事件
  if (ctx.controller.signal.aborted) {
    return 'failed';
  }
  // info 重规划时 lead 判定无需续做 → 直接进入汇总交付当前成果，而非失败兜底空转修订轮
  if (/"mode"\s*:\s*"done"/i.test(raw ?? '')) {
    return 'done';
  }
  const planJson = raw ? parseLeadPlan(raw) : null;
  if (!planJson || !Array.isArray(planJson.tasks) || planJson.tasks.length === 0) {
    return 'failed';
  }
  // info 修订候选构建 + diff（kept 保留 id 与状态；added 重建 id）
  const revisedCandidates: RevisionCandidateTask[] = planJson.tasks.map((t) => ({
    expertId: String(t.expertId ?? 'unknown'),
    expertName: String(t.expertName ?? t.expertId ?? '专家'),
    roleType: toRoleType(t.roleType),
    task: String(t.task ?? t.description ?? '').trim(),
    dependencies: Array.isArray(t.dependencies) ? t.dependencies.map(String) : [],
    ...(String(t.kind ?? '') === 'discuss' ? { kind: 'discuss' as const } : {}),
    ...(Array.isArray(t.acceptanceCriteria)
      ? { acceptanceCriteria: t.acceptanceCriteria.map(String) }
      : {}),
  }));
  const diff = diffRevisionTasks(ctx.record.tasks, revisedCandidates);
  const keptSet = new Set(diff.keptTaskIds);
  // info 终态任务恒保留（升级/评审重规划队列清理仅删非终态）：lead 改写已完成任务
  // info 描述会让 diff（expertId::描述 匹配键）误判 removed，其产出从任务表与最终汇总中消失
  const keptTasks = ctx.record.tasks.filter(
    (t) => keptSet.has(t.id) || t.status === 'completed',
  );
  // info kept 的 revision（需返工）/failed 任务被 lead 原样保留时重置为 pending：
  // info computeReadyTasks 只调度 pending，不重置则「返工/重跑」意图静默失效（任务永不再执行，
  // 评审轮次空转至修订上限）；升级重规划路径不重置 failed（仅评审重规划重置）
  if (resetKeptFailed) {
    for (const kept of keptTasks) {
      if (kept.status === 'revision' || kept.status === 'failed') {
        kept.status = 'pending';
        kept.result = undefined;
      }
    }
  } else {
    for (const kept of keptTasks) {
      if (kept.status === 'revision') {
        kept.status = 'pending';
        kept.result = undefined;
      }
    }
  }
  // info 新增 id 唯一性保障：escalation/评审重规划不递增 revisions，序号可能与 kept 任务撞车
  // info （如保留 rev1-t3 再新增 2 个会产出重复 rev1-t3）→ 以既有 id 全集去重递增
  const existingIds = new Set(ctx.record.tasks.map((x) => x.id));
  const addedTasks: TeamCoreTask[] = diff.addedTasks.map((t, i) => {
    let seq = keptTasks.length + i + 1;
    let id = makeTaskId(ctx.record.revisions + 1, seq);
    while (existingIds.has(id)) {
      seq += 1;
      id = makeTaskId(ctx.record.revisions + 1, seq);
    }
    existingIds.add(id);
    return {
    id,
    expertId: t.expertId,
    expertName: t.expertName ?? t.expertId,
    roleType: t.roleType ?? 'custom',
    description: t.task,
    status: 'pending',
    dependencies: [],
    ...(t.kind === 'discuss' ? { kind: 'discuss' as const } : {}),
    ...(t.acceptanceCriteria ? { acceptanceCriteria: t.acceptanceCriteria } : {}),
    };
  });
  // info 修订依赖保留：候选下标 → 任务 id 映射，kept 复用旧 id、added 分配新 id
  const keptIdByKey = new Map(
    keptTasks.map((t) => [`${t.expertId}::${t.description.trim()}`, t.id] as const),
  );
  const rawIndexToId = new Map<number, string>();
  const addedWithRawDeps: Array<{ task: TeamCoreTask; rawDeps: string[] }> = [];
  let addedCursor = 0;
  for (let i = 0; i < revisedCandidates.length; i++) {
    const candidate = revisedCandidates[i];
    const keptId = keptIdByKey.get(`${candidate.expertId}::${candidate.task.trim()}`);
    if (keptId) {
      rawIndexToId.set(i, keptId);
      continue;
    }
    const added = addedTasks[addedCursor];
    addedCursor += 1;
    if (added) {
      rawIndexToId.set(i, added.id);
      addedWithRawDeps.push({ task: added, rawDeps: candidate.dependencies ?? [] });
    }
  }
  // info 新增任务依赖解析：修订计划下标 → 任务 id（两趟遍历支持前向引用，悬空/自引用剔除）
  for (const { task, rawDeps } of addedWithRawDeps) {
    task.dependencies = rawDeps
      .map((d) => rawIndexToId.get(Number(d)))
      .filter((d): d is string => Boolean(d) && d !== task.id);
  }
  // info 修订后依赖按 id 保留（kept 内有效依赖，悬空剔除）
  const validIds = new Set([...keptTasks, ...addedTasks].map((t) => t.id));
  for (const task of [...keptTasks, ...addedTasks]) {
    task.dependencies = task.dependencies.filter((d) => validIds.has(d) && d !== task.id);
  }
  ctx.record.tasks = [...keptTasks, ...addedTasks];
  ctx.record.planSummary = String(planJson.summary ?? '').trim() || ctx.record.planSummary;
  ctx.record.leaderMessage = ctx.record.planSummary;
  // info 时间线落库：修订卡 + 新增任务卡（恢复后渲染层重建时间线）
  const revisionId = makeRevisionId();
  syncTaskTimelineEntries(ctx.record);
  appendTeamTimelineEntry(ctx.record, {
    id: `team-plan-revision-${revisionId}`,
    kind: 'plan_revision',
    revisionId,
  });
  persistRecord(ctx.record);
  pushTeamEvent(ctx, {
    type: 'team_plan_revised',
    revisionId,
    summary: ctx.record.planSummary,
    reason: feedbackText?.trim() || '用户驳回',
    // info payload 只下发非终态任务（serializeTeamPlanTasks(pending)）：
    // info 全量下发会让渲染层把 kept 的 completed/failed/revision 任务重建为 pending 且清空产出
    tasks: proposalTasksView(
      ctx.record.tasks.filter(
        (t) => t.status !== 'completed' && t.status !== 'failed' && t.status !== 'revision',
      ),
    ),
    addedTaskIds: addedTasks.map((t) => t.id),
    removedTaskIds: diff.removedTaskIds,
    keptTaskIds: diff.keptTaskIds,
  });
  // info 重规划成功同步刷新计划摘要（渲染层 planSummary/leaderMessage 实时跟随修订）
  pushTeamEvent(ctx, { type: 'team_plan_summary', summary: ctx.record.planSummary });
  // info 升级记录在任何重规划成功后统一清空：评审/驳回修订路径不再残留已处置记录（采用 runEscalationReplan 语义）
  ctx.escalations = [];
  return 'revised';
}

/**
 * 为任务匹配承接专家（多级回退）：id 精确 → assignmentKey（大小写不敏感）→ roleType → 名称精确/包含
 * Lead 自创 id（如 frontend-1）时按分派键/角色/名称兜底命中，全落空才判失败
 * @param experts 团队专家列表（含禁用项，内部过滤）
 * @param task 待派发任务
 */
function findExpertForTask(
  experts: IdeTeamExpert[],
  task: Pick<TeamCoreTask, 'expertId' | 'expertName' | 'roleType'>,
): IdeTeamExpert | undefined {
  // info 结构性排除 Lead：Lead 编排不承接执行任务，匹配池不含 team_lead
  const enabled = experts.filter(
    (e) => e.enabled !== false && e.roleType !== 'team_lead',
  );
  const id = task.expertId.trim().toLowerCase();
  const name = task.expertName.trim().toLowerCase();
  const role = task.roleType.toLowerCase();
  return (
    enabled.find((e) => e.id.toLowerCase() === id) ??
    enabled.find((e) => (e.assignmentKey ?? '').toLowerCase() === id) ??
    enabled.find((e) => e.roleType.toLowerCase() === role) ??
    enabled.find((e) => e.name.toLowerCase() === name) ??
    (name
      ? enabled.find(
          (e) =>
            e.name.toLowerCase().includes(name) ||
            name.includes(e.name.toLowerCase()),
        )
      : undefined) ??
    // info 双向子串回退：roleType/分派键与计划引用互为子串也命中（防前缀/后缀变体漏配）
    enabled.find(
      (e) => e.roleType.toLowerCase().includes(role) || role.includes(e.roleType.toLowerCase()),
    ) ??
    enabled.find((e) => {
      const key = (e.assignmentKey ?? '').toLowerCase();
      return (key !== '' && (key.includes(id) || id.includes(key)));
    })
  );
}

/**
 * 升级重规划输入（七节升级注入；当批边界与兜底共用）
 * @param escalations 本轮升级记录
 */
function buildEscalationReplanFeedback(
  escalations: TeamEscalationRecord[],
): string {
  const escalationFeedback = escalations
    .map((record, i) =>
      [
        `### 升级 ${i + 1}：${record.expertName}（${record.roleType}）无法安全继续任务`,
        `【升级任务】${record.taskDescription || '（未知）'}`,
        `【原因】${record.escalation.reason}`,
        `【建议调整】${record.escalation.proposedChange}`,
        `【阻塞证据】${
          record.escalation.blockingEvidence.length > 0
            ? record.escalation.blockingEvidence.map((e) => `- ${e}`).join('\n')
            : '-（无）'
        }`,
      ].join('\n'),
    )
    .join('\n\n');
  // info 已完成任务产出由 runLeadRevision 统一注入（三路径共用，避免 escalation 路径重复入包）
  return `${escalationFeedback}\n\n请重规划剩余工作：保留已完成任务，仅修订未完成部分。`;
}

/**
 * escalation 当批即时重规划（独立预算 replan 预算控制次数）
 * 以全部升级记录 + 已完成产出为输入驱动 lead 修订；成功返回 true（任务表已重建）
 * @param lead Team Lead（修订执行者）
 */
async function runEscalationReplan(
  ctx: TeamRuntimeContext,
  lead: IdeTeamExpert,
): Promise<boolean> {
  // info completion 链路（评审/汇总非 lead 的 escalate，taskId='completion'）不入重规划输入：
  // info 其任务描述恒为空会污染注入文本，且评审发现的问题本就经 verdict/summary 走评审重规划通道
  const actionable = ctx.escalations.filter((r) => r.taskId !== 'completion');
  if (actionable.length === 0 || ctx.escalationReplanBudget <= 0) {
    return false;
  }
  transitionPhase(ctx, 'planning');
  ctx.escalationReplanBudget -= 1;
  const feedback = buildEscalationReplanFeedback(actionable);
  // info 升级明细在重规划成功后才清空：失败路径保留明细供日志与兜底 revision 说明引用
  // info 升级重规划不重置 kept failed（升级只规划剩余工作，failed 任务维持终态进汇总）
  const revised = await runLeadRevision(ctx, lead, feedback, false);
  // info 'done'：lead 判定无需再派任务 → 按升级已处置清空并继续执行/收尾（优雅收敛）
  if (revised === 'done' || revised === 'revised') {
    ctx.escalations = [];
    transitionPhase(ctx, 'executing');
    return revised === 'revised';
  }
  return false;
}

/**
 * executing 阶段 DAG 调度（就绪集并发，单批并发度接设置域 maxParallelExperts，缺省 3）
 * 单专家失败不中断 DAG：依赖失败级联取消下游 + 连续全失败批次熔断（三层降级）
 * escalation 当批边界即时重规划：批内出现升级且独立预算可用时，立即回流 planning 修订剩余工作
 */
async function executeDag(ctx: TeamRuntimeContext, lead: IdeTeamExpert): Promise<void> {
  const experts = ctx.settings.experts ?? [];
  // info round-robin 轮转游标（跨批次持久）
  let roundCursor = 0;
  // info 连续"整批全失败"计数（≥2 触发熔断，跳过剩余任务）
  let consecutiveFailedBatches = 0;
  const MAX_CONSECUTIVE_FAILED_BATCHES = 2;
  while (!ctx.controller.signal.aborted) {
    // info 依赖失败级联：前置任务 failed 的 pending 任务直接级联取消
    const failedIds = new Set(
      ctx.record.tasks.filter((t) => t.status === 'failed').map((t) => t.id),
    );
    if (failedIds.size > 0) {
      for (const task of ctx.record.tasks) {
        if (
          task.status === 'pending' &&
          task.dependencies.some((d) => failedIds.has(d))
        ) {
          task.status = 'failed';
          task.result = `前置任务失败，级联取消（依赖：${task.dependencies
            .filter((d) => failedIds.has(d))
            .join(', ')}）`;
          pushTeamEvent(ctx, {
            type: 'team_expert_done',
            taskId: task.id,
            expertId: task.expertId,
            success: false,
            result: task.result,
          });
        }
      }
      persistRecord(ctx.record);
    }
    // info blocked 观测状态同步：依赖未满足的 pending 显式标 blocked，依赖满足后解阻塞
    for (const change of syncBlockedStatus(ctx.record.tasks)) {
      pushTeamEvent(ctx, {
        type: 'team_task_status',
        taskId: change.taskId,
        expertId: change.expertId,
        status: change.status,
      });
    }
    const ready = computeReadyTasks(ctx.record.tasks);
    if (ready.length === 0) {
      // info 死锁兜底：仍有 pending/blocked 但无就绪（依赖无法满足/成环/悬空）→ 显式失败，避免静默悬挂
      const stuck = ctx.record.tasks.filter(
        (t) => t.status === 'pending' || t.status === 'blocked',
      );
      for (const task of stuck) {
        task.status = 'failed';
        task.result = 'Stuck: unresolvable dependency.';
        pushTeamEvent(ctx, {
          type: 'team_expert_done',
          taskId: task.id,
          expertId: task.expertId,
          success: false,
          result: task.result,
        });
      }
      if (stuck.length > 0) {
        persistRecord(ctx.record);
        aiLogger.warn(`[ide-team] ${stuck.length} 个任务依赖无法满足，已显式失败`);
      }
      break;
    }
    // info 策略调度：缺省 dependency-first（依赖优先），仅显式 fifo 走拓扑序
    const strategy = ctx.settings.taskSchedulingStrategy ?? 'dependency-first';
    if (strategy !== 'fifo') {
      const loads: Record<string, number> = {};
      for (const t of ctx.record.tasks) {
        if (t.status === 'in_progress') {
          loads[t.expertId] = (loads[t.expertId] ?? 0) + 1;
        }
      }
      // info 增强上下文：全量任务图（BFS 间接下游）+ 专家画像（关键词亲和度）
      const { ranked, nextCursor } = rankReadyTasks(ready, strategy, loads, {}, roundCursor, {
        allTasks: ctx.record.tasks,
        specialists: experts,
      });
      roundCursor = nextCursor;
      ready.length = 0;
      ready.push(...ranked);
    } else {
      // info 拓扑序消费就绪集（依赖浅的任务优先）
      const order = topoSortTasks(ctx.record.tasks).map((t) => t.id);
      ready.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    }
    // info 单批并发度接设置域（maxParallelExperts）；无效配置（0/负数/NaN）回退缺省 3（语义）
    const rawParallel = Math.floor(Number(ctx.settings.maxParallelExperts));
    const maxParallel =
      Number.isFinite(rawParallel) && rawParallel > 0 ? rawParallel : 3;
    const batch = ready.slice(0, maxParallel);
    // info 整批全失败计数（找不到专家/执行异常均计入）
    let batchFailedCount = 0;
    // info 批内升级任务集（当批边界触发即时重规划；升级经由 escalate_to_lead 工具记录）
    const escalatedInBatch: TeamCoreTask[] = [];
    // info abort 竞速：中止信号触发时立即退出批等待，
    // info 不被传输层重试间隙悬挂；后台任务收尾由 signal 传播与 cancel 路径负责
    const batchWork = Promise.all(
      batch.map(async (task) => {
        // info 多级回退匹配：Lead 自创 expertId 时按分派键/角色/名称/子串兜底；
        // info 全部未命中时降级派给首个可用专家（不因 id 引用偏差而废任务），无任何可用专家才判失败
        const fallbackEnabled = experts.filter(
          (e) => e.enabled !== false && e.roleType !== 'team_lead',
        );
        const expert = findExpertForTask(experts, task) ?? fallbackEnabled[0];
        if (!expert) {
          const available = experts
            .filter((e) => e.enabled !== false)
            .map((e) => e.id)
            .join(', ');
          task.status = 'failed';
          task.result = `找不到承接专家 ${task.expertId}（可用专家：${available || '无'}）`;
          persistRecord(ctx.record);
          pushTeamEvent(ctx, {
            type: 'team_expert_done',
            taskId: task.id,
            expertId: task.expertId,
            success: false,
            result: task.result,
          });
          batchFailedCount += 1;
          return;
        }
        // info 升级检测（竞态安全）：并发批内按 taskId 精确匹配本任务新增的升级记录
        const escalationMark = ctx.escalations.length;
        const ok = await runExpertTask(ctx, task, expert);
        const escalated = ctx.escalations
          .slice(escalationMark)
          .some((r) => r.taskId === task.id);
        if (escalated) {
          escalatedInBatch.push(task);
        }
        // info 升级任务按失败语义计入批次失败（false）
        if (escalated || (ok === null && task.status === 'failed')) {
          batchFailedCount += 1;
        }
      }),
    );
    const abortPromise = new Promise<never>((_, reject) => {
      if (ctx.controller.signal.aborted) {
        reject(new DOMException('Aborted', 'AbortError'));
        return;
      }
      ctx.controller.signal.addEventListener(
        'abort',
        () => reject(new DOMException('Aborted', 'AbortError')),
        { once: true },
      );
    });
    await Promise.race([batchWork, abortPromise]).catch((err) => {
      // info abort 竞速命中：吞掉中止错误回到循环顶（while 条件退出）；其余错误照常抛出
      if (!(err instanceof Error && err.name === 'AbortError')) {
        throw err;
      }
    });
    // info 当批边界即时重规划（不等整批 DAG 跑完）：升级 + 剩余 pending 一起作为修订输入
    if (escalatedInBatch.length > 0 && !ctx.controller.signal.aborted) {
      // info 升级即失败语义：升级任务回 pending（探查产出已保留），由重规划决定重跑/移除/兜底
      for (const task of escalatedInBatch) {
        if (task.status !== 'pending') {
          task.status = 'pending';
        }
      }
      persistRecord(ctx.record);
      const replanned = await runEscalationReplan(ctx, lead);
      if (replanned) {
        // info 任务表已按修订计划重建；重置熔断计数（重规划成功清零语义）
        consecutiveFailedBatches = 0;
        continue;
      }
      // info 兜底（重规划失败/预算耗尽）：升级任务标 revision 终态（渲染层 amber 徽章可观测）
      const note =
        'Escalation could not trigger a replan (budget exhausted or replan failed). Kept for lead synthesis.';
      for (const task of escalatedInBatch) {
        if (task.status === 'pending') {
          task.status = 'revision';
          task.result = task.result
            ? `${task.result}\n\n---\n\n${note}`
            : note;
          pushTeamEvent(ctx, {
            type: 'team_expert_done',
            taskId: task.id,
            expertId: task.expertId,
            success: false,
            status: 'revision',
            result: task.result,
          });
        }
      }
      persistRecord(ctx.record);
      aiLogger.warn(
        `[ide-team] 升级重规划未执行（预算=${ctx.escalationReplanBudget}），${escalatedInBatch.length} 个任务标 revision`,
      );
      // info 阶段回位（重规划失败时已停在 planning，继续调度需回执行态展示）
      transitionPhase(ctx, 'executing');
    }
    // info 熔断：连续整批全失败 → 跳过剩余 pending
    consecutiveFailedBatches =
      batchFailedCount === batch.length ? consecutiveFailedBatches + 1 : 0;
    if (consecutiveFailedBatches >= MAX_CONSECUTIVE_FAILED_BATCHES) {
      const fallback =
        'Skipped due to repeated specialist failures (team circuit breaker triggered).';
      for (const task of ctx.record.tasks) {
        if (task.status === 'pending') {
          task.status = 'failed';
          task.result = fallback;
          pushTeamEvent(ctx, {
            type: 'team_expert_done',
            taskId: task.id,
            expertId: task.expertId,
            success: false,
            result: fallback,
          });
        }
      }
      persistRecord(ctx.record);
      aiLogger.warn('[ide-team] 连续整批失败触发熔断，剩余任务已跳过');
      break;
    }
  }
}

/**
 * 两道评审（planReviewer → deliveryReviewer）
 * @returns 评审摘要列表
 */
async function runReviews(ctx: TeamRuntimeContext): Promise<string[]> {
  const summaries: string[] = [];
  const tasks = ctx.record.tasks;
  const isPureDiscuss =
    tasks.length > 0 && tasks.every((t) => t.kind === 'discuss');
  const failedCount = tasks.filter((t) => t.status === 'failed').length;
  const revisionCount = tasks.filter((t) => t.status === 'revision').length;
  /** 确定性兜底判定（LLM 评审缺席/纯讨论场景）：failed+revision 计数 */
  const applyFallbackVerdict = (note: string): void => {
    const needsRevision = failedCount + revisionCount > 0;
    ctx.record.reviewVerdict = needsRevision ? 'revision_needed' : 'approved';
    ctx.record.reviewSummary = needsRevision
      ? `Review: ${failedCount + revisionCount} task(s) failed. ${note}`.trim()
      : note;
    pushTeamEvent(ctx, {
      type: 'team_review',
      verdict: needsRevision ? 'revision_needed' : 'approved',
      summary: ctx.record.reviewSummary,
    });
    if (ctx.record.reviewSummary) {
      summaries.push(ctx.record.reviewSummary);
    }
  };
  // info 纯讨论计划跳过 LLM 评审：讨论产出无实现可评审，
  // info 走 LLM 评审易触发最多 2 轮评审重规划空转；确定性兜底判定
  if (isPureDiscuss) {
    applyFallbackVerdict('讨论完成，无需交付评审。');
    return summaries;
  }
  const reviewer = ctx.settings.deliveryReviewer;
  // info 无交付评审员：确定性兜底（else 分支），不再让 planReviewer 越权充当交付评审
  if (!reviewer || ctx.controller.signal.aborted) {
    applyFallbackVerdict('（未配置交付评审专家，按任务终态判定）');
    return summaries;
  }
  // info 评审任务包（验收标准 + 产出 2200 截断）
  {
    const taskSummary = tasks
      .map((t) =>
        [
          `### ${t.expertName} (${t.roleType}) - ${t.status}`,
          `Task: ${t.description}`,
          `Acceptance Criteria:\n${formatAcceptanceCriteria(t.acceptanceCriteria)}`,
          'Output:',
          clampTeamPacketText(t.result, TEAM_HANDOFF_TEXT_LIMIT),
        ].join('\n'),
      )
      .join('\n\n');
    const review = await runExpertCompletion(
      ctx,
      reviewer,
      buildExpertSystemPrompt(reviewer),
      teamPromptText(
        'team.reviewer.system',
        `你是 ${reviewer.name}，本次团队协作的交付评审人。请评审各专家产出的正确性、回归风险与质量。`,
        { reviewerName: reviewer.name },
      ) +
        '\n\n' +
        // info 澄清后需求优先（effectiveUserText 全链路传播）：澄清过的关键决策评审员必须可见
        `【用户需求】\n${clampTeamPacketText(ctx.record.clarifiedUserRequest ?? ctx.record.originalUserRequest)}\n\n` +
        `【计划摘要】\n${clampTeamPacketText(ctx.record.planSummary)}\n\n` +
        `【专家产出】\n${taskSummary || '（无专家产出）'}\n\n` +
        '评审结论行必须以 "### Verdict: APPROVED" 或 "### Verdict: NEEDS_REVISION" 开头，随后给出评审摘要。',
      reviewer.allowedTools,
      // info 步数与专家同档：交付评审需逐任务读码核对产出，3 步小预算核不全即下 verdict
      {
        maxSteps: resolveExpertMaxSteps(),
        affinityRole: teamReviewAffinityRole(ctx.record.threadId),
      },
    );
    // info verdict 锚定解析（### Verdict: 行首匹配，避免摘要正文误触发）+ failed 任务兜底
    const needsRevision =
      parseReviewVerdict(review ?? '') === 'revision_needed' ||
      failedCount > 0;
    // info 评审结果落库（恢复链路快照下发）
    ctx.record.reviewVerdict = needsRevision ? 'revision_needed' : 'approved';
    ctx.record.reviewSummary =
      review?.trim() ||
      (failedCount > 0
        ? `Review: ${failedCount} task(s) failed.`
        : '评审通过');
    pushTeamEvent(ctx, {
      type: 'team_review',
      verdict: needsRevision ? 'revision_needed' : 'approved',
      summary: ctx.record.reviewSummary,
    });
    if (ctx.record.reviewSummary) {
      summaries.push(ctx.record.reviewSummary);
    }
  }
  return summaries;
}

/**
 * lead 汇总（synthesizing 阶段；team_lead_final 推送）
 * @returns 最终交付文本
 */
async function runLeadSynthesis(
  ctx: TeamRuntimeContext,
  lead: IdeTeamExpert,
  reviewResults: string[],
): Promise<string> {
  // info 全部任务结果入包（每任务 TEAM_HANDOFF_TEXT_LIMIT 截断）
  const taskBlocks = ctx.record.tasks
    .map(
      (t) =>
        `### ${t.expertName} (${t.roleType}) — ${t.status}\n` +
        `Task: ${t.description}\n` +
        `Output:\n${clampTeamPacketText(t.result, TEAM_HANDOFF_TEXT_LIMIT)}`,
    )
    .join('\n\n');
  // info 纯讨论计划：汇总不得声称修改了文件
  const isPureDiscuss =
    ctx.record.tasks.length > 0 &&
    ctx.record.tasks.every((t) => t.kind === 'discuss');
  const synthesis = await runExpertCompletion(
    ctx,
    lead,
    buildExpertSystemPrompt(lead),
    [
      teamPromptText(
        'team.lead.finale',
        `你是 ${lead.name}，本次协作的 Team Lead。所有专家已完成各自的任务。`,
        { leadName: lead.name },
      ),
      '请基于用户的原始诉求和每位专家的输出，给用户写一段收尾陈述。',
      '要求：',
      '- 直接面向用户说话，不要复述任务分派过程。',
      '- 将各专家的核心观点/产出整合成连贯的整体回答，不是简单的逐条罗列。',
      '- 指出关键权衡、可选路径，以及你作为 Lead 的倾向性建议（如果有）。',
      '- 给出下一步用户可采取的动作。',
      isPureDiscuss
        ? '- 这是一次讨论（非交付），不要写任何代码或建议"我们已经修改了文件"之类的话术。'
        : '- 如果有失败或需要返工的任务，诚实指出并说明影响。',
      '- 不要以 "## " 或 "# " 标题开头，直接写正文即可；必要时可使用简短的小标题或项目符号。',
      '- 控制在 250 字以内的紧凑总结，避免冗长。',
      '',
      '## 原始用户请求',
      // info 澄清后需求优先：汇总陈述不得与澄清后的需求相悖
      clampTeamPacketText(ctx.record.clarifiedUserRequest ?? ctx.record.originalUserRequest),
      '',
      '## Team Lead 计划摘要',
      clampTeamPacketText(ctx.record.planSummary),
      '',
      '## 专家产出',
      taskBlocks || '(无)',
      '',
      ...(reviewResults.length > 0
        ? [
            '## 评审意见',
            // info 评审意见逐条截断（防超长评审挤占汇总上下文）
            reviewResults.map((r) => clampTeamPacketText(r, 600)).join('\n---\n'),
            '',
          ]
        : []),
      '请汇总团队工作成果，输出面向用户的最终交付说明（包含成果摘要、失败任务说明与后续建议）。',
    ].join('\n'),
    undefined,
    {
      zeroTools: true,
      affinityRole: teamLeadAffinityRole(ctx.record.threadId),
    },
  );
  // info 汇总输出经叙述清洗（剥离围栏/折叠块/尾部 JSON 残余）后交付
  const finalText =
    extractNarrative(synthesis ?? '') ||
    ctx.record.planSummary?.trim() ||
    '团队任务已完成。';
  // info 结构化交付文档：lead 综合 + 任务状态总览 + 评审结论节
  const statusIcon: Record<TeamCoreTask['status'], string> = {
    pending: '•',
    blocked: '⏸',
    in_progress: '•',
    completed: '✅',
    failed: '❌',
    revision: '⚠️',
  };
  const taskStatusLines = ctx.record.tasks
    .map((t) => {
      const firstLine = (t.result || t.description).split('\n')[0].slice(0, 100);
      return `- ${statusIcon[t.status]} **${t.expertName}**（${t.roleType}）— ${firstLine}`;
    })
    .join('\n');
  const reviewSection = ctx.record.reviewVerdict
    ? `\n\n## Review\n**${
        ctx.record.reviewVerdict === 'approved' ? '评审通过' : '需修订'
      }**${ctx.record.reviewSummary ? `\n${clampTeamPacketText(ctx.record.reviewSummary)}` : ''}`
    : '';
  const deliveryText = taskStatusLines
    ? `${finalText}\n\n## Task Status\n${taskStatusLines}${reviewSection}`
    : finalText;
  // info 最终总结落库（恢复链路快照下发）
  ctx.record.finalSummary = deliveryText;
  persistRecord(ctx.record);
  pushTeamEvent(ctx, { type: 'team_lead_final', summary: deliveryText });
  return deliveryText;
}

/**
 * executing → reviewing → (revision loop) → synthesizing → delivering 尾段推进
 * 首跑与修订后共用；escalation 重规划已前移至 executeDag 当批边界（独立预算），
 * 交付评审 revision_needed 时回流重规划（评审 verdict 驱动 replan，
 * 使用独立评审重规划预算 reviewReplanBudget）
 */
async function runTailPhases(
  ctx: TeamRuntimeContext,
  lead: IdeTeamExpert,
): Promise<void> {
  transitionPhase(ctx, 'executing');
  await executeDag(ctx, lead);
  if (ctx.controller.signal.aborted) return;

  transitionPhase(ctx, 'reviewing');
  const reviewResults = await runReviews(ctx);
  if (ctx.controller.signal.aborted) return;
  // info 评审回流：delivery 评审判 revision_needed（或存在 failed 任务）且评审重规划预算未耗尽时重规划并重跑尾段；
  // info revision 终态（升级兜底「保留给 lead 汇总」）不触发回流（触发面：仅 failed/verdict）
  const lastReview = reviewResults[reviewResults.length - 1] ?? '';
  const hasFailedTasks = ctx.record.tasks.some(
    (t) => t.status === 'failed',
  );
  if (
    (parseReviewVerdict(lastReview) === 'revision_needed' ||
      hasFailedTasks ||
      // info 兜底判定回流：评审缺席路径的 revision_needed verdict（计 failed+revision）同样驱动重规划，
      // info 否则仅剩 revision 任务且无 failed 时会漏掉修订轮
      ctx.record.reviewVerdict === 'revision_needed') &&
    ctx.reviewReplanBudget > 0
  ) {
    transitionPhase(ctx, 'planning');
    ctx.reviewReplanBudget -= 1;
    const revised = await runLeadRevision(ctx, lead, extractRevisionFeedback(lastReview));
    if (ctx.controller.signal.aborted) return;
    // info 'revised'：重跑尾段；'done'：lead 判定无需续做，与 'failed' 同落到汇总交付当前成果
    if (revised === 'revised') {
      await runTailPhases(ctx, lead);
      return;
    }
  }

  transitionPhase(ctx, 'synthesizing');
  const finalSummary = await runLeadSynthesis(ctx, lead, reviewResults);
  if (ctx.controller.signal.aborted) return;

  transitionPhase(ctx, 'delivering');
  ctx.onFinish(finalSummary);
  runtimeSessions.delete(ctx.record.threadId);
}

/**
 * 从专家列表解析 lead（team_lead 角色 → 第一个启用专家）
 */
function resolveLead(settings: IdeTeamSettings): IdeTeamExpert | null {
  const enabled = (settings.experts ?? []).filter((e) => e.enabled !== false);
  return enabled.find((e) => e.roleType === 'team_lead') ?? enabled[0] ?? null;
}

/**
 * 团队状态机主循环（8 阶段 + 审批修订循环）
 */
async function runTeamStateMachine(ctx: TeamRuntimeContext): Promise<void> {
  const lead = resolveLead(ctx.settings);
  if (!lead) {
    cancelTeamSession(ctx.record.threadId, 'team-lead-missing');
    return;
  }

  // ── Phase 0: simple-goal 短路（settingsStore 缺省 false + 运行时真值判断，缺省关闭显式开启才生效） ──
  if (ctx.settings.enableSimpleGoalShortCircuit === true && isSimpleGoal(ctx.record.originalUserRequest)) {
    transitionPhase(ctx, 'researching');
    const direct = await runExpertCompletion(
      ctx,
      lead,
      buildExpertSystemPrompt(lead),
      `【用户请求】\n${ctx.record.originalUserRequest}\n\n该请求较简单，无需团队协作拆分，请直接回答或完成（需要修改文件时直接说明结论与建议方案）。`,
      // info 步数与专家同档：直答前常需读码核实，3 步小预算会得出残缺结论
      undefined,
      {
        maxSteps: resolveExpertMaxSteps(),
        affinityRole: teamLeadAffinityRole(ctx.record.threadId),
      },
    );
    if (ctx.controller.signal.aborted) return;
    // info 直答叙述清洗（剥离围栏/折叠块/尾部 JSON 残余）
    const directText = extractNarrative(direct ?? '');
    if (directText) {
      ctx.record.planSummary = '（简单请求：已由 Team Lead 直接处理）';
      pushTeamEvent(ctx, { type: 'team_plan_summary', summary: ctx.record.planSummary });
      // info 先推 lead_final 再进 delivering：渲染层在 team_phase=delivering 清 chat inFlight
      // （团队无 chat 级 done 收尾），坏序会让 lead_final 撞上门控被丢弃
      pushTeamEvent(ctx, { type: 'team_lead_final', summary: directText });
      transitionPhase(ctx, 'delivering');
      ctx.onFinish(directText);
      runtimeSessions.delete(ctx.record.threadId);
      return;
    }
    // info 短路失败兜底：lead 直答为空时回落完整团队流程，不伪造交付
  }

  // ── Phase 1: researching（lead 分析需求；关键决策不清时经 ask_plan_question 向用户澄清 ≤2 轮，再产出 JSON 计划） ──
  transitionPhase(ctx, 'researching');
  // info 线程对话历史注入（llmPlanTasks 完整 messages 语义：先前轮次上下文对 lead 可见）
  const historySection = ctx.record.threadHistoryText?.trim()
    ? `【线程对话历史】\n${clampTeamPacketText(ctx.record.threadHistoryText.trim(), 20_000)}\n\n`
    : '';
  const planPromptBase =
    `${historySection}` +
    `${await buildTeamKnowledgeBaseSection(ctx.record.knowledgeBaseIds)}` +
    `【用户需求】\n${ctx.record.originalUserRequest}\n\n【可用专家】\n` +
    (ctx.settings.experts ?? [])
      .filter((e) => e.enabled !== false)
      .map((e) => `- id=${e.id} name=${e.name} role=${e.roleType}`)
      .join('\n') +
    '\n\n若存在影响任务拆分的关键决策不清晰，先用 ask_plan_question 向用户澄清（≤2 问）；' +
    '否则直接输出 JSON 计划。';
  // info 致命失败回传：lead 模型不可用等重试无法恢复的错误（跳过重试与讨论降级，兜底直出原因）
  const leadFailNote: { fatalError?: string } = {};
  let rawPlan = await runLeadPlanningWithClarification(ctx, lead, planPromptBase, leadFailNote);
  let planJson = rawPlan ? parseLeadPlan(rawPlan) : null;
  // info 计划解析重试（≤2 次）：解析失败时附加纠正反馈重新规划（直答输出不算解析失败）
  let planRetry = 0;
  while (
    !ctx.controller.signal.aborted &&
    !leadAnswerText(planJson) &&
    // info clarify 模式豁免重试：澄清意图走强制追问/澄清出口，纠正反馈与其意图相悖
    (!planJson || String(planJson.mode ?? '').trim().toLowerCase() !== 'clarify') &&
    (!planJson || !Array.isArray(planJson.tasks) || planJson.tasks.length === 0) &&
    planRetry < 2
  ) {
    // info 模型不可用属致命失败：重试必然复现，直接走兜底（避免用户白等 2 轮后仍看到模糊文案）
    if (leadFailNote.fatalError) {
      aiLogger.warn(`[ide-team] lead 模型不可用，跳过计划重试: ${leadFailNote.fatalError}`);
      break;
    }
    planRetry += 1;
    aiLogger.warn(`[ide-team] 计划解析失败，第 ${planRetry}/2 次重试`);
    rawPlan = await runLeadPlanningWithClarification(
      ctx,
      lead,
      `${planPromptBase}\n\n【纠正反馈】\n上一轮输出无法解析为有效 JSON 计划（缺少 summary/tasks 或格式不符）。` +
        '请严格只输出 JSON 计划对象，不要输出任何其他文本。',
      leadFailNote,
    );
    planJson = rawPlan ? parseLeadPlan(rawPlan) : null;
  }
  if (ctx.controller.signal.aborted) return;

  // info lead 直答出口（首跑或重试命中）：请求无需团队执行时跳过拆解与审批，直接交付答复（answer 模式）
  const directAnswer = leadAnswerText(planJson);
  if (directAnswer) {
    aiLogger.info('[ide-team] lead 直答命中，跳过任务拆解直接交付');
    ctx.record.planSummary = directAnswer;
    persistRecord(ctx.record);
    pushTeamEvent(ctx, { type: 'team_plan_summary', summary: directAnswer });
    transitionPhase(ctx, 'synthesizing');
    pushTeamEvent(ctx, { type: 'team_lead_final', summary: directAnswer });
    transitionPhase(ctx, 'delivering');
    ctx.onFinish(directAnswer);
    runtimeSessions.delete(ctx.record.threadId);
    return;
  }

  // info 澄清模式出口：lead 判定需求不清时把澄清问题交付用户（三态决策的 CLARIFY 语义）
  if (planJson && String(planJson.mode ?? '').trim().toLowerCase() === 'clarify') {
    const clarifyText =
      String(planJson.text ?? planJson.answer ?? '').trim() ||
      '当前需求还不够具体，请补充你最想解决的问题、聚焦方向、限制条件与期望产出。';
    ctx.record.planSummary = clarifyText;
    persistRecord(ctx.record);
    pushTeamEvent(ctx, { type: 'team_plan_summary', summary: clarifyText });
    transitionPhase(ctx, 'synthesizing');
    pushTeamEvent(ctx, { type: 'team_lead_final', summary: clarifyText });
    transitionPhase(ctx, 'delivering');
    ctx.onFinish(clarifyText);
    runtimeSessions.delete(ctx.record.threadId);
    return;
  }

  if (!planJson || !Array.isArray(planJson.tasks) || planJson.tasks.length === 0) {
    // info 讨论型降级：分析/建议类请求规划失败时，
    // info 构造最多 3 个只读讨论任务并行分派（走正常审批流程，用户可见降级计划并可驳回）
    const discussExperts = (ctx.settings.experts ?? [])
      .filter((e) => e.enabled !== false && e.roleType !== 'team_lead')
      .slice(0, 3);
    // info 模型不可用为致命失败：讨论降级的专家任务同样会失败，不再降级直接走兜底
    if (!leadFailNote.fatalError && isDiscussIntentGoal(ctx.record.originalUserRequest) && discussExperts.length > 0) {
      const hasCjkRequest = /[\u3400-\u9fff]/.test(ctx.record.originalUserRequest);
      aiLogger.warn(
        `[ide-team] 计划解析失败且命中讨论意图，降级为 ${discussExperts.length} 专家并行讨论`,
      );
      planJson = {
        summary: hasCjkRequest
          ? '这个请求明显是在要思路和方向，适合先做一轮多专家头脑风暴，而不是先卡在补充细节上。我会让几位专家分别从各自视角提出具体方向、传播机制和主要风险。'
          : 'This request is clearly asking for ideas and directions, so it is better to start with a multi-expert brainstorm instead of blocking on clarification. I will have a few specialists contribute concrete angles, spread mechanisms, and key risks.',
        tasks: discussExperts.map((e) => {
          // info 按专家画像关键词分五类视角定制任务文案与验收标准，评审/执行有锚点可依
          const tpl = buildDiscussFallbackTask(e, hasCjkRequest);
          return {
            expertId: e.id,
            expertName: e.name,
            roleType: e.roleType,
            kind: 'discuss',
            task: tpl.task,
            dependencies: [],
            acceptanceCriteria: tpl.acceptanceCriteria,
          };
        }),
      } as typeof planJson;
    }
  }

  if (!planJson || !Array.isArray(planJson.tasks) || planJson.tasks.length === 0) {
    // info 计划解析失败兜底：lead 输出经叙述清洗后作为答复交付（跳过中间阶段）；
    // info 致命失败（模型不可用）直接给出原因，替代模糊的「任务拆解失败」
    const fallback =
      (leadFailNote.fatalError
        ? `模型不可用：${leadFailNote.fatalError}，请检查模型配置后重试。`
        : '') ||
      extractNarrative(rawPlan ?? '') ||
      '任务拆解失败，请重试或直接描述需求。';
    ctx.record.planSummary = fallback;
    pushTeamEvent(ctx, { type: 'team_plan_summary', summary: fallback });
    transitionPhase(ctx, 'synthesizing');
    pushTeamEvent(ctx, { type: 'team_lead_final', summary: fallback });
    transitionPhase(ctx, 'delivering');
    ctx.onFinish(fallback);
    runtimeSessions.delete(ctx.record.threadId);
    return;
  }

  // ── Phase 2: planning（任务列表构建 + 卡片推送） ──
  transitionPhase(ctx, 'planning');
  ctx.record.tasks = buildTasksFromPlan(planJson, ctx.record.revisions + 1);
  ctx.record.planSummary = String(planJson.summary ?? '').trim() || '团队执行计划已生成';
  ctx.record.leaderMessage = ctx.record.planSummary;
  persistRecord(ctx.record);
  // info 任务板切换：把本轮计划写入 IDE 侧 Team Core 任务板（唯一权威；执行前后通过 CAS claim/complete）
  ctx.board = await initTeamBoardForRound(ctx);
  pushTaskCreatedEvents(ctx);
  pushTeamEvent(ctx, { type: 'team_plan_summary', summary: ctx.record.planSummary });

  const isPureDiscussPlan =
    ctx.record.tasks.length > 0 &&
    ctx.record.tasks.every((t) => t.kind === 'discuss');
  if (ctx.settings.enablePreflightReview === true && ctx.settings.planReviewer && !isPureDiscussPlan) {
    transitionPhase(ctx, 'preflight');
    const preflight = await runExpertCompletion(
      ctx,
      ctx.settings.planReviewer,
      buildExpertSystemPrompt(ctx.settings.planReviewer),
      `【用户需求】\n${clampTeamPacketText(ctx.record.clarifiedUserRequest ?? ctx.record.originalUserRequest)}\n\n【执行计划】\n${clampTeamPacketText(ctx.record.planSummary)}\n\n` +
        // info 逐任务附验收标准与依赖：评审员评判
        // info 「验收标准可判定」「角色匹配」需要看到这些数据而非空转评
        `【任务分派】\n${(ctx.record.tasks || [])
          .map(
            (t) =>
              `- ${t.expertName}（${t.roleType}）: ${t.description}` +
              (t.acceptanceCriteria?.length
                ? `\n  验收标准：\n${t.acceptanceCriteria.map((c) => `    - ${c}`).join('\n')}`
                : '') +
              (t.dependencies?.length ? `\n  依赖：${t.dependencies.join('、')}` : ''),
          )
          .join('\n')}\n\n` +
        `【可用专家花名册】\n${(ctx.settings.experts || [])
          .map((e) => `- ${e.name}（${e.roleType}）`)
          .join('\n')}\n\n` +
        '你是计划预检评审员：只评审计划本身，不评审实现产出。请从四个维度评估：\n' +
        '1. 需求清晰度（关键决策是否明确）；\n' +
        '2. 计划完整性（任务拆分是否覆盖需求，验收标准是否可判定）；\n' +
        '3. 角色分配合理性（专家能力与任务是否匹配）；\n' +
        '4. 风险与阻塞（是否缺少必要前置信息/依赖）。\n\n' +
        '输出格式（严格遵循）：\n' +
        '### Verdict: OK 或 ### Verdict: NEEDS_CLARIFICATION\n' +
        '### Concerns\n（各维度关注点，无则写"无"）\n' +
        '### Suggestions\n（补充信息建议，无则写"无"）\n' +
        '### Summary\n（一句话总评）',
      ctx.settings.planReviewer.allowedTools,
      // info 步数与专家同档：预检需逐任务核验收标准与依赖，3 步小预算评不深
      {
        maxSteps: resolveExpertMaxSteps(),
        affinityRole: teamReviewAffinityRole(ctx.record.threadId),
      },
    );
    if (ctx.controller.signal.aborted) return;
    // info verdict 两级解析（全文 test 容错）：锚定行优先，未命中回退全文关键词；
    const needsClarification =
      /(?:^|\n)\s*(?:>?\s*)?###\s*Verdict:\s*NEEDS_CLARIFICATION/i.test(preflight ?? '') ||
      (!/###\s*Verdict:/i.test(preflight ?? '') && /needs_clarification/i.test(preflight ?? ''));
    // info 预检结果暂存（提案载荷附带，用户审批时可见）
    ctx.record.preflightVerdict = needsClarification ? 'needs_clarification' : 'ok';
    ctx.record.preflightSummary = preflight?.trim() || '预检通过';
    pushTeamEvent(ctx, {
      type: 'team_preflight_review',
      verdict: needsClarification ? 'needs_clarification' : 'ok',
      summary: ctx.record.preflightSummary,
    });
    // info 硬门：需求不清晰时直接交付澄清摘要，跳过审批与全部执行阶段
    if (needsClarification) {
      const clarifyText =
        `【需求澄清】\n${ctx.record.preflightSummary}\n\n` +
        '请补充以上信息后重新发起团队任务。';
      ctx.record.planSummary = '（预检未通过：需求需要澄清，未执行）';
      persistRecord(ctx.record);
      // info 先推 lead_final 再进 delivering（同 simple-goal：防渲染层 inFlight 门控丢事件）
      pushTeamEvent(ctx, { type: 'team_lead_final', summary: clarifyText });
      transitionPhase(ctx, 'delivering');
      ctx.onFinish(clarifyText);
      runtimeSessions.delete(ctx.record.threadId);
      return;
    }
  }

  // ── Phase 4: proposing（审批门控 + 修订循环 ≤3 轮） ──
  transitionPhase(ctx, 'proposing');
  for (;;) {
    const decision = await proposeAndWaitApproval(ctx);
    // info 中止（abort）与用户驳回语义分离：aborted/信号中止直接终止状态机，
    // 不再走修订分支（否则 abort 被当驳回 → 修订 → 新提案 → 自我续命循环）
    if (decision.aborted || ctx.controller.signal.aborted) {
      cancelTeamSession(
        ctx.record.threadId,
        // info 中止原因区分：审批超时带原因文案，用户 abort 用默认文案
        decision.aborted && decision.feedbackText
          ? decision.feedbackText
          : '用户中止',
      );
      return;
    }
    // info 审批反馈并入原始请求：批准附言/驳回理由均下沉到任务包与汇总
    const approvalFeedback = decision.feedbackText?.trim();
    if (approvalFeedback) {
      ctx.record.originalUserRequest =
        `${ctx.record.originalUserRequest}\n\n【用户补充要求】\n${approvalFeedback}`;
    }
    if (decision.approved) {
      break;
    }
    ctx.record.revisions += 1;
    if (ctx.record.revisions > MAX_REVISION_ROUNDS) {
      cancelTeamSession(ctx.record.threadId, '修订轮次超限，会话已终止');
      return;
    }
    const revised = await runLeadRevision(ctx, lead, decision.feedbackText);
    // info 返回值适配（runLeadRevision 为 'revised'|'done'|'failed'，旧 !revised 判定恒假）：
    // info 'failed' 修订生成失败 → 取消会话；'done' lead 判定无需修订 → 跳出审批循环直接执行；
    // info 'revised' → 继续 for 循环重新弹出修订后计划审批（与 runTailPhases 分流同族）
    if (revised === 'failed') {
      cancelTeamSession(ctx.record.threadId, '修订计划生成失败');
      return;
    }
    if (revised === 'done') {
      break;
    }
  }

  // ── Phase 5-8: executing → reviewing → synthesizing → delivering ──
  await runTailPhases(ctx, lead);
}

/**
 * 团队链路工具集构建薄封装：透传多根参考根与可写根（采用单 agent 链路能力）。
 * interaction 为可选审批门上下文（规划只读轮不挂审批门）。
 */
async function buildTeamToolSet(
  ctx: TeamRuntimeContext,
  interaction?: Parameters<typeof buildIdeToolSet>[2],
): Promise<ToolSet> {
  return buildIdeToolSet(
    ctx.workspaceRoot,
    ctx.record.threadId,
    interaction,
    undefined,
    undefined,
    undefined,
    // info 会话模式：team（ask_plan_question 提问门按模式注册，team 提问卡在渲染层有承载）
    'team',
    // info 多根参考根透传（修复漏传）：专家轮 read_file/list_dir/view_image 只读白名单
    // 与单 agent 链路同面，否则专家读参考项目报 path outside workspace
    [...(ctx.referenceRoots ?? [])],
    // info 多根可写额外根：参考项目根（referencesEditable 门禁由 chatRpc 过滤后传入）
    ctx.writableExtraRoots,
    // info 多根参考项目根：glob/grep 候选扩展与工具描述呈现
    ctx.referenceRoots,
  );
}

/**
 * 启动团队轮次（chat:send mode:'team' 分流入口；立即返回，状态机异步推进）
 */
export function startTeamTurn(input: {
  yunaWinId: string;
  threadId: string;
  text: string;
  settings: IdeTeamSettings;
  sessionModelId?: string;
  workspaceRoot?: string;
  /** 多根工作区参考项目根（只读白名单 + glob/grep 候选扩展；透传 ctx 供专家/规划轮使用） */
  referenceRoots?: string[];
  /** 多根工作区可写额外根（参考项目根按 referencesEditable 门禁；写工具白名单扩展） */
  writableExtraRoots?: string[];
  streamNonce?: number;
  /** 线程对话历史文本块（规划上下文；调用方从聊天存储渲染） */
  threadHistoryText?: string;
  /** 用户本轮选中的知识库 id（注入专家/规划 packet，供 kb__search 直接寻址） */
  knowledgeBaseIds?: number[];
  /** 本轮用户消息 id（历史时间线按轮次锚定） */
  userMessageId?: string;
  /** 轮次收尾回调（assistant 消息落库 + done 事件） */
  onFinish: (finalText: string) => void;
}): { ok: boolean; error?: string } {
  if (runtimeSessions.has(input.threadId)) {
    return { ok: false, error: 'team-session-in-flight' };
  }
  if (resolveLead(input.settings) === null) {
    return { ok: false, error: 'team-lead-missing：团队设置中无可用专家' };
  }
  // info 成本闸轮前判定（团队轮）：预算耗尽即拒付本轮团队轮，不进入状态机（与主轮/子代理同门同累计器）
  const teamGateBudgets = resolveCostGateBudgets();
  if (teamGateBudgets.sessionBudget > 0 || teamGateBudgets.dailyBudget > 0) {
    const teamGateRefusal = costGateStore.judge(
      input.threadId,
      teamGateBudgets,
      Date.now(),
      resolveCostGatePricing().ctx.usdToCny,
    );
    if (teamGateRefusal) {
      aiLogger.warn(
        `[ide-team] 成本闸拒付: thread=${input.threadId} scope=${teamGateRefusal.scope} spent=${teamGateRefusal.spent}${teamGateRefusal.currency} budget=${teamGateRefusal.budget}${teamGateRefusal.currency}`,
      );
      // info 观测：团队轮拦截发生（error_classified 复用 + action 区分 team）
      emitObserve(
        STRATEGY_OBSERVE_ERROR_CLASSIFIED,
        {
          phase: 'cost-gate',
          action: 'team-abort',
          retryable: false,
          truncated: false,
          transport: 'team',
          cont: false,
          reason: teamGateRefusal.message,
        },
        { threadId: input.threadId },
      );
      // info 拒付收口：经返回通道透出（不静默吞掉，调用方按既有 team 错误形态提示）
      return { ok: false, error: teamGateRefusal.message };
    }
  }

  const controller = new AbortController();
  const record: IdeTeamSessionRecord = {
    threadId: input.threadId,
    ...(input.userMessageId ? { userMessageId: input.userMessageId } : {}),
    phase: 'researching',
    tasks: [],
    originalUserRequest: input.text,
    ...(input.threadHistoryText?.trim()
      ? { threadHistoryText: input.threadHistoryText }
      : {}),
    ...(input.knowledgeBaseIds?.length
      ? { knowledgeBaseIds: input.knowledgeBaseIds }
      : {}),
    planSummary: '',
    leaderMessage: '',
    reviewSummary: '',
    reviewVerdict: null,
    finalSummary: '',
    pendingProposalId: null,
    revisions: 0,
    startedAt: Date.now(),
    updatedAt: Date.now(),
  };
  const ctx: TeamRuntimeContext = {
    yunaWinId: input.yunaWinId,
    streamNonce: input.streamNonce,
    workspaceRoot: input.workspaceRoot,
    referenceRoots: input.referenceRoots,
    writableExtraRoots: input.writableExtraRoots,
    sessionModelId: input.sessionModelId,
    settings: input.settings,
    controller,
    record,
    onFinish: input.onFinish,
    escalations: [],
    escalationReplanBudget: TEAM_REPLAN_BUDGET,
    reviewReplanBudget: TEAM_REPLAN_BUDGET,
  };
  runtimeSessions.set(input.threadId, ctx);
  persistRecord(record);

  // info 团队门持久化观察者（SP-1）：lead 澄清/用户输入与子任务审批统一经 agentInteractionCore
  // info 挂起，注册线程观察者写快照；团队轮不支持自动续跑，重启后按降级灰态展示
  const unregisterTeamGates = registerTeamGateObserver(input.threadId, {
    yunaWinId: input.yunaWinId,
    ...(input.workspaceRoot ? { workspaceRoot: input.workspaceRoot } : {}),
  });
  ctx.unregisterTeamGates = unregisterTeamGates;

  void runTeamStateMachine(ctx).catch((err) => {
    if (ctx.controller.signal.aborted) {
      return;
    }
    aiLogger.error(
      `[ide-team] 状态机异常: threadId=${input.threadId}, error=${err instanceof Error ? err.message : String(err)}`,
    );
    cancelTeamSession(input.threadId, '状态机内部异常');
  });

  return { ok: true };
}

/**
 * 审批响应（渲染层 team:planApprovalRespond 到达）
 * @returns 是否成功 resolve 挂起中的提案
 */
export function respondTeamPlanApproval(
  proposalId: string,
  approved: boolean,
  feedbackText?: string,
): boolean {
  const pending = pendingApprovals.get(proposalId);
  if (!pending) {
    return false;
  }
  pendingApprovals.delete(proposalId);
  pending.resolve(approved, feedbackText);
  return true;
}

/**
 * 取消团队会话（chat:abort / 内部异常兜底）
 * 全部未完任务标 failed，挂起提案发拒绝决定，阶段转 cancelled 落库
 */
export function cancelTeamSession(threadId: string, reason: string): void {
  const ctx = runtimeSessions.get(threadId);
  if (!ctx) {
    return;
  }
  runtimeSessions.delete(threadId);
  // info 团队轮实时快照随会话取消作废：中止后的半截专家流不得在重进时复活为「进行中」
  clearLiveTurnSnapshot(threadId);
  ctx.controller.abort();
  for (const task of ctx.record.tasks) {
    if (
      task.status === 'in_progress' ||
      task.status === 'pending' ||
      task.status === 'blocked'
    ) {
      task.status = 'failed';
      task.result = reason ? `Aborted by user. ${reason}` : 'Aborted by user.';
    }
  }
  if (ctx.record.pendingProposalId) {
    pushTeamEvent(ctx, {
      type: 'team_plan_decision',
      proposalId: ctx.record.pendingProposalId,
      approved: false,
    });
    ctx.record.pendingProposalId = null;
  }
  persistRecord(ctx.record);
  transitionPhase(ctx, 'cancelled');
  // info 团队门观察者注销（SP-1）：会话终止后不再持久化门事件；
  // info 正常交付路径未显式注销时由后续轮次观察者注册覆盖，无泄漏风险
  ctx.unregisterTeamGates?.();
  // info 聊天流收尾（任何退出路径必经 onDone/onError，聊天轮次一定有终态）：
  // info 取消/异常路径推送 assistant 终态消息（onFinish 负责落库与 done 事件），避免聊天轮次悬挂
  const cancelNotice = reason
    ? `（团队会话已终止：${reason}）`
    : '（团队会话已取消。）';
  try {
    ctx.onFinish(cancelNotice);
  } catch {
    // info 收尾回调失败静默（会话已清理，不再影响主流程）
  }
}

/** chat:abort 联动取消团队会话（无会话时 no-op） */
export function abortTeamSessionIfRunning(threadId: string): void {
  if (runtimeSessions.has(threadId)) {
    cancelTeamSession(threadId, '');
  }
}

/** 查询线程是否有运行中团队会话 */
export function isTeamSessionRunning(threadId: string): boolean {
  return runtimeSessions.has(threadId);
}

/**
 * 渲染层团队任务快照（形状采用 useTeamSession.ts 的 TeamSessionSnapshot）
 */
interface TeamSnapshotTaskView {
  /** 任务 id */
  id: string;
  /** 承接专家 id */
  expertId: string;
  /** 分派键（记录中有才输出） */
  expertAssignmentKey?: string;
  /** 专家展示名 */
  expertName: string;
  /** 角色类型 */
  roleType: string;
  /** 任务描述 */
  description: string;
  /** 任务状态 */
  status: string;
  /** 依赖任务 id 列表 */
  dependencies: string[];
  /** 验收标准 */
  acceptanceCriteria: string[];
  /** 执行结果（完成/失败时才有） */
  result?: string;
  /** 专家完整输出归档（记录中有才输出；恢复后详情面板重建用） */
  transcript?: string[];
}

/**
 * 渲染层团队会话快照（形状采用 useTeamSession.ts 的 TeamSessionSnapshot）
 */
interface TeamSnapshotView {
  /** 当前阶段 */
  phase: TeamPhase;
  /** 任务列表 */
  tasks: TeamSnapshotTaskView[];
  /** 计划摘要 */
  planSummary: string;
  /** lead 叙事消息（记录有值才下发） */
  leaderMessage: string;
  /** 评审摘要 */
  reviewSummary: string;
  /** 评审结论 */
  reviewVerdict: 'approved' | 'revision_needed' | null;
  /** lead 最终综合总结（记录有值才下发） */
  finalSummary?: string;
  /** 挂起中的计划提案 id（审批挂起期间窗口重载后重建审批卡；无挂起不下发） */
  pendingProposalId?: string;
  /** 预检结论（记录有值才下发） */
  preflightVerdict?: 'ok' | 'needs_clarification';
  /** 预检摘要（记录有值才下发） */
  preflightSummary?: string;
  /** 时间线落库条目（记录有值才下发；渲染层恢复时间线用） */
  timelineEntries?: TeamTimelineRecordEntry[];
  /** 原始用户请求（历史轮次锚点回退用） */
  originalUserRequest?: string;
  /** 本轮用户消息 id（历史时间线锚定） */
  userMessageId?: string;
  /** 本轮 assistant 终态消息 id（历史时间线锚定） */
  assistantMessageId?: string;
}

/**
 * 单任务 → 渲染层快照任务映射（记录有什么映射什么，无的字段不造数据）
 */
function toSnapshotTaskView(task: TeamCoreTask): TeamSnapshotTaskView {
  return {
    id: task.id,
    expertId: task.expertId,
    ...(task.expertAssignmentKey ? { expertAssignmentKey: task.expertAssignmentKey } : {}),
    expertName: task.expertName,
    roleType: task.roleType,
    description: task.description,
    status: task.status,
    dependencies: task.dependencies,
    acceptanceCriteria: task.acceptanceCriteria ?? [],
    ...(task.result !== undefined ? { result: task.result } : {}),
    ...(Array.isArray(task.transcript) && task.transcript.length > 0
      ? { transcript: task.transcript }
      : {}),
  };
}

/**
 * 记录映射为渲染层快照形状（含轮次锚点）
 * @param record 持久化团队会话记录
 * @returns 渲染层 TeamSessionSnapshot 形状
 */
function toTeamSessionSnapshotView(record: IdeTeamSessionRecord): Record<string, unknown> {
  const view: TeamSnapshotView = {
    phase: record.phase,
    tasks: (Array.isArray(record.tasks) ? record.tasks : []).map(toSnapshotTaskView),
    planSummary: record.planSummary,
    leaderMessage: typeof record.leaderMessage === 'string' ? record.leaderMessage : '',
    reviewSummary: typeof record.reviewSummary === 'string' ? record.reviewSummary : '',
    reviewVerdict:
      record.reviewVerdict === 'approved' || record.reviewVerdict === 'revision_needed'
        ? record.reviewVerdict
        : null,
    ...(typeof record.finalSummary === 'string' && record.finalSummary
      ? { finalSummary: record.finalSummary }
      : {}),
    // info 审批挂起态下发（采用审批挂起中窗口重载的审批卡重建）：proposing 态无审批卡会让
    // 用户陷入「等待确认中」死局（重发被 chat-in-flight 拒、审批 Promise 无响应可走）
    ...(record.pendingProposalId ? { pendingProposalId: record.pendingProposalId } : {}),
    ...(record.preflightVerdict ? { preflightVerdict: record.preflightVerdict } : {}),
    ...(typeof record.preflightSummary === 'string' && record.preflightSummary
      ? { preflightSummary: record.preflightSummary }
      : {}),
    ...(record.originalUserRequest ? { originalUserRequest: record.originalUserRequest } : {}),
    ...(record.userMessageId ? { userMessageId: record.userMessageId } : {}),
    ...(record.assistantMessageId ? { assistantMessageId: record.assistantMessageId } : {}),
    // info 时间线条目下发（恢复后渲染层重建 plan 提案/修订/任务卡；空记录走渲染层 fallback）
    ...(Array.isArray(record.timeline) && record.timeline.length > 0
      ? { timelineEntries: record.timeline }
      : {}),
  };
  return view as unknown as Record<string, unknown>;
}

/**
 * 读取线程的团队会话快照（threads:messages 恢复链路用）
 * @param threadId 关联聊天线程 id
 * @returns 无持久化记录返回 null；有则取最近一轮映射为渲染层 TeamSessionSnapshot 形状
 * （运行中会话照常返回，渲染层有 in-flight 守卫）
 */
export function getIdeTeamSessionSnapshot(threadId: string): Record<string, unknown> | null {
  if (!threadId) {
    return null;
  }
  const records = readTeamSnapshot().sessions[threadId];
  if (!records || records.length === 0) {
    return null;
  }
  const sorted = [...records].sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0));
  return toTeamSessionSnapshotView(sorted[sorted.length - 1]!);
}

/**
 * 读取线程全部团队轮次快照（历史时间线混排数据源）
 * @param threadId 关联聊天线程 id
 * @returns 按开始时间升序的轮次快照数组（无记录返回空数组）
 */
export function getIdeTeamTurnSnapshots(threadId: string): Record<string, unknown>[] {
  if (!threadId) {
    return [];
  }
  const records = readTeamSnapshot().sessions[threadId] ?? [];
  return [...records]
    .sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0))
    .map(toTeamSessionSnapshotView);
}

/**
 * boot 期 reconcile：持久化中非 cancelled 的团队会话标记为 cancelled
 * （主进程重启后运行态已丢失，渲染层面板不得悬挂）
 */
export function reconcileTeamSessionsOnBoot(): void {
  const snapshot = readTeamSnapshot();
  let changed = false;
  for (const records of Object.values(snapshot.sessions)) {
    for (const record of records) {
      if (record.phase !== 'cancelled') {
        record.phase = 'cancelled';
        record.pendingProposalId = null;
        record.updatedAt = Date.now();
        changed = true;
      }
    }
  }
  if (changed) {
    writeTeamSnapshot(snapshot);
    aiLogger.info('[ide-team] boot reconcile 完成：遗留运行态会话已标记 cancelled');
  }
}

// info 模块加载即执行 boot reconcile（与 chatRpc agent-session reconcile 相同语义）
reconcileTeamSessionsOnBoot();
