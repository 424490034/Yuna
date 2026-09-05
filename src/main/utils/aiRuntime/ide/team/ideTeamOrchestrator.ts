/**
 * ideTeamOrchestrator — IDE 团队多专家编排（完整 8 阶段状态机）
 *
 * 阶段契约对齐渲染层 TeamSessionPhase（useTeamSession.ts）：
 *   researching → planning → preflight(可选) → proposing → executing
 *   → reviewing → synthesizing → delivering；任意阶段 → cancelled
 *
 * 事件推送：12 种 team_* 事件 + teamRoleScope 流式事件，形状严格对齐
 * ipcTypes.ts（ChatStreamPayloadCore）与 applyTeamPayload 消费逻辑。
 * 专家执行：AI SDK streamText/generateText + buildIdeToolSet（与 ideChatService 同栈）。
 */
import { randomUUID } from 'node:crypto';
import Store from 'electron-store';
import { generateText, streamText, stepCountIs, type ToolSet } from 'ai';
import { StoreStorageKey } from '../../../../consts';
import { aiLogger } from '../../../logger';
import { createLanguageModel } from '../../core/modelFactory';
import {
  resolveIdeModelRuntimeConfig,
  pushIdeChatEvent,
  buildIdeToolSet,
} from '../chat/ideChatService';
import { ensureFreshIdeProviderToken } from '../chat/providerTokenRefreshService';
import {
  canTransitionPhase,
  computeReadyTasks,
  diffRevisionTasks,
  topoSortTasks,
  type TeamCoreTask,
  type TeamPhase,
  type RevisionCandidateTask,
} from './teamCore';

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
  /** 首选模型（缺省回退全局模型 → 会话模型） */
  preferredModelId?: string;
  /** 是否启用 */
  enabled?: boolean;
}

/** 团队设置（渲染层 TeamSettings 的编排必需子集） */
export interface IdeTeamSettings {
  /** 启用专家列表 */
  experts?: IdeTeamExpert[];
  /** 团队全局模型（builtinGlobalModelId；缺省回退会话模型） */
  builtinGlobalModelId?: string;
  /** 计划审批门控 */
  requirePlanApproval?: boolean;
  /** 执行前预检 */
  enablePreflightReview?: boolean;
  /** 计划评审专家 */
  planReviewer?: IdeTeamExpert | null;
  /** 交付评审专家 */
  deliveryReviewer?: IdeTeamExpert | null;
}

/** 团队会话持久化记录（electron-store） */
export interface IdeTeamSessionRecord {
  /** 关联聊天线程 id */
  threadId: string;
  /** 当前阶段 */
  phase: TeamPhase;
  /** 任务列表 */
  tasks: TeamCoreTask[];
  /** 用户原始请求 */
  originalUserRequest: string;
  /** 计划摘要 */
  planSummary: string;
  /** 审批提案 id（挂起时有值） */
  pendingProposalId: string | null;
  /** 已用修订轮次 */
  revisions: number;
  /** 开始时间 */
  startedAt: number;
  /** 更新时间 */
  updatedAt: number;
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
}

/** 团队会话运行时上下文（内存态） */
interface TeamRuntimeContext {
  /** 宿主窗口 id */
  asyncWinId: string;
  /** 流序号透传 */
  streamNonce?: number;
  /** 工作区根 */
  workspaceRoot?: string;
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
}

/** 团队会话存储（electron-store 单键） */
const teamStore = new Store<Record<string, unknown>>({
  name: 'ide-async-team',
});

/** 存储快照形状 */
interface TeamStoreSnapshot {
  sessions: Record<string, IdeTeamSessionRecord>;
}

/** 读取快照（缺省兜底） */
function readTeamSnapshot(): TeamStoreSnapshot {
  const raw = teamStore.get(StoreStorageKey.IdeAsyncTeamStore) as
    | Partial<TeamStoreSnapshot>
    | undefined;
  return {
    sessions: raw?.sessions && typeof raw.sessions === 'object' ? raw.sessions : {},
  };
}

/** 写入快照 */
function writeTeamSnapshot(snapshot: TeamStoreSnapshot): void {
  teamStore.set(
    StoreStorageKey.IdeAsyncTeamStore,
    snapshot as unknown as Record<string, unknown>,
  );
}

/** 持久化会话记录（刷新 updatedAt） */
function persistRecord(record: IdeTeamSessionRecord): void {
  const snapshot = readTeamSnapshot();
  record.updatedAt = Date.now();
  snapshot.sessions[record.threadId] = record;
  writeTeamSnapshot(snapshot);
}

/** 运行时会话表（threadId → 上下文） */
const runtimeSessions = new Map<string, TeamRuntimeContext>();

/** 审批挂起表（proposalId → resolver） */
const pendingApprovals = new Map<string, PendingApproval>();

/** 修订轮次上限 */
const MAX_REVISION_ROUNDS = 3;

/** 专家执行最大工具步数 */
const EXPERT_MAX_STEPS = 8;

/** lead 计划解析结果（宽松形状） */
interface LeadPlanJson {
  summary?: string;
  tasks?: Array<{
    expertId?: string;
    expertName?: string;
    roleType?: string;
    task?: string;
    description?: string;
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

/** 从 lead 输出提取 JSON 计划（宽松截取首尾大括号） */
function parseLeadPlan(raw: string): LeadPlanJson | null {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) {
    return null;
  }
  try {
    return JSON.parse(raw.slice(start, end + 1)) as LeadPlanJson;
  } catch {
    return null;
  }
}

/**
 * 推送 team 事件到宿主窗口（threadId/streamNonce 自动补齐）
 */
function pushTeamEvent(ctx: TeamRuntimeContext, payload: Record<string, unknown>): void {
  pushIdeChatEvent(ctx.asyncWinId, {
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
 * teamRoleScope 载荷构造（对齐渲染层 TeamRoleScope 契约）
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

/**
 * 专家 system prompt（团队协作语境 + 角色职责注入）
 */
function buildExpertSystemPrompt(expert: IdeTeamExpert): string {
  return [
    `你是 IDE 团队中的专家「${expert.name}」（角色：${expert.roleType}）。`,
    '与团队其他专家协作完成任务，输出聚焦、务实，使用中文。',
    '需要工作区信息时可调用工具检索；不要重复执行其他专家已完成的工作。',
    expert.systemPrompt,
  ]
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
 * 单轮非流式专家生成（lead 计划/评审/汇总用；工具集可用）
 * @returns 生成文本；中止/失败返回 null
 */
async function runExpertCompletion(
  ctx: TeamRuntimeContext,
  expert: IdeTeamExpert,
  system: string,
  prompt: string,
): Promise<string | null> {
  // info OAuth 凭证临期时先刷新（失败不阻断，沿用旧 token）
  await ensureFreshIdeProviderToken(resolveExpertModelId(ctx, expert));
  const resolution = resolveIdeModelRuntimeConfig(resolveExpertModelId(ctx, expert));
  if (!resolution.ok) {
    aiLogger.warn(`[ide-team] 专家「${expert.name}」模型解析失败: ${resolution.error}`);
    return null;
  }
  try {
    const tools: ToolSet = await buildIdeToolSet(ctx.workspaceRoot);
    const result = await generateText({
      model: createLanguageModel(resolution.config),
      system,
      prompt,
      tools,
      stopWhen: stepCountIs(3),
      abortSignal: ctx.controller.signal,
      ...(resolution.maxOutputTokens
        ? { maxOutputTokens: resolution.maxOutputTokens }
        : {}),
    });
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

  // info OAuth 凭证临期时先刷新（失败不阻断，沿用旧 token）
  await ensureFreshIdeProviderToken(resolveExpertModelId(ctx, expert));
  const resolution = resolveIdeModelRuntimeConfig(resolveExpertModelId(ctx, expert));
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
    const tools: ToolSet = await buildIdeToolSet(ctx.workspaceRoot);
    const streamResult = streamText({
      model: createLanguageModel(resolution.config),
      system: buildExpertSystemPrompt(expert),
      prompt:
        `【团队任务】${task.description}\n\n` +
        (task.acceptanceCriteria?.length
          ? `【验收标准】\n${task.acceptanceCriteria.map((c) => `- ${c}`).join('\n')}\n\n`
          : '') +
        '请完成任务并给出结果摘要；如执行了文件修改，列出变更文件。',
      tools,
      stopWhen: stepCountIs(EXPERT_MAX_STEPS),
      abortSignal: ctx.controller.signal,
      ...(resolution.maxOutputTokens
        ? { maxOutputTokens: resolution.maxOutputTokens }
        : {}),
    });

    // info 流式增量转发（adaptChatStream 归一事件；textAcc 累加正文）
    const textAcc = { text: '' };
    const { adaptChatStream } = await import('../../core/chatStreamAdapter');
    const events = adaptChatStream(streamResult, { signal: ctx.controller.signal }, textAcc);
    for await (const evt of events) {
      if (evt.type === 'text-delta') {
        pushTeamEvent(ctx, {
          type: 'team_expert_progress',
          taskId: task.id,
          expertId: expert.id,
          delta: evt.content,
          teamRoleScope: scope,
        });
      } else if (evt.type === 'tool-call') {
        pushTeamEvent(ctx, {
          type: 'team_expert_progress',
          taskId: task.id,
          expertId: expert.id,
          message: `调用工具 ${evt.toolName}`,
          teamRoleScope: scope,
        });
      } else if (evt.type === 'error') {
        throw new Error(evt.message);
      }
    }

    const result = textAcc.text.trim() || '（无输出）';
    task.status = 'completed';
    task.result = result;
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
    }
    persistRecord(ctx.record);
    pushTeamEvent(ctx, {
      type: 'team_expert_done',
      taskId: task.id,
      expertId: expert.id,
      success: false,
      result: message,
    });
    return null;
  }
}

/** lead 计划生成 system prompt */
function buildLeadPlanSystem(): string {
  return [
    '你是 IDE 团队的 Team Lead。分析用户需求并拆解为专家分工执行的任务计划。',
    '只输出一个 JSON 对象（禁止 markdown 代码块包裹），形状：',
    '{"summary": string, "tasks": [{"expertId": string, "expertName": string, "roleType": "frontend"|"backend"|"qa"|"reviewer"|"custom", "task": string, "dependencies": string[], "acceptanceCriteria": string[]}]}',
    'expertId 使用稳定英文标识（如 frontend-1）；dependencies 引用其他任务在数组中的下标（如 "0"、"1"）；',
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
    ...(Array.isArray(t.acceptanceCriteria) && t.acceptanceCriteria.length > 0
      ? { acceptanceCriteria: t.acceptanceCriteria.map(String).slice(0, 5) }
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

/**
 * 推送提案并挂起等待审批
 * @returns 审批决定；免审批直接返回 approved
 */
async function proposeAndWaitApproval(ctx: TeamRuntimeContext): Promise<ApprovalDecision> {
  const proposalId = makeProposalId();
  ctx.record.pendingProposalId = proposalId;
  persistRecord(ctx.record);
  pushTeamEvent(ctx, {
    type: 'team_plan_proposed',
    proposalId,
    summary: ctx.record.planSummary,
    tasks: proposalTasksView(ctx.record.tasks),
  });

  if (ctx.settings.requirePlanApproval !== true) {
    // info 免审批：自动批准
    pushTeamEvent(ctx, { type: 'team_plan_decision', proposalId, approved: true });
    return { approved: true };
  }

  // info 挂起等待渲染层 team:planApprovalRespond resolve
  const decision = await new Promise<ApprovalDecision>((resolve) => {
    pendingApprovals.set(proposalId, {
      threadId: ctx.record.threadId,
      proposalId,
      resolve: (approved, feedbackText) => resolve({ approved, feedbackText }),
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
 * lead 生成修订计划（驳回反馈驱动；team_plan_revised 推送 + 任务列表替换）
 * @returns 修订是否成功
 */
async function runLeadRevision(
  ctx: TeamRuntimeContext,
  lead: IdeTeamExpert,
  feedbackText?: string,
): Promise<boolean> {
  const currentTasks = ctx.record.tasks
    .map((t) => `- [${t.id}] ${t.expertName}: ${t.description}`)
    .join('\n');
  const raw = await runExpertCompletion(
    ctx,
    lead,
    buildLeadPlanSystem(),
    `【原计划】\n${ctx.record.planSummary}\n\n【当前任务】\n${currentTasks}\n\n` +
      `【用户驳回反馈】\n${feedbackText?.trim() || '用户未给出具体理由，请优化计划。'}\n\n` +
      '请输出修订后的 JSON 计划（形状同原计划；不需要修改的任务保持 task 描述原文）。',
  );
  const planJson = raw ? parseLeadPlan(raw) : null;
  if (!planJson || !Array.isArray(planJson.tasks) || planJson.tasks.length === 0) {
    return false;
  }
  // info 修订候选构建 + diff（kept 保留 id 与状态；added 重建 id）
  const revisedCandidates: RevisionCandidateTask[] = planJson.tasks.map((t) => ({
    expertId: String(t.expertId ?? 'unknown'),
    expertName: String(t.expertName ?? t.expertId ?? '专家'),
    roleType: toRoleType(t.roleType),
    task: String(t.task ?? t.description ?? '').trim(),
    dependencies: Array.isArray(t.dependencies) ? t.dependencies.map(String) : [],
    ...(Array.isArray(t.acceptanceCriteria)
      ? { acceptanceCriteria: t.acceptanceCriteria.map(String) }
      : {}),
  }));
  const diff = diffRevisionTasks(ctx.record.tasks, revisedCandidates);
  const keptSet = new Set(diff.keptTaskIds);
  const keptTasks = ctx.record.tasks.filter((t) => keptSet.has(t.id));
  const addedTasks: TeamCoreTask[] = diff.addedTasks.map((t, i) => ({
    id: makeTaskId(ctx.record.revisions + 1, keptTasks.length + i + 1),
    expertId: t.expertId,
    expertName: t.expertName ?? t.expertId,
    roleType: t.roleType ?? 'custom',
    description: t.task,
    status: 'pending',
    dependencies: [],
    ...(t.acceptanceCriteria ? { acceptanceCriteria: t.acceptanceCriteria } : {}),
  }));
  // info 修订后依赖按 id 保留（kept 内有效依赖，悬空剔除）
  const validIds = new Set([...keptTasks, ...addedTasks].map((t) => t.id));
  for (const task of [...keptTasks, ...addedTasks]) {
    task.dependencies = task.dependencies.filter((d) => validIds.has(d) && d !== task.id);
  }
  ctx.record.tasks = [...keptTasks, ...addedTasks];
  ctx.record.planSummary = String(planJson.summary ?? '').trim() || ctx.record.planSummary;
  persistRecord(ctx.record);
  pushTeamEvent(ctx, {
    type: 'team_plan_revised',
    revisionId: makeRevisionId(),
    summary: ctx.record.planSummary,
    reason: feedbackText?.trim() || '用户驳回',
    tasks: proposalTasksView(ctx.record.tasks),
    addedTaskIds: addedTasks.map((t) => t.id),
    removedTaskIds: diff.removedTaskIds,
    keptTaskIds: diff.keptTaskIds,
  });
  return true;
}

/**
 * executing 阶段 DAG 调度（就绪集并发，并发度 ≤ 3）
 * 单专家失败不中断 DAG；依赖失败的任务由 lead 汇总阶段说明
 */
async function executeDag(ctx: TeamRuntimeContext): Promise<void> {
  const experts = ctx.settings.experts ?? [];
  while (!ctx.controller.signal.aborted) {
    const ready = computeReadyTasks(ctx.record.tasks);
    if (ready.length === 0) {
      break;
    }
    // info 拓扑序消费就绪集（依赖浅的任务优先）
    const order = topoSortTasks(ctx.record.tasks).map((t) => t.id);
    ready.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    const batch = ready.slice(0, 3);
    await Promise.all(
      batch.map(async (task) => {
        const expert = experts.find((e) => e.id === task.expertId && e.enabled !== false);
        if (!expert) {
          task.status = 'failed';
          task.result = `找不到承接专家 ${task.expertId}`;
          persistRecord(ctx.record);
          pushTeamEvent(ctx, {
            type: 'team_expert_done',
            taskId: task.id,
            expertId: task.expertId,
            success: false,
            result: task.result,
          });
          return;
        }
        await runExpertTask(ctx, task, expert);
      }),
    );
  }
}

/**
 * 两道评审（planReviewer → deliveryReviewer）
 * @returns 评审摘要列表
 */
async function runReviews(ctx: TeamRuntimeContext): Promise<string[]> {
  const summaries: string[] = [];
  const reviewers = [ctx.settings.planReviewer, ctx.settings.deliveryReviewer];
  for (const reviewer of reviewers) {
    if (!reviewer || ctx.controller.signal.aborted) {
      continue;
    }
    const taskResults = ctx.record.tasks
      .map(
        (t) =>
          `- [${t.status}] ${t.expertName}: ${t.description}${t.result ? ` → ${t.result.slice(0, 400)}` : ''}`,
      )
      .join('\n');
    const review = await runExpertCompletion(
      ctx,
      reviewer,
      buildExpertSystemPrompt(reviewer),
      `【用户需求】\n${ctx.record.originalUserRequest}\n\n【任务执行结果】\n${taskResults}\n\n` +
        '请评审团队交付，输出两行：第一行 "verdict: approved" 或 "verdict: revision_needed"，第二行为评审摘要。',
    );
    const needsRevision = /revision_needed/i.test(review ?? '');
    pushTeamEvent(ctx, {
      type: 'team_review',
      verdict: needsRevision ? 'revision_needed' : 'approved',
      summary: review?.trim() || '评审通过',
    });
    if (review?.trim()) {
      summaries.push(review.trim());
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
  const taskResults = ctx.record.tasks
    .map(
      (t) =>
        `- [${t.status}] ${t.expertName}: ${t.description}${t.result ? ` → ${t.result.slice(0, 600)}` : ''}`,
    )
    .join('\n');
  const synthesis = await runExpertCompletion(
    ctx,
    lead,
    buildExpertSystemPrompt(lead),
    `【用户需求】\n${ctx.record.originalUserRequest}\n\n【任务执行结果】\n${taskResults}\n\n` +
      (reviewResults.length > 0 ? `【评审意见】\n${reviewResults.join('\n---\n')}\n\n` : '') +
      '请汇总团队工作成果，输出面向用户的最终交付说明（包含成果摘要、失败任务说明与后续建议）。',
  );
  const finalText = synthesis?.trim() || '团队任务已完成。';
  pushTeamEvent(ctx, { type: 'team_lead_final', summary: finalText });
  return finalText;
}

/**
 * executing → reviewing → synthesizing → delivering 尾段推进（首跑与修订后共用）
 */
async function runTailPhases(
  ctx: TeamRuntimeContext,
  lead: IdeTeamExpert,
): Promise<void> {
  transitionPhase(ctx, 'executing');
  await executeDag(ctx);
  if (ctx.controller.signal.aborted) return;

  transitionPhase(ctx, 'reviewing');
  const reviewResults = await runReviews(ctx);
  if (ctx.controller.signal.aborted) return;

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

  // ── Phase 1: researching（lead 分析需求 + 产出 JSON 计划） ──
  transitionPhase(ctx, 'researching');
  const rawPlan = await runExpertCompletion(
    ctx,
    lead,
    buildLeadPlanSystem(),
    `【用户需求】\n${ctx.record.originalUserRequest}\n\n【可用专家】\n` +
      (ctx.settings.experts ?? [])
        .filter((e) => e.enabled !== false)
        .map((e) => `- id=${e.id} name=${e.name} role=${e.roleType}`)
        .join('\n') +
      '\n\n请输出 JSON 计划。',
  );
  if (ctx.controller.signal.aborted) return;

  const planJson = rawPlan ? parseLeadPlan(rawPlan) : null;
  if (!planJson || !Array.isArray(planJson.tasks) || planJson.tasks.length === 0) {
    // info 计划解析失败兜底：lead 输出直接作为答复交付（跳过中间阶段）
    const fallback = rawPlan?.trim() || '任务拆解失败，请重试或直接描述需求。';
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
  persistRecord(ctx.record);
  pushTaskCreatedEvents(ctx);
  pushTeamEvent(ctx, { type: 'team_plan_summary', summary: ctx.record.planSummary });

  // ── Phase 3: preflight（可选） ──
  if (ctx.settings.enablePreflightReview === true && ctx.settings.planReviewer) {
    transitionPhase(ctx, 'preflight');
    const preflight = await runExpertCompletion(
      ctx,
      ctx.settings.planReviewer,
      buildExpertSystemPrompt(ctx.settings.planReviewer),
      `【用户需求】\n${ctx.record.originalUserRequest}\n\n【执行计划】\n${ctx.record.planSummary}\n\n` +
        '请评估需求清晰度与计划可行性，输出两行：第一行 "verdict: ok" 或 "verdict: needs_clarification"，第二行为摘要。',
    );
    if (ctx.controller.signal.aborted) return;
    const needsClarification = /needs_clarification/i.test(preflight ?? '');
    pushTeamEvent(ctx, {
      type: 'team_preflight_review',
      verdict: needsClarification ? 'needs_clarification' : 'ok',
      summary: preflight?.trim() || '预检通过',
    });
  }

  // ── Phase 4: proposing（审批门控 + 修订循环 ≤3 轮） ──
  transitionPhase(ctx, 'proposing');
  for (;;) {
    const decision = await proposeAndWaitApproval(ctx);
    if (ctx.controller.signal.aborted) return;
    if (decision.approved) {
      break;
    }
    ctx.record.revisions += 1;
    if (ctx.record.revisions > MAX_REVISION_ROUNDS) {
      cancelTeamSession(ctx.record.threadId, '修订轮次超限，会话已终止');
      return;
    }
    const revised = await runLeadRevision(ctx, lead, decision.feedbackText);
    if (!revised) {
      cancelTeamSession(ctx.record.threadId, '修订计划生成失败');
      return;
    }
  }

  // ── Phase 5-8: executing → reviewing → synthesizing → delivering ──
  await runTailPhases(ctx, lead);
}

/**
 * 启动团队轮次（chat:send mode:'team' 分流入口；立即返回，状态机异步推进）
 */
export function startTeamTurn(input: {
  asyncWinId: string;
  threadId: string;
  text: string;
  settings: IdeTeamSettings;
  sessionModelId?: string;
  workspaceRoot?: string;
  streamNonce?: number;
  /** 轮次收尾回调（assistant 消息落库 + done 事件） */
  onFinish: (finalText: string) => void;
}): { ok: boolean; error?: string } {
  if (runtimeSessions.has(input.threadId)) {
    return { ok: false, error: 'team-session-in-flight' };
  }
  if (resolveLead(input.settings) === null) {
    return { ok: false, error: 'team-lead-missing：团队设置中无可用专家' };
  }

  const controller = new AbortController();
  const record: IdeTeamSessionRecord = {
    threadId: input.threadId,
    phase: 'researching',
    tasks: [],
    originalUserRequest: input.text,
    planSummary: '',
    pendingProposalId: null,
    revisions: 0,
    startedAt: Date.now(),
    updatedAt: Date.now(),
  };
  const ctx: TeamRuntimeContext = {
    asyncWinId: input.asyncWinId,
    streamNonce: input.streamNonce,
    workspaceRoot: input.workspaceRoot,
    sessionModelId: input.sessionModelId,
    settings: input.settings,
    controller,
    record,
    onFinish: input.onFinish,
  };
  runtimeSessions.set(input.threadId, ctx);
  persistRecord(record);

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
  ctx.controller.abort();
  for (const task of ctx.record.tasks) {
    if (task.status === 'in_progress' || task.status === 'pending') {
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
 * boot 期 reconcile：持久化中非 cancelled 的团队会话标记为 cancelled
 * （主进程重启后运行态已丢失，渲染层面板不得悬挂）
 */
export function reconcileTeamSessionsOnBoot(): void {
  const snapshot = readTeamSnapshot();
  let changed = false;
  for (const record of Object.values(snapshot.sessions)) {
    if (record.phase !== 'cancelled') {
      record.phase = 'cancelled';
      record.pendingProposalId = null;
      record.updatedAt = Date.now();
      changed = true;
    }
  }
  if (changed) {
    writeTeamSnapshot(snapshot);
    aiLogger.info('[ide-team] boot reconcile 完成：遗留运行态会话已标记 cancelled');
  }
}

// info 模块加载即执行 boot reconcile（与 chatRpc agent-session reconcile 同款语义）
reconcileTeamSessionsOnBoot();
