/**
 * expertTeamBridge — IDE 专家团（Team 模式）与 Team Core 任务板的接线。
 *
 * 背景：专家团原先把任务存在线程快照里（record.tasks）；现在统一以 IDE 侧 Team Core 为唯一权威。
 * 本模块负责把一个专家团轮次的任务映射成 Team Core 任务板上的任务，并提供：
 *   - 把专家团任务的初始 DAG（来自 Lead 规划）一次性写入任务板；
 *   - 专家 claim / complete / release 走 Team Core（CAS），返回任务板上的 revision；
 *   - 供编排器查询当前任务板快照（持久化、可恢复）。
 * 团队命名空间：ide-thread:<threadId>；成员为专家（owner = 专家 id，展示名 = 专家名）。
 * 注：executor 仍是 IDE 自己的专家执行栈（streamText + buildIdeToolSet），
 *     本模块只替换任务板的存储与所有权语义，不引入其他运行时。
 */
import {
  applyTeamUpdate,
  ensureTeam,
  getTeamList,
  getTeamSnapshot,
} from './teamCoreStore';
import { formatOverlapHint, type TeamTask } from './teamCoreBoard';

/** 专家团团队命名空间 */
export function expertTeamId(threadId: string): string {
  return `ide-thread:${threadId}`;
}

/** 专家团成员描述 */
export interface ExpertTeamMember {
  /** 专家 id */
  id: string;
  /** 专家名（作为 owner 展示名） */
  name: string;
  /** 是否协调者（Lead） */
  isLead: boolean;
  /** 职责摘要 */
  instructions?: string;
}

/** 初始计划任务（来自 Lead 规划输出） */
export interface ExpertPlanTask {
  /** 我方临时键（用于依赖映射） */
  key: string;
  /** 标题 */
  title: string;
  /** 描述 */
  description: string;
  /** 依赖的临时键 */
  dependsOn?: string[];
  /** 写入范围提示 */
  writeScopes?: string[];
  /** 指派给哪个专家 id（可空 = 无主待认领） */
  expertId?: string;
}

/** 任务板映射结果：我方 key → taskId */
export interface ExpertBoardRef {
  /** 团队 id */
  teamId: string;
  /** 临时键 → Team Core taskId */
  byKey: Record<string, string>;
  /** 当前快照 */
  tasks: TeamTask[];
}

/**
 * 初始化专家团团队与任务板：把本轮 Lead 规划任务写入 Team Core。
 * 新轮次时先 reset，避免上一轮任务残留导致编号歧义（历史轮次已在自己的 team 命名空间里归档）。
 */
export async function initExpertTeamBoard(input: {
  threadId: string;
  workspace: string;
  members: ExpertTeamMember[];
  planTasks: ExpertPlanTask[];
}): Promise<ExpertBoardRef> {
  const teamId = expertTeamId(input.threadId);
  // 每轮使用独立命名空间后缀，避免同一线程多轮任务混板
  const roundTeamId = `${teamId}:r${Date.now()}`;
  const lead = input.members.find((m) => m.isLead);
  await ensureTeam({
    teamId: roundTeamId,
    enabled: true,
    workspace: input.workspace,
    roster: { leadId: lead?.id ?? '', members: input.members },
  });
  const byKey: Record<string, string> = {};
  // 先创建所有任务拿到稳定 taskId，再补依赖（依赖需要真实 taskId）
  const created: Array<{ key: string; taskId: string; revision: number }> = [];
  for (const t of input.planTasks) {
    const r = await applyTeamUpdate({
      teamId: roundTeamId,
      actorId: lead?.id ?? input.members[0]?.id ?? '',
      command: {
        action: 'create',
        title: t.title || t.key,
        detail: t.description,
        writeScopes: t.writeScopes,
        owner: t.expertId,
      },
    });
    byKey[t.key] = r.result.task.id;
    created.push({ key: t.key, taskId: r.result.task.id, revision: r.result.task.revision });
  }
  // 第二轮：补依赖（CAS 用刚拿到的 revision）
  for (const t of input.planTasks) {
    const deps = (t.dependsOn ?? []).map((k) => byKey[k]).filter(Boolean);
    if (!deps.length) continue;
    const c = created.find((x) => x.key === t.key);
    if (!c) continue;
    await applyTeamUpdate({
      teamId: roundTeamId,
      actorId: lead?.id ?? input.members[0]?.id ?? '',
      command: { action: 'edit', taskId: c.taskId, dependsOn: deps },
      expectedRevision: c.revision,
    });
  }
  const snap = await getTeamSnapshot(roundTeamId);
  return { teamId: roundTeamId, byKey, tasks: snap?.tasks ?? [] };
}

/** 专家认领任务（就绪检查 + CAS 都在 Team Core 内完成） */
export async function claimExpertTask(input: {
  teamId: string;
  expertId: string;
  taskId: string;
  expectedRevision: number;
}): Promise<{ ok: true; task: TeamTask; hint: string } | { ok: false; error: string }> {
  try {
    const r = await applyTeamUpdate({
      teamId: input.teamId,
      actorId: input.expertId,
      command: { action: 'claim', taskId: input.taskId },
      expectedRevision: input.expectedRevision,
    });
    return { ok: true, task: r.result.task, hint: formatOverlapHint(r.result.overlaps) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** 专家完成任务（必须作者本人或 Lead；CAS 校验 revision） */
export async function completeExpertTask(input: {
  teamId: string;
  expertId: string;
  taskId: string;
  expectedRevision: number;
}): Promise<{ ok: true; task: TeamTask } | { ok: false; error: string }> {
  try {
    const r = await applyTeamUpdate({
      teamId: input.teamId,
      actorId: input.expertId,
      command: { action: 'complete', taskId: input.taskId },
      expectedRevision: input.expectedRevision,
    });
    return { ok: true, task: r.result.task };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** 查询团队任务板当前快照（只读） */
export async function readExpertTeamBoard(teamId: string): Promise<TeamTask[]> {
  const page = await getTeamList({ teamId, filter: { limit: 100 } });
  return page.tasks;
}
