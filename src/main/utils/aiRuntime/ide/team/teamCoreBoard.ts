/**
 * teamCore — 团队协作任务板核心（唯一权威逻辑，无 IO）。
 *
 * 语义：一棵团队树 / 一个常驻群聊共用一块任务板。
 * - 任务状态：pending → in_progress → completed；delete 保留墓碑；reopen 可把 completed 重新打开。
 * - 只有 pending 且依赖全部 completed 的任务可 claim。
 * - 修改必须带 expectedRevision（CAS），过期返回 TEAM_TASK_STALE_REVISION。
 * - 只有 lead 能把任务分配给其他成员或改别人的任务；普通成员只能 claim 就绪任务、改自己负责的任务。
 * - writeScopes 只做重叠提示（advisory），不是锁；不阻止认领。
 */
import type { TeamMachineError } from './teamCoreErrors';

/** 任务状态 */
export type TeamTaskStatus = 'pending' | 'in_progress' | 'completed';

/** 任务板上的一个任务（完整版本化快照） */
export interface TeamTask {
  /** 任务编号，形如 task-3 */
  id: string;
  /** 标题 */
  title: string;
  /** 详情 / 验收标准 */
  detail: string;
  /** 状态 */
  status: TeamTaskStatus;
  /** 负责人（群内成员 id 字符串）；无主为空串 */
  ownerId: string;
  /** 负责人展示名（lead / member-2…）；无主为空串 */
  ownerName: string;
  /** 父任务编号（顶层任务为空） */
  parentTaskId?: string;
  /** 创建者身份（lead / member-N / sub:...） */
  createdBy?: string;
  /** 依赖的任务编号列表 */
  dependsOn: string[];
  /** 预期修改的路径前缀（相对团队工作区）；只作重叠提示 */
  writeScopes: string[];
  /** 创建时间（ms） */
  createdAt: number;
  /** 完成时间（ms）；仅 completed 有值，reopen / claim 后清空 */
  completedAt?: number;
  /** 归档时间（ms）；归档后从默认任务板隐藏，仍保留供周报与统计使用 */
  archivedAt?: number;
  /** 最近更新时间（ms） */
  updatedAt: number;
  /** 版本号；每次变更 +1，CAS 用 */
  revision: number;
  /** 是否被删除（墓碑） */
  deleted: boolean;
}

/** 团队协作快照：任务板 + 模式 + 成员花名册 */
export interface TeamSnapshot {
  /** 快照结构版本（缺省 1；用于未来迁移与损坏检测） */
  schemaVersion?: number;
  /** 团队命名空间，如 sa-group:12 / ide-thread:abc */
  teamId: string;
  /** 是否开启团队模式 */
  enabled: boolean;
  /** 共享工作区（绝对路径；空串 = 未绑定） */
  workspace: string;
  /** 共享工作区快照的生成时间 */
  workspaceUpdatedAt: number;
  /** 成员花名册 */
  roster: TeamRoster;
  /** 任务板（不含已删除任务） */
  tasks: TeamTask[];
  /** 最近一次任务编号序号 */
  nextSeq: number;
  /** 最近更新时间 */
  updatedAt: number;
}

/** 成员花名册 */
export interface TeamRoster {
  /** 协调者成员 id */
  leadId: string;
  /** 成员列表（群内成员关系，不是 Bot 实体） */
  members: TeamMember[];
}

/** 群内成员（团队身份） */
export interface TeamMember {
  /** 成员 id（SA 侧为 Bot id 字符串；IDE 侧为专家 id） */
  id: string;
  /** 团队内名称：lead / member-2… */
  name: string;
  /** 是否协调者 */
  isLead: boolean;
  /** 职责摘要 */
  instructions?: string;
}

/** 成员花名册输入（兼容 {leadId, members} 与 {leadId, ids:[{id,name}]} 两种来源） */
export interface TeamRosterInput {
  /** 协调者 id */
  leadId?: string;
  /** 成员列表 */
  members?: Array<Partial<TeamMember> & { id: string | number }>;
  /** 兼容 SA 花名册里的成员 ids（裸 id 列表） */
  ids?: Array<string | number>;
  /** 兼容 SA 花名册里的成员 names */
  names?: string[];
}

/** 任务查询过滤 */
export interface TeamTaskFilter {
  /** 只看这个状态 */
  status?: TeamTaskStatus;
  /** 只看这个负责人（成员名或成员 id） */
  owner?: string;
  /** 只看无主任务；与 owner 互斥 */
  unowned?: boolean;
  /** 偏移 */
  offset?: number;
  /** 每页条数（默认 50，上限 100） */
  limit?: number;
}

/** 分页结果 */
export interface TeamTaskPage {
  /** 当前页任务 */
  tasks: TeamTask[];
  /** 符合条件的总数 */
  total: number;
  /** 偏移 */
  offset: number;
  /** 本页条数 */
  limit: number;
}

/** 写入重叠警告（advisory） */
export interface TeamScopeOverlap {
  /** 与当前任务重叠的进行中任务编号 */
  otherTaskId: string;
  /** 重叠的前缀 */
  scope: string;
}

/** 创建 / 编辑任务的公共入参 */
export interface TeamTaskDraft {
  /** 父任务编号（创建子任务时传；仅 owner 可建） */
  parentTaskId?: string;
  /** 标题 */
  title?: string;
  /** 详情 */
  detail?: string;
  /** 依赖的任务编号 */
  dependsOn?: string[];
  /** 预期修改路径前缀 */
  writeScopes?: string[];
}

/** 更新任务命令（action 决定语义；revision 由入口补齐） */
export interface TeamUpdateCommand extends TeamTaskDraft {
  /** 操作类型 */
  action: 'create' | 'claim' | 'complete' | 'release' | 'reopen' | 'edit' | 'delete';
  /** 目标任务编号（create 可省略） */
  taskId?: string;
  /** 分配 / 转移给这个负责人（需 lead 权限） */
  owner?: string;
}

/** 记入日志的变更事件 */
export interface TeamTaskEvent {
  /** 事件类型 */
  type: 'team/task';
  /** 事件产生时间 */
  at: number;
  /** 事件写入的任务快照 */
  task: TeamTask;
}

/** 命令结果 */
export interface TeamCommandResult {
  /** 提交后的任务快照 */
  task: TeamTask;
  /** 与进行中任务的重叠提示 */
  overlaps: TeamScopeOverlap[];
}

/** 任务操作错误构造器（由调用方传入，便于类型化错误码） */
export type TeamErrorFactory = (code: TeamMachineError, detail?: string) => Error;

/** 团队上下文：执行命令所需的最小状态 */
export interface TeamContext {
  /** 任务板快照 */
  snapshot: TeamSnapshot;
  /** 当前操作的成员 id */
  actorId: string;
  /** 当前时间（ms） */
  now: number;
}

/** 规范化路径前缀：统一分隔符、去首尾空白与冗余尾斜杠、禁止绝对路径与 .. */
export function normalizeScope(raw: string): string {
  const s = String(raw ?? '').trim().replace(/\\/g, '/');
  if (!s || s === '.') return '';
  if (/^[a-zA-Z]:/.test(s) || s.startsWith('/')) return '';
  if (s.split('/').includes('..')) return '';
  return s.replace(/\/+/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
}

/** 两个前缀是否可能写到同一批文件：相等或一方是另一方的目录前缀 */
export function scopesOverlap(a: string, b: string): boolean {
  if (!a || !b) return false;
  return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
}

/** 列出与本任务写范围重叠的进行中任务（不含自己） */
export function findScopeOverlaps(tasks: TeamTask[], task: TeamTask): TeamScopeOverlap[] {
  const out: TeamScopeOverlap[] = [];
  if (task.status !== 'in_progress' && task.status !== 'pending') return out;
  for (const other of tasks) {
    if (other.deleted || other.id === task.id || other.status !== 'in_progress') continue;
    for (const scope of task.writeScopes) {
      const hit = other.writeScopes.find((s) => scopesOverlap(scope, s));
      if (hit) {
        out.push({ otherTaskId: other.id, scope });
        break;
      }
    }
  }
  return out;
}

/** 依赖未完成的编号列表（排除自己） */
export function incompleteDependencies(tasks: TeamTask[], task: TeamTask): string[] {
  const byId = new Map(tasks.filter((t) => !t.deleted).map((t) => [t.id, t]));
  return task.dependsOn.filter((dep) => {
    if (dep === task.id) return true;
    const d = byId.get(dep);
    return !d || d.status !== 'completed';
  });
}

/** 任务是否就绪（pending 且依赖全部完成） */
export function isTaskReady(tasks: TeamTask[], task: TeamTask): boolean {
  return task.status === 'pending' && incompleteDependencies(tasks, task).length === 0;
}

/** 冲突提示常量 */
const STALE = 'TEAM_TASK_STALE_REVISION';
/** 任务不存在 */
const NOT_FOUND = 'TEAM_TASK_NOT_FOUND';
/** 权限不足 */
const DENIED = 'TEAM_TASK_FORBIDDEN';
/** 阻塞（状态或依赖不满足） */
const BLOCKED = 'TEAM_TASK_BLOCKED';
/** 入参非法 */
const INVALID = 'TEAM_TASK_INVALID';

/** 按成员 id 或展示名解析成员；找不到返回 undefined */
export function resolveMember(roster: TeamRoster, key: string): TeamMember | undefined {
  const k = String(key ?? '').trim().replace(/^@/, '').toLowerCase();
  if (!k) return undefined;
  return roster.members.find((m) => m.id.toLowerCase() === k || m.name.toLowerCase() === k);
}

/** 校验并规范化依赖：不能有自己、不能有重复、必须都已存在 */
function cleanDeps(raw: string[] | undefined, selfId: string | undefined, tasks: TeamTask[], err: TeamErrorFactory): string[] {
  const list = Array.from(new Set((raw ?? []).map((x) => String(x).trim()).filter(Boolean)));
  for (const dep of list) {
    if (dep === selfId) throw err(INVALID, '任务不能依赖自己');
    const target = tasks.find((t) => t.id === dep && !t.deleted);
    if (!target) throw err(INVALID, `依赖的任务不存在：${dep}`);
  }
  return list;
}

/** 校验写范围：绝对路径、盘符路径、.. 越界一律拒绝（不静默丢弃） */
function cleanScopes(raw: string[] | undefined, err: TeamErrorFactory): string[] {
  const list: string[] = [];
  for (const item of raw ?? []) {
    const trimmed = String(item ?? '').trim();
    if (!trimmed) continue;
    const s = normalizeScope(trimmed);
    if (!s) throw err(INVALID, `write_scopes 只能是相对工作区的路径前缀，拒绝：${trimmed}`);
    list.push(s);
  }
  return Array.from(new Set(list));
}

/** 克隆任务（避免调用方改到任务板里的对象） */
function cloneTask(t: TeamTask): TeamTask {
  return { ...t, dependsOn: [...t.dependsOn], writeScopes: [...t.writeScopes] };
}

/** 推断成员展示名 */
function ownerNameOf(roster: TeamRoster, id: string): string {
  if (!id) return '';
  return roster.members.find((m) => m.id === id)?.name ?? id;
}

/** 校验 actor 是当前团队成员，返回成员 */
function requireActor(roster: TeamRoster, actorId: string, err: TeamErrorFactory): TeamMember {
  const actor = roster.members.find((m) => m.id === actorId);
  if (actor) return actor;
  // 子代理身份：sub:<注册成员 id>/sub-N（可递归），只能作为非协调者执行者
  if (actorId.startsWith('sub:')) {
    const root = actorId.slice(4).split('/')[0];
    if (roster.members.some((m) => m.id === root)) {
      return { id: actorId, name: actorId, isLead: false };
    }
  }
  throw err(DENIED, '操作者不是本团队成员');
}

/** 找任务（不含墓碑） */
function requireTask(tasks: TeamTask[], taskId: string | undefined, err: TeamErrorFactory): TeamTask {
  const t = taskId ? tasks.find((x) => x.id === taskId && !x.deleted && !x.archivedAt) : undefined;
  if (!t) throw err(NOT_FOUND, `没有任务 ${taskId ?? ''}`);
  return t;
}

/** CAS 校验 */
function requireRevision(task: TeamTask, expected: number | undefined, err: TeamErrorFactory): void {
  if (typeof expected !== 'number' || !Number.isFinite(expected) || expected !== task.revision) {
    throw err(STALE, `任务 ${task.id} 的 revision 已过期（当前 ${task.revision}）`);
  }
}

/**
 * 解析行动作并生成新任务快照（不修改入参）；调用方负责把新快照写回任务板并落盘。
 * 返回 null 表示命令无效（由抛错表达，不会静默吞掉）。
 */
export function applyTeamCommand(input: {
  snapshot: TeamSnapshot;
  actorId: string;
  now: number;
  command: TeamUpdateCommand;
  expectedRevision?: number;
  err: TeamErrorFactory;
}): { snapshot: TeamSnapshot; result: TeamCommandResult; event: TeamTaskEvent | null } {
  const { snapshot, actorId, now, command, expectedRevision, err } = input;
  const roster = snapshot.roster;
  const actor = requireActor(roster, actorId, err);
  const board = snapshot.tasks.map(cloneTask);
  const action = command.action;

  // 创建新任务
  if (action === 'create') {
    // 顶层任务只能由调度员（lead）创建；成员只能在自有任务下建子任务
    if (!command.parentTaskId && !actor.isLead) throw err(DENIED, '只有协调者能创建顶层任务');
    const title = String(command.title ?? '').trim();
    if (!title) throw err(INVALID, '新任务必须写标题');
    const draftId = `task-${snapshot.nextSeq + 1}`;
    // 子任务只能建在自己负责的任务下
    if (command.parentTaskId) {
      const parent = board.find((x) => x.id === command.parentTaskId && !x.deleted && !x.archivedAt);
      if (!parent) throw err(INVALID, `父任务不存在：${command.parentTaskId}`);
      if (parent.ownerId !== actor.id) throw err(DENIED, '只能在自己负责的任务下创建子任务');
      let depth = 0;
      let cursor: TeamTask | undefined = parent;
      while (cursor && depth <= 3) {
        depth += 1;
        // 先取出父编号，避免在闭包里引用随后会被重赋值的 cursor
        const parentId: string | undefined = cursor.parentTaskId;
        cursor = parentId ? board.find((x) => x.id === parentId && !x.deleted && !x.archivedAt) : undefined;
      }
      if (depth >= 3) throw err(INVALID, '子任务层级超过上限（3 层）');
    }
    const deps = cleanDeps(command.dependsOn, draftId, board, err);
    let ownerId = '';
    if (command.owner) {
      if (command.parentTaskId) {
        // 子任务只能派给当前负责人自己的子代理（sub:<owner>/sub-N），或留给自己
        const raw = String(command.owner).trim();
        // 成员：sub:<actor>/sub-N；子代理：沿用自身路径再追加 /sub-N（递归）
        const childPrefix = actor.id.startsWith('sub:') ? `${actor.id}/sub-` : `sub:${actor.id}/sub-`;
        if (!(raw === actor.id || raw.startsWith(childPrefix))) {
          throw err(DENIED, '子任务只能派给自己或自己派生的子代理');
        }
        ownerId = raw;
      } else {
        const target = resolveMember(roster, command.owner);
        if (!target) throw err(INVALID, `成员不存在：${command.owner}`);
        if (target.id !== actor.id && !actor.isLead) throw err(DENIED, '只有协调者能把任务分给别人');
        ownerId = target.id;
      }
    }
    const task: TeamTask = {
      id: draftId,
      title,
      detail: String(command.detail ?? ''),
      status: 'pending',
      ownerId,
      ownerName: ownerNameOf(roster, ownerId),
      ...(command.parentTaskId ? { parentTaskId: command.parentTaskId } : {}),
      createdBy: actorId,
      dependsOn: deps,
      writeScopes: cleanScopes(command.writeScopes, err),
      createdAt: now,
      updatedAt: now,
      revision: 1,
      deleted: false,
    };
    board.push(task);
    const next: TeamSnapshot = { ...snapshot, tasks: board, nextSeq: snapshot.nextSeq + 1, updatedAt: now };
    return {
      snapshot: next,
      result: { task: cloneTask(task), overlaps: findScopeOverlaps(board, task) },
      event: { type: 'team/task', at: now, task: cloneTask(task) },
    };
  }

  const current = requireTask(board, command.taskId, err);
  const isLead = actor.isLead;
  const isOwner = current.ownerId === actor.id;

  // 删除：只能删自己的或协调者删任意
  if (action === 'delete') {
    if (!isLead && !isOwner) throw err(DENIED, '只能删除自己负责的任务');
    requireRevision(current, expectedRevision, err);
    current.deleted = true;
    current.updatedAt = now;
    current.revision += 1;
    // 级联回收：被删任务的所有后代子任务一并做墓碑（防止孤儿任务继续执行）
    const removed = new Set<string>([current.id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const t of board) {
        if (!t.deleted && t.parentTaskId && removed.has(t.parentTaskId) && !removed.has(t.id)) {
          removed.add(t.id);
          grew = true;
        }
      }
    }
    for (const t of board) {
      if (t.id !== current.id && removed.has(t.id) && !t.deleted) {
        t.deleted = true;
        t.updatedAt = now;
        t.revision += 1;
      }
    }
    const next: TeamSnapshot = { ...snapshot, tasks: board, updatedAt: now };
    return {
      snapshot: next,
      result: { task: cloneTask(current), overlaps: [] },
      event: { type: 'team/task', at: now, task: cloneTask(current) },
    };
  }

  // 其余操作都要 CAS
  requireRevision(current, expectedRevision, err);

  // 认领：只有 pending 且依赖全部完成的就绪任务才能认领；已有主的任务不允许抢占
  if (action === 'claim') {
    if (current.status !== 'pending') {
      throw err(BLOCKED, `任务 ${current.id} 当前是 ${current.status}，不能认领`);
    }
    const missing = incompleteDependencies(board, current);
    if (missing.length) throw err(BLOCKED, `任务 ${current.id} 还有依赖未完成：${missing.join(', ')}`);
    if (current.ownerId && current.ownerId !== actor.id) {
      throw err(DENIED, `任务 ${current.id} 已由 ${current.ownerName || current.ownerId} 认领`);
    }
    current.status = 'in_progress';
    delete current.completedAt;
    current.ownerId = actor.id;
    current.ownerName = actor.name;
    current.updatedAt = now;
    current.revision += 1;
    const next: TeamSnapshot = { ...snapshot, tasks: board, updatedAt: now };
    return {
      snapshot: next,
      result: { task: cloneTask(current), overlaps: findScopeOverlaps(board, current) },
      event: { type: 'team/task', at: now, task: cloneTask(current) },
    };
  }

  // 重新打开：completed → pending；in_progress 先回到 pending
  if (action === 'reopen') {
    if (!isLead && !isOwner) throw err(DENIED, '只能重新打开自己负责的任务');
    current.status = 'pending';
    delete current.completedAt;
    current.ownerId = '';
    current.ownerName = '';
    current.updatedAt = now;
    current.revision += 1;
    // 依赖它的进行中任务会被阻塞？由调用方在下次 claim 时检查，不自动改其他任务状态
    const next: TeamSnapshot = { ...snapshot, tasks: board, updatedAt: now };
    return {
      snapshot: next,
      result: { task: cloneTask(current), overlaps: findScopeOverlaps(board, current) },
      event: { type: 'team/task', at: now, task: cloneTask(current) },
    };
  }

  // 非 lead 动别人的任务：拒绝
  if (!isLead && !isOwner) throw err(DENIED, '只能修改自己负责的任务，或请协调者处理');

  // 修改字段（含分配/转移）
  if (action === 'edit') {
    if (command.title !== undefined) {
      const title = String(command.title).trim();
      if (!title) throw err(INVALID, '标题不能为空');
      current.title = title;
    }
    if (command.detail !== undefined) current.detail = String(command.detail);
    if (command.dependsOn !== undefined) current.dependsOn = cleanDeps(command.dependsOn, current.id, board, err);
    if (command.writeScopes !== undefined) current.writeScopes = cleanScopes(command.writeScopes, err);
    if (command.owner !== undefined) {
      const value = String(command.owner).trim();
      if (!value) {
        current.ownerId = '';
        current.ownerName = '';
      } else {
        const target = resolveMember(roster, value);
        if (!target) throw err(INVALID, `成员不存在：${value}`);
        if (target.id !== actor.id && !isLead) throw err(DENIED, '只有协调者能把任务分给别人');
        current.ownerId = target.id;
        current.ownerName = target.name;
      }
    }
    current.updatedAt = now;
    current.revision += 1;
    const next: TeamSnapshot = { ...snapshot, tasks: board, updatedAt: now };
    return {
      snapshot: next,
      result: { task: cloneTask(current), overlaps: findScopeOverlaps(board, current) },
      event: { type: 'team/task', at: now, task: cloneTask(current) },
    };
  }

  // complete / release：必须由负责人或 lead 执行，且任务进行中
  if (action === 'complete' || action === 'release') {
    if (current.status !== 'in_progress') {
      throw err(BLOCKED, `任务 ${current.id} 当前是 ${current.status}，不能${action === 'complete' ? '完成' : '释放'}`);
    }
    if (action === 'complete') {
      current.status = 'completed';
      current.completedAt = now;
      current.updatedAt = now;
      current.revision += 1;
    } else {
      current.status = 'pending';
      delete current.completedAt;
      current.ownerId = '';
      current.ownerName = '';
      current.updatedAt = now;
      current.revision += 1;
    }
    const next: TeamSnapshot = { ...snapshot, tasks: board, updatedAt: now };
    return {
      snapshot: next,
      result: { task: cloneTask(current), overlaps: action === 'release' ? findScopeOverlaps(board, current) : [] },
      event: { type: 'team/task', at: now, task: cloneTask(current) },
    };
  }

  throw err(INVALID, `未知操作：${String(action)}`);
}

/** 查询任务列表（分页 + 过滤；不含墓碑与已归档） */
export function queryTeamTasks(snapshot: TeamSnapshot, filter: TeamTaskFilter, err: TeamErrorFactory): TeamTaskPage {
  if (filter.owner && filter.unowned) throw err(INVALID, 'owner 与 unowned 不能同时使用');
  const limit = Math.min(Math.max(Math.floor(filter.limit ?? 50), 1), 100);
  const offset = Math.max(Math.floor(filter.offset ?? 0), 0);
  let list = snapshot.tasks.filter((t) => !t.deleted && !t.archivedAt);
  if (filter.status) list = list.filter((t) => t.status === filter.status);
  if (filter.unowned) list = list.filter((t) => !t.ownerId);
  if (filter.owner) {
    const target = resolveMember(snapshot.roster, filter.owner);
    const key = target?.id ?? filter.owner;
    list = list.filter((t) => t.ownerId === key || t.ownerName === filter.owner);
  }
  const total = list.length;
  const page = list.slice(offset, offset + limit).map(cloneTask);
  return { tasks: page, total, offset, limit };
}

/** 任务数上限：与官方默认一致 */
export const TEAM_MAX_TASKS = 256;

/** 统计未删除且未归档的任务数（归档后不再占任务板名额） */
export function countActiveTasks(tasks: TeamTask[]): number {
  return tasks.filter((t) => !t.deleted && !t.archivedAt).length;
}

/** 写入范围重叠检查导出（供调用方拼提示文案） */
export function formatOverlapHint(overlaps: TeamScopeOverlap[]): string {
  if (!overlaps.length) return '';
  return `写入范围与进行中任务重叠（仅提示、不阻止）：${overlaps.map((o) => `${o.otherTaskId}@${o.scope}`).join('；')}`;
}

/** 校验 actor 有团队模式权限后执行命令（快捷入口：供 RPC 层用） */
export function runTeamCommand(input: {
  snapshot: TeamSnapshot;
  actorId: string;
  now: number;
  command: TeamUpdateCommand;
  expectedRevision?: number;
  err: TeamErrorFactory;
}): { snapshot: TeamSnapshot; result: TeamCommandResult; event: TeamTaskEvent | null } {
  if (!input.snapshot.enabled) throw input.err('TEAM_DISABLED', '团队模式未开启');
  return applyTeamCommand(input);
}

/** 校验工作组是否为空串或有效路径 */
export function sanitizeWorkspace(raw: unknown): string {
  return String(raw ?? '').trim();
}
