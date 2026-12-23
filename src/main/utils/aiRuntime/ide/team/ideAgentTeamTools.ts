/**
 * ideAgentTeamTools — IDE 团队模式 v2 的模型面工具（Lead 用它自主拆解/认领任务）。
 *
 * v2 模型：team 模式 = 普通线程 Agent（Lead）直接运行，不再走 8 阶段状态机；
 * 工具共享 Team Core 任务板（teamId = ide-thread:<threadId>），Lead 可以自行创建任务，
 * 并通过 IDE 既有 TaskCreate 等子代理能力承担 subagent 树。
 */
import { tool as aiTool } from 'ai';
import { z } from 'zod';
import { applyTeamUpdate, ensureTeam, getTeamList, getTeamSnapshot } from './teamCoreStore';
import type { TeamMember, TeamSnapshot, TeamTask, TeamTaskFilter, TeamUpdateCommand } from './teamCoreBoard';

/** IDE 团队 Lead 的团队策略提示段（注入 system prompt） */
export const IDE_TEAM_POLICY_PROMPT = [
  '你正在「团队模式」下工作，是这个团队的 Team Lead。',
  '本线程有一块共享任务板（由 Team Core 持久化）：用 team_task_create 拆解任务、team_task_list / team_task_get 查看、team_task_update 更新（认领 claim、完成 complete 等，写前需带 expected_revision）。',
  '需要人手时用 IDE 的子代理能力（TaskCreate 等）派生队友，把任务说清楚；队友会在自己的子代理会话里完成工作。',
  '任务板变化不会自动唤醒谁；需要谁行动就直接给它下发任务。list_agents 可查看团队成员（lead 与已派生的子代理）。',
  '任务拆解要具体可执行；依赖未完成的任务不能认领；写入范围（write_scopes）只是提示不是锁。',
].join('\n');

/** Lead 成员 id（单代理团队 v2 的固定协调者身份） */
const LEAD_ID = 'lead';

/** 团队工具集构建入参 */
export interface IdeTeamToolsInput {
  /** 线程 id（团队命名空间用） */
  threadId: string;
  /** 共享工作区根（可为空） */
  workspaceRoot?: string;
  /** 调用方成员 id（Lead 为 'lead'；子代理为其 taskId，如 ta-3） */
  actorId?: string;
  /** 调用方在团队里的展示名（子代理默认 sub:<actorId>） */
  actorName?: string;
}

/** 正在以团队模式运行的线程（主代理建工具时登记，子代理建工具时据此继承团队身份） */
const teamModeThreads = new Set<string>();

/** 标记线程是否处于团队模式（主代理 buildIdeToolSet 时登记/清除） */
export function markIdeThreadTeamMode(threadId: string, on: boolean): void {
  if (on) teamModeThreads.add(threadId);
  else teamModeThreads.delete(threadId);
}

/** 查询线程是否处于团队模式（子代理判断是否注入团队工具） */
export function isIdeThreadTeamMode(threadId: string): boolean {
  return teamModeThreads.has(threadId);
}

/** 把工具结果序列化成模型可读字符串 */
function toText(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/** 团队工具构造：每次调用都先确保团队存在（enabled + roster + workspace） */
export function buildIdeTeamTools(input: IdeTeamToolsInput): Record<string, unknown> {
  /** 团队命名空间：与 SA 群团队（sa-group:*）不冲突 */
  const teamId = `ide-thread:${input.threadId}`;
  /** 调用方成员 id：Lead 或子代理 */
  const actorId = input.actorId?.trim() || LEAD_ID;
  /** 调用方展示名 */
  const actorName = input.actorName?.trim() || (actorId === LEAD_ID ? 'lead' : `sub:${actorId}`);
  /** 花名册基础项：Lead */
  const leadMember: TeamMember = { id: LEAD_ID, name: 'lead', isLead: true };

  /** 确保团队已初始化（幂等；保留已登记的子代理成员，不因 Lead 调用把队友踢出花名册；工作区为空时不覆盖已有值） */
  async function ensure(): Promise<void> {
    const snap = await getTeamSnapshot(teamId);
    const merged = new Map<string, TeamMember>();
    merged.set(LEAD_ID, leadMember);
    for (const m of snap?.roster?.members ?? []) merged.set(m.id, m);
    if (!merged.has(actorId)) {
      merged.set(actorId, { id: actorId, name: actorName, isLead: false });
    }
    await ensureTeam({
      teamId,
      enabled: true,
      ...(input.workspaceRoot ? { workspace: input.workspaceRoot } : {}),
      roster: { leadId: LEAD_ID, members: [...merged.values()] },
    });
  }

  /** 统一错误包（不抛到工具执行层，返回给模型自纠） */
  function fail(e: unknown): string {
    const code = e && typeof e === 'object' && 'code' in e ? String((e as { code?: unknown }).code ?? '') : '';
    return toText({ ok: false, ...(code ? { code } : {}), error: e instanceof Error ? e.message : String(e) });
  }

  /** 列表工具：按过滤条件查任务板 */
  const team_task_list = aiTool({
    description: '查看当前线程团队任务板上的任务。可按 status / owner / unowned 过滤；分页用 offset/limit。',
    inputSchema: z.object({
      status: z.enum(['pending', 'in_progress', 'completed']).optional(),
      owner: z.string().optional(),
      unowned: z.boolean().optional(),
      offset: z.number().int().optional(),
      limit: z.number().int().optional(),
    }),
    execute: async (arg: {
      status?: 'pending' | 'in_progress' | 'completed';
      owner?: string;
      unowned?: boolean;
      offset?: number;
      limit?: number;
    }): Promise<string> => {
      try {
        await ensure();
        const filter: TeamTaskFilter = {
          ...(arg.status ? { status: arg.status } : {}),
          ...(arg.owner ? { owner: arg.owner } : {}),
          ...(arg.unowned !== undefined ? { unowned: arg.unowned } : {}),
          ...(arg.offset !== undefined ? { offset: arg.offset } : {}),
          ...(arg.limit !== undefined ? { limit: arg.limit } : {}),
        };
        return toText(await getTeamList({ teamId, filter }));
      } catch (e) {
        return fail(e);
      }
    },
  });

  /** 读取单个任务（含 dependsOn / writeScopes / revision） */
  const team_task_get = aiTool({
    description: '读取团队任务板上的一个任务详情（含 revision，用于后续 CAS 更新）。',
    inputSchema: z.object({ task_id: z.string().min(1) }),
    execute: async (arg: { task_id: string }): Promise<string> => {
      try {
        await ensure();
        const snap = await getTeamSnapshot(teamId);
        const task = snap?.tasks.find((t) => t.id === arg.task_id && !t.deleted);
        if (!task) return toText({ ok: false, code: 'TEAM_TASK_NOT_FOUND', error: `没有任务 ${arg.task_id}` });
        return toText({ ok: true, task });
      } catch (e) {
        return fail(e);
      }
    },
  });

  /** 新建任务（独立工具：等价 team_task_update action=create） */
  const team_task_create = aiTool({
    description: '在团队任务板上新建一个任务：标题、可选详情/依赖（depends_on 任务编号）/写入范围（write_scopes 相对工作区）/负责人 owner；parent_task_id 用于在自有任务下建子任务（顶层任务仅协调者能建，子任务只能派给自己派生的子代理）。',
    inputSchema: z.object({
      title: z.string().min(1),
      detail: z.string().optional(),
      depends_on: z.array(z.string()).optional(),
      write_scopes: z.array(z.string()).optional(),
      owner: z.string().optional(),
      parent_task_id: z.string().optional(),
    }),
    execute: async (arg: {
      title: string;
      detail?: string;
      depends_on?: string[];
      write_scopes?: string[];
      owner?: string;
      parent_task_id?: string;
    }): Promise<string> => {
      try {
        await ensure();
        const command: TeamUpdateCommand = {
          action: 'create',
          title: arg.title,
          ...(arg.detail !== undefined ? { detail: arg.detail } : {}),
          ...(arg.depends_on !== undefined ? { dependsOn: arg.depends_on } : {}),
          ...(arg.write_scopes !== undefined ? { writeScopes: arg.write_scopes } : {}),
          ...(arg.owner !== undefined ? { owner: arg.owner } : {}),
          ...(arg.parent_task_id ? { parentTaskId: arg.parent_task_id } : {}),
        };
        const r = await applyTeamUpdate({ teamId, actorId, command });
        return toText({ ok: true, task: r.result.task, overlaps: r.result.overlaps });
      } catch (e) {
        return fail(e);
      }
    },
  });

  /** 更新任务（claim / complete / release / reopen / edit / delete，CAS via expected_revision） */
  const team_task_update = aiTool({
    description:
      '更新团队任务板：action 为 claim / complete / release / reopen / edit / delete。必须带 expected_revision（先 team_task_get 拿 rev，或在 create / 上次返回的 task.revision 里取）。' +
      '只有 Lead 能改别人的任务或重新分配；revision 过期会被拒绝（再 team_task_get 一次拿新 revision）。',
    inputSchema: z.object({
      action: z.enum(['claim', 'complete', 'release', 'reopen', 'edit', 'delete']),
      task_id: z.string().min(1),
      expected_revision: z.number().int(),
      title: z.string().optional(),
      detail: z.string().optional(),
      depends_on: z.array(z.string()).optional(),
      write_scopes: z.array(z.string()).optional(),
      owner: z.string().optional(),
    }),
    execute: async (arg: {
      action: 'claim' | 'complete' | 'release' | 'reopen' | 'edit' | 'delete';
      task_id: string;
      expected_revision: number;
      title?: string;
      detail?: string;
      depends_on?: string[];
      write_scopes?: string[];
      owner?: string;
    }): Promise<string> => {
      try {
        await ensure();
        const command: TeamUpdateCommand = {
          action: arg.action,
          taskId: arg.task_id,
          ...(arg.title !== undefined ? { title: arg.title } : {}),
          ...(arg.detail !== undefined ? { detail: arg.detail } : {}),
          ...(arg.depends_on !== undefined ? { dependsOn: arg.depends_on } : {}),
          ...(arg.write_scopes !== undefined ? { writeScopes: arg.write_scopes } : {}),
          ...(arg.owner !== undefined ? { owner: arg.owner } : {}),
        };
        const r = await applyTeamUpdate({
          teamId,
          actorId,
          command,
          expectedRevision: arg.expected_revision,
        });
        return toText({ ok: true, task: r.result.task, overlaps: r.result.overlaps });
      } catch (e) {
        return fail(e);
      }
    },
  });

  /** 团队快照：任务板 + 花名册（供 Lead 总览） */
  const team_snapshot = aiTool({
    description: '读取当前团队的快照：团队 id、共享工作区、成员花名册与任务板（含所有未删除任务）。',
    inputSchema: z.object({ include_tasks: z.boolean().optional() }),
    execute: async (arg: { include_tasks?: boolean }): Promise<string> => {
      try {
        await ensure();
        const snap = (await getTeamSnapshot(teamId)) as TeamSnapshot | undefined;
        const tasks = (snap?.tasks ?? []).filter((t) => !t.deleted);
        return toText({
          ok: true,
          snapshot: {
            teamId,
            enabled: snap?.enabled ?? true,
            workspace: snap?.workspace ?? '',
            roster: snap?.roster ?? { leadId: LEAD_ID, members: [leadMember] },
            ...(arg.include_tasks === false ? {} : { tasks }),
            updatedAt: snap?.updatedAt ?? 0,
          },
        });
      } catch (e) {
        return fail(e);
      }
    },
  });

  /** 团队成员花名册（Lead + 已登记的子代理队友） */
  const list_agents = aiTool({
    description: '列出当前团队的全部成员（lead 与 Lead 派生的 subagent 队友，含各自团队名与是否协调者）。',
    inputSchema: z.object({}),
    execute: async (): Promise<string> => {
      try {
        await ensure();
        const snap = await getTeamSnapshot(teamId);
        return toText({
          ok: true,
          teamId,
          agents: snap?.roster?.members ?? [leadMember],
        });
      } catch (e) {
        return fail(e);
      }
    },
  });

  return { team_task_create, team_task_list, team_task_get, team_task_update, team_snapshot, list_agents };
}

/** 工具返回给模型的紧凑任务视图（给测试/调用方用） */
export function toCompactTask(task: TeamTask): string {
  return toText({ id: task.id, title: task.title, status: task.status, owner: task.ownerName || task.ownerId, revision: task.revision });
}
