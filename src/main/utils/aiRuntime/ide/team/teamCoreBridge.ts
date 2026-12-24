/**
 * teamCoreBridge — osa-bridge 的 team.* 动作（IDE 侧，Team Core 唯一权威对外入口）。
 *
 * 请求：{ action, args: [ envelope ] }，envelope = { teamId, actorId, roster, payload }
 *   - roster：SA 群聊的成员关系快照 { leadId, members, workspace, enabled }
 *   - payload：动作入参（owner 已被 SA 译成 Bot id 字符串；depends_on → dependsOn 等驼峰由本层兼容）
 * 返回：{ ok: true, ... } 或 { ok: false, error, code }
 *
 * 语义：
 *   - 每次调用都先用 roster 同步团队快照（成员 / 开关 / 工作区）；roster 里 enabled=false 时拒绝。
 *   - 任务板只在 IDE 侧存储，不存在于 osa 本地；因此桥失败就是失败，不降级。
 */
import { randomUUID } from 'node:crypto';
import {
  applyTeamUpdate,
  archiveCompletedTasks,
  ensureTeam,
  getTeamList,
  getTeamSnapshot,
  toWireSnapshot,
} from './teamCoreStore';
import type {
  TeamMember,
  TeamTask,
  TeamTaskStatus,
  TeamUpdateCommand,
} from './teamCoreBoard';
import { TeamError, extractTeamErrorCode } from './teamCoreErrors';
import { formatOverlapHint, resolveMember, type TeamRosterInput, type TeamSnapshot } from './teamCoreBoard';
import { broadcastSaTeamEvent } from '../../../osa/serverHost/teamBroadcast';
import { buildTeamWeeklyReport } from './teamCoreReport';

/** 桥信封 */
export interface TeamBridgeEnvelope {
  /** 团队命名空间 */
  teamId?: string;
  /** 操作者成员 id */
  actorId?: string | number;
  /** 成员花名册快照 */
  roster?: TeamRosterInput;
  /** 动作入参 */
  payload?: Record<string, unknown>;
}

/** 结果对象 */
export interface TeamBridgeResult {
  /** 是否成功 */
  ok: boolean;
  /** 错误码（失败时） */
  code?: string;
  /** 错误文本（失败时） */
  error?: string;
  [k: string]: unknown;
}

/** 规范化入参别名：depends_on→dependsOn、task_id→taskId、expected_revision→expectedRevision、write_scopes→writeScopes */
function normalizePayload(raw: Record<string, unknown> | undefined): Record<string, unknown> {
  const src = raw ?? {};
  const out: Record<string, unknown> = { ...src };
  const alias: Array<[string, string]> = [
    ['task_id', 'taskId'],
    ['depends_on', 'dependsOn'],
    ['expected_revision', 'expectedRevision'],
    ['write_scopes', 'writeScopes'],
    ['parent_task_id', 'parentTaskId'],
  ];
  for (const [from, to] of alias) {
    if (out[to] === undefined && out[from] !== undefined) out[to] = out[from];
  }
  return out;
}

/** 从 envelope.roster 取出规范化后的花名册 */
function rosterOf(env: TeamBridgeEnvelope): TeamRosterInput {
  const r = env.roster ?? {};
  return { leadId: r.leadId !== undefined ? String(r.leadId) : '', members: r.members, ids: r.ids, names: r.names };
}

/** 将成员快照统一成带稳定名称的成员名单（缺名称时按 lead / member-N 生成） */
function fixedMembers(r: TeamRosterInput): { leadId: string; members: TeamMember[] } {
  const raw = Array.isArray(r.members) ? r.members : [];
  const leadId = r.leadId ? String(r.leadId) : String(raw.find((m) => m.isLead)?.id ?? raw[0]?.id ?? '');
  let seq = 0;
  const members: TeamMember[] = raw.map((m) => {
    const id = String(m.id);
    const isLead = id === leadId;
    let name = String(m.name ?? '').trim();
    if (!name) {
      if (isLead) name = 'lead';
      else {
        seq += 1;
        name = `member-${seq}`;
      }
    }
    return { id, name, isLead, instructions: m.instructions ? String(m.instructions) : undefined };
  });
  return { leadId, members };
}

/** 校验 envelope 必填字段；非法返回错误文本 */
function validateEnvelope(env: TeamBridgeEnvelope | undefined): string | null {
  if (!env || typeof env !== 'object') return '缺少信封对象';
  if (!String(env.teamId ?? '').trim()) return 'teamId 必填';
  if (env.actorId === undefined || String(env.actorId).trim() === '') return 'actorId 必填';
  return null;
}

/** 同步信封里的团队元数据（花名册 / 开关 / 工作区）到 Team Core */
async function syncEnvelope(env: TeamBridgeEnvelope): Promise<{ teamId: string; actorId: string; enabled: boolean; snapshot: TeamSnapshot }> {
  const teamId = String(env.teamId).trim();
  const actorId = String(env.actorId).trim();
  const fixed = fixedMembers(rosterOf(env));
  // 只读展示请求可以不带 roster：缺省字段保留 Team Core 现值，不能把刚关闭的团队重新写回 enabled
  const enabledFlag = env.roster && 'enabled' in env.roster ? (env.roster as { enabled?: boolean }).enabled !== false : undefined;
  const workspace = env.roster && 'workspace' in env.roster ? String((env.roster as { workspace?: string }).workspace ?? '') : undefined;
  const hasRoster = fixed.members.length > 0 || Boolean(fixed.leadId);
  const snapshot = await ensureTeam({
    teamId,
    ...(enabledFlag !== undefined ? { enabled: enabledFlag } : {}),
    ...(workspace !== undefined ? { workspace } : {}),
    ...(hasRoster ? { roster: fixed } : {}),
  });
  return { teamId, actorId, enabled: snapshot.enabled, snapshot };
}

/** 把命令 payload 转成 TeamUpdateCommand */
function toCommand(payload: Record<string, unknown>): TeamUpdateCommand {
  return {
    action: (String(payload.action ?? '') || '') as TeamUpdateCommand['action'],
    taskId: payload.taskId !== undefined ? String(payload.taskId) : undefined,
    title: payload.title !== undefined ? String(payload.title) : undefined,
    detail: payload.detail !== undefined ? String(payload.detail) : undefined,
    dependsOn: Array.isArray(payload.dependsOn) ? payload.dependsOn.map(String) : undefined,
    writeScopes: Array.isArray(payload.writeScopes) ? payload.writeScopes.map(String) : undefined,
    owner: payload.owner !== undefined && payload.owner !== null ? String(payload.owner) : undefined,
    parentTaskId: payload.parentTaskId !== undefined ? String(payload.parentTaskId) : undefined,
  };
}

/** 失败响应 */
function fail(code: string | undefined, error: string): TeamBridgeResult {
  return code ? { ok: false, code, error } : { ok: false, error };
}

/** 成功响应：任务视图对外用 owner 展示（ownerName ?? ownerId） */
function publicTask(t: TeamTask): Record<string, unknown> {
  const { ownerId, ownerName, ...rest } = t;
  return { ...rest, owner: ownerName || ownerId || '' };
}

/** 处理一次 team.* 动作；返回可直接 JSON 化的结果 */
export async function handleTeamBridgeAction(
  action: string,
  env: TeamBridgeEnvelope | undefined,
  now: number = Date.now(),
): Promise<TeamBridgeResult> {
  const invalid = validateEnvelope(env);
  if (invalid || !env) return fail('TEAM_TASK_INVALID', invalid ?? '无效请求');
  try {
    const payload = normalizePayload((env.payload ?? {}) as Record<string, unknown>);
    if (action === 'team.snapshot') {
      const { snapshot } = await syncEnvelope(env);
      const includeTasks = payload.includeTasks !== false && payload.includeTasks !== 'false';
      // 默认隐藏已归档任务；周报与归档查看可显式带上
      const includeArchived = payload.includeArchived === true || payload.includeArchived === 'true';
      return {
        ok: true,
        snapshot: {
          ...toWireSnapshot(snapshot),
          tasks: includeTasks ? snapshot.tasks.filter((t) => !t.deleted && (includeArchived || !t.archivedAt)).map(publicTask) : [],
        },
      };
    }
    if (action === 'team.list') {
      const { teamId } = await syncEnvelope(env);
      const filter: {
        status?: 'pending' | 'in_progress' | 'completed';
        owner?: string;
        unowned?: boolean;
        offset?: number;
        limit?: number;
      } = {};
      if (payload.status === 'pending' || payload.status === 'in_progress' || payload.status === 'completed') filter.status = payload.status;
      if (payload.owner !== undefined && String(payload.owner).trim()) filter.owner = String(payload.owner);
      if (payload.unowned !== undefined) filter.unowned = payload.unowned === true || payload.unowned === 'true';
      if (payload.offset !== undefined) filter.offset = Number(payload.offset);
      if (payload.limit !== undefined) filter.limit = Number(payload.limit);
      const page = await getTeamList({ teamId, filter });
      return { ok: true, ...page, tasks: page.tasks.map(publicTask) };
    }
    if (action === 'team.get') {
      const { snapshot } = await syncEnvelope(env);
      const taskId = String(payload.taskId ?? '').trim();
      const t = snapshot.tasks.find((x) => x.id === taskId && !x.deleted);
      if (!t) return fail('TEAM_TASK_NOT_FOUND', `没有任务 ${taskId}`);
      return { ok: true, task: publicTask(t) };
    }
    if (action === 'team.update') {
      const { teamId, actorId, enabled } = await syncEnvelope(env);
      if (!enabled) return fail('TEAM_DISABLED', '团队模式未开启');
      const command = toCommand(payload);
      // owner 支持传群内名（lead / member-2）或成员 id；统一解析为 id 再做权限校验
      const before = await getTeamSnapshot(teamId);
      if (command.owner && before) {
        const target = resolveMember(before.roster, command.owner);
        if (target) command.owner = target.id;
      }
      const expectedRevision = payload.expectedRevision !== undefined ? Number(payload.expectedRevision) : undefined;
      const { result } = await applyTeamUpdate({ teamId, actorId, command, expectedRevision, now });
      // 成功后广播一帧任务更新（SA 窗口订阅者据此刷新任务板；不叫醒任何 Agent）
      broadcastSaTeamEvent({ type: 'team/task', teamId, task: publicTask(result.task) });
      const hints = formatOverlapHint(result.overlaps);
      return {
        ok: true,
        task: publicTask(result.task),
        overlaps: result.overlaps,
        ...(hints ? { hint: hints } : {}),
      };
    }
    if (action === 'team.stats') {
      // 成员画像（只读）：每成员「已完成 n · 进行中 m · 待认领 k」+ 最近 3 条任务，子代理产出归到根成员；无任务成员不列
      const { snapshot } = await syncEnvelope(env);
      // 每成员的计数与最近任务（按最近更新时间倒序取前 3 条）
      const byOwner = new Map<
        string,
        { completed: number; inProgress: number; pending: number; recent: Array<{ id: string; title: string; status: TeamTaskStatus; updatedAt: number }> }
      >();
      for (const t of snapshot.tasks) {
        if (t.deleted || t.parentTaskId) continue;
        const owner = t.ownerId ?? '';
        if (!owner) continue;
        const root = owner.startsWith('sub:') ? owner.slice(4).split('/')[0] : owner;
        const row = byOwner.get(root) ?? { completed: 0, inProgress: 0, pending: 0, recent: [] };
        if (t.status === 'completed') row.completed += 1;
        else if (t.status === 'in_progress') row.inProgress += 1;
        else if (t.status === 'pending') row.pending += 1;
        row.recent.push({ id: t.id, title: t.title, status: t.status, updatedAt: t.updatedAt });
        byOwner.set(root, row);
      }
      const stats = snapshot.roster.members
        .map((m) => {
          const row = byOwner.get(m.id);
          return {
            id: m.id,
            name: m.name,
            completed: row?.completed ?? 0,
            inProgress: row?.inProgress ?? 0,
            pending: row?.pending ?? 0,
            recent: (row?.recent ?? []).slice().sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 3),
          };
        })
        .filter((row) => row.completed > 0 || row.inProgress > 0 || row.pending > 0);
      return { ok: true, stats };
    }
    if (action === 'team.archive') {
      // 归档已完成任务：打归档时间后从默认任务板隐藏，仍保留供周报与画像统计
      const { teamId, enabled } = await syncEnvelope(env);
      if (!enabled) return fail('TEAM_DISABLED', '团队模式未开启');
      const { archived } = await archiveCompletedTasks({ teamId, now });
      if (archived > 0) broadcastSaTeamEvent({ type: 'team/task', teamId, archived });
      return { ok: true, archived };
    }
    if (action === 'team.report') {
      // 周报导出：按传入的周区间（本地周一 00:00 ~ 下周一 00:00）生成 Markdown，含归档任务
      const { snapshot } = await syncEnvelope(env);
      const from = Number(payload.from ?? 0);
      const to = Number(payload.to ?? 0);
      if (!Number.isFinite(from) || !Number.isFinite(to) || from <= 0 || to <= from) {
        return fail('TEAM_TASK_INVALID', '周报时间区间不合法（需要 from > 0 且 to > from）');
      }
      return { ok: true, markdown: buildTeamWeeklyReport({ snapshot, from, to, now }) };
    }
    return fail('TEAM_TASK_INVALID', `未知的团队动作：${action}`);
  } catch (e) {
    if (e instanceof TeamError) return fail(e.code, e.message);
    const code = extractTeamErrorCode(e);
    return fail(code, e instanceof Error ? e.message : String(e));
  }
}

/** 把桥信封里的团队 id 生成器：群聊团队命名空间 */
export function saGroupTeamId(groupId: number | string): string {
  return `sa-group:${String(groupId)}`;
}

/** IDE 专家团的团队命名空间 */
export function ideThreadTeamId(threadId: string): string {
  return `ide-thread:${threadId}`;
}

/** 新生成本地团队 id（聊天里首次开启时用） */
export function newLocalTeamId(): string {
  return `local:${randomUUID()}`;
}
