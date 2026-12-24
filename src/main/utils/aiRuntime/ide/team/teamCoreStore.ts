/**
 * teamCoreStore — 团队任务板持久化（IDE 侧唯一权威）。
 *
 * 一个团队一个 JSON 文件，存放在 electron userData 下：
 *   <userData>/team-core/<teamId 安全化>.json
 * 写入：内存串行 + 临时文件 + rename 原子落盘；每个团队一份串行队列防止并发 CAS 交错。
 * 桥（osa 群聊）与 IDE 专家团都用它在同一进程内访问任务板。
 */
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  applyTeamCommand,
  countActiveTasks,
  queryTeamTasks,
  resolveMember,
  TEAM_MAX_TASKS,
  type TeamCommandResult,
  type TeamMember,
  type TeamRoster,
  type TeamSnapshot,
  type TeamTask,
  type TeamTaskFilter,
  type TeamTaskPage,
  type TeamUpdateCommand,
} from './teamCoreBoard';
import { teamErrorFactory, TeamError } from './teamCoreErrors';

/** 默认文件根目录（可通过 setTeamCoreRoot 覆盖，用于测试） */
let teamCoreRoot = '';

/** 设置团队任务板根目录（测试用；生产由 electron app.getPath('userData') 设置） */
export function setTeamCoreRoot(dir: string): void {
  teamCoreRoot = dir;
}

/** 读取当前根目录 */
export function getTeamCoreRoot(): string {
  return teamCoreRoot;
}

/** teamId → 安全文件名 */
function fileNameOf(teamId: string): string {
  const safe = String(teamId).replace(/[^a-zA-Z0-9._-]/g, '_');
  return safe + '.json';
}

/** 懒初始化根目录：未显式设置时按环境变量 YUNA_USER_DATA_DIR 或调用方 setTeamCoreRoot 提供 */
function ensureRoot(): string {
  if (teamCoreRoot) return teamCoreRoot;
  const envDir = process.env.YUNA_USER_DATA_DIR;
  if (envDir) {
    teamCoreRoot = path.join(envDir, 'team-core');
    return teamCoreRoot;
  }
  throw new TeamError('TEAM_TASK_INVALID', 'teamCore 根目录未初始化');
}

/** 文件绝对路径 */
function filePathOf(teamId: string): string {
  return path.join(ensureRoot(), fileNameOf(teamId));
}

/** 内存缓存：teamId → 快照（权威副本） */
const cache = new Map<string, TeamSnapshot>();

/** 每团队串行锁链 */
const chains = new Map<string, Promise<unknown>>();

/** 在队列里串行执行某团队的任务 */
function enqueue<T>(teamId: string, fn: () => Promise<T>): Promise<T> {
  const prev = chains.get(teamId) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  chains.set(teamId, next.catch(() => undefined));
  return next;
}

/** 空花名册 */
function emptyRoster(): TeamRoster {
  return { leadId: '', members: [] };
}

/** 新建空团队快照 */
export function createEmptySnapshot(teamId: string): TeamSnapshot {
  return {
    schemaVersion: 1,
    teamId,
    enabled: false,
    workspace: '',
    workspaceUpdatedAt: 0,
    roster: emptyRoster(),
    tasks: [],
    nextSeq: 0,
    updatedAt: 0,
  };
}

/** 读取磁盘快照（不存在返回 undefined） */
async function readFromDisk(teamId: string): Promise<TeamSnapshot | undefined> {
  let raw: string;
  try {
    raw = await fsp.readFile(filePathOf(teamId), 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw e;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    throw new TeamError('TEAM_STATE_CORRUPT', `团队任务板文件已损坏，无法解析：${filePathOf(teamId)}（${e instanceof Error ? e.message : String(e)}）`);
  }
  return normalizeSnapshot(parsed as Partial<TeamSnapshot>, teamId);
}

/** 把任何读到的对象补全成合法快照（容忍老版本/缺字段） */
export function normalizeSnapshot(raw: Partial<TeamSnapshot> | undefined, teamId: string): TeamSnapshot {
  const base = createEmptySnapshot(teamId);
  if (!raw || typeof raw !== 'object') return base;
  const tasks: TeamTask[] = Array.isArray(raw.tasks)
    ? raw.tasks.map((t) => ({
        id: String(t.id ?? ''),
        title: String(t.title ?? ''),
        detail: String(t.detail ?? ''),
        status: t.status === 'in_progress' || t.status === 'completed' ? t.status : 'pending',
        ownerId: String(t.ownerId ?? ''),
        ownerName: String(t.ownerName ?? ''),
        ...(t.parentTaskId ? { parentTaskId: String(t.parentTaskId) } : {}),
        ...(t.createdBy ? { createdBy: String(t.createdBy) } : {}),
        dependsOn: Array.isArray(t.dependsOn) ? t.dependsOn.map(String) : [],
        writeScopes: Array.isArray(t.writeScopes) ? t.writeScopes.map(String) : [],
        createdAt: Number(t.createdAt) || 0,
        ...(Number(t.completedAt) > 0 ? { completedAt: Number(t.completedAt) } : {}),
        ...(Number(t.archivedAt) > 0 ? { archivedAt: Number(t.archivedAt) } : {}),
        updatedAt: Number(t.updatedAt) || 0,
        revision: Number(t.revision) || 1,
        deleted: Boolean(t.deleted),
      }))
    : [];
  const nextSeq = Number.isFinite(Number(raw.nextSeq)) ? Number(raw.nextSeq) : tasks.reduce((m, t) => Math.max(m, parseInt(t.id.replace(/^task-/, ''), 10) || 0), 0);
  const roster = normalizeRoster(raw.roster);
  return {
    schemaVersion: Number(raw.schemaVersion) || 1,
    teamId: String(raw.teamId || teamId),
    enabled: Boolean(raw.enabled),
    workspace: String(raw.workspace ?? ''),
    workspaceUpdatedAt: Number(raw.workspaceUpdatedAt) || 0,
    roster,
    tasks,
    nextSeq,
    updatedAt: Number(raw.updatedAt) || 0,
  };
}

/** 规范化花名册输入：支持 members / ids / names —— 统一成带稳定展示名的 members */
export function normalizeRoster(input: unknown): TeamRoster {
  const anyIn = (input ?? {}) as {
    leadId?: string | number;
    members?: Array<Partial<TeamMember> & { id: string | number }>;
    ids?: Array<string | number>;
    names?: string[];
  };
  if (Array.isArray(anyIn.members)) {
    const members: TeamMember[] = anyIn.members
      .filter((m) => m && m.id !== undefined && m.id !== null)
      .map((m) => ({
        id: String(m.id),
        name: String(m.name || m.id),
        isLead: Boolean(m.isLead),
        instructions: m.instructions ? String(m.instructions) : undefined,
      }));
    // 保证 leadId 一致：优先用显式 leadId，否则取成员里第一个 isLead，再否则取第一个成员
    const explicit = anyIn.leadId !== undefined ? String(anyIn.leadId) : '';
    const hasExplicitInMembers = explicit && members.some((m) => m.id === explicit);
    const leadId = explicit
      ? explicit
      : members.find((m) => m.isLead)?.id ?? (members[0]?.id ?? '');
    const fixed = members.map((m) => ({
      ...m,
      isLead: m.id === leadId && (hasExplicitInMembers || m.isLead || leadId === (members[0]?.id ?? '')),
    }));
    return { leadId, members: fixed };
  }
  const ids = Array.isArray(anyIn.ids) ? anyIn.ids.map(String) : [];
  const names = Array.isArray(anyIn.names) ? anyIn.names.map(String) : [];
  const leadId = anyIn.leadId !== undefined ? String(anyIn.leadId) : '';
  let seq = 0;
  const members: TeamMember[] = ids.map((id, i) => {
    const isLead = leadId ? id === leadId : i === 0;
    let name: string;
    if (isLead) name = 'lead';
    // 序号按非 lead 成员从 1 递增（lead 不占号）
    else {
      seq += 1;
      name = `member-${seq}`;
    }
    return { id, name, isLead };
  });
  void names;
  return { leadId: leadId || (members[0]?.id ?? ''), members };
}

/** 原子写盘 */
async function writeToDisk(snapshot: TeamSnapshot): Promise<void> {
  const p = filePathOf(snapshot.teamId);
  await fsp.mkdir(path.dirname(p), { recursive: true });
  const tmp = `${p}.${randomUUID()}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(snapshot, null, 2), 'utf8');
  await fsp.rename(tmp, p);
}

/** 取快照（先内存后磁盘；都没有返回 undefined） */
export async function getTeamSnapshot(teamId: string): Promise<TeamSnapshot | undefined> {
  return enqueue(teamId, async () => {
    const mem = cache.get(teamId);
    if (mem) return cloneSnapshot(mem);
    const disk = await readFromDisk(teamId);
    if (disk) {
      cache.set(teamId, disk);
      return cloneSnapshot(disk);
    }
    return undefined;
  });
}

/** 深拷贝快照（调用方拿到的是副本，不会改到缓存） */
function cloneSnapshot(s: TeamSnapshot): TeamSnapshot {
  return JSON.parse(JSON.stringify(s)) as TeamSnapshot;
}

/** 初始化 / 确保团队存在并写入元数据；幂等 */
export async function ensureTeam(input: {
  teamId: string;
  enabled?: boolean;
  workspace?: string;
  roster?: unknown;
  /** 是否把未提供的字段保留（默认 true） */
  keepExisting?: boolean;
}): Promise<TeamSnapshot> {
  return enqueue(input.teamId, async () => {
    const cur = cache.get(input.teamId) ?? (await readFromDisk(input.teamId)) ?? createEmptySnapshot(input.teamId);
    const now = Date.now();
    let changed = false;
    if (input.enabled !== undefined && input.enabled !== cur.enabled) {
      cur.enabled = input.enabled;
      changed = true;
    }
    if (input.workspace !== undefined && input.workspace !== cur.workspace) {
      cur.workspace = input.workspace;
      cur.workspaceUpdatedAt = now;
      changed = true;
    }
    if (input.roster !== undefined) {
      const normalized = normalizeRoster(input.roster);
      if (normalized.members.length || normalized.leadId) {
        const before = JSON.stringify(cur.roster);
        cur.roster = normalized;
        changed = true;
        // 成员退出后：不再是成员的 owner 的未完成任务自动释放回 pending，避免永远无法完成
        if (before !== JSON.stringify(normalized) && releaseOrphanedTasks(cur, normalized, now)) {
          changed = true;
        }
      }
    }
    if (changed || !cache.has(input.teamId)) {
      cur.updatedAt = now;
      cache.set(input.teamId, cur);
      await writeToDisk(cur);
    }
    return cloneSnapshot(cur);
  });
}

/**
 * 成员退出/换名单后释放孤儿任务：owner 不在新名单里的未完成任务 → 清空 owner，
 * in_progress 退回 pending，revision +1（CAS 语义保持一致）。已完成任务保留历史 owner。
 * 返回是否有任务被改。
 */
function releaseOrphanedTasks(snapshot: TeamSnapshot, roster: TeamRoster, now: number): boolean {
  const ids = new Set(roster.members.map((m) => m.id));
  let changed = false;
  for (const task of snapshot.tasks) {
    if (task.deleted || task.status === 'completed') continue;
    // 子代理 owner 的所属根成员仍在花名册 → 保留；根成员离群 → 子代理子任务一并释放
    const subRoot = task.ownerId.startsWith('sub:') ? task.ownerId.slice(4).split('/')[0] : '';
    const ownerAlive = ids.has(task.ownerId) || (!!subRoot && ids.has(subRoot));
    if (task.ownerId && !ownerAlive) {
      task.ownerId = '';
      task.ownerName = '';
      if (task.status === 'in_progress') task.status = 'pending';
      task.updatedAt = now;
      task.revision += 1;
      changed = true;
    }
  }
  return changed;
}
/** 房间新建：创建空团队（已存在则重置为新快照） */
export async function resetTeam(teamId: string): Promise<TeamSnapshot> {
  return enqueue(teamId, async () => {
    const fresh = createEmptySnapshot(teamId);
    cache.set(teamId, fresh);
    await writeToDisk(fresh);
    return cloneSnapshot(fresh);
  });
}

/** 只读类操作（查询） */
export function getTeamList(input: { teamId: string; filter?: TeamTaskFilter }): Promise<TeamTaskPage> {
  return enqueue(input.teamId, async () => {
    const snap = cache.get(input.teamId) ?? (await readFromDisk(input.teamId));
    if (!snap) throw new TeamError('TEAM_TASK_NOT_FOUND', `团队未初始化：${input.teamId}`);
    return queryTeamTasks(snap, input.filter ?? {}, teamErrorFactory);
  });
}

/** 执行一条更新命令（CAS 在锁内检查与提交） */
export function applyTeamUpdate(input: {
  teamId: string;
  actorId: string;
  command: TeamUpdateCommand;
  expectedRevision?: number;
  now?: number;
}): Promise<{ snapshot: TeamSnapshot; result: TeamCommandResult }> {
  // 同步出队：同一 tick 并发调用时，队列必须立刻看到彼此，否则会出现基于同一旧快照的双写
  const before = chains.get(input.teamId) ?? Promise.resolve();
  const run = before.then(async () => {
    const cur = cache.get(input.teamId) ?? (await readFromDisk(input.teamId));
    if (!cur) throw new TeamError('TEAM_TASK_NOT_FOUND', `团队未初始化：${input.teamId}`);
    if (!cur.enabled) throw new TeamError('TEAM_DISABLED', '团队模式未开启');
    if (input.command.action === 'create' && countActiveTasks(cur.tasks) >= TEAM_MAX_TASKS) {
      throw new TeamError('TEAM_TASK_LIMIT', `任务板上限 ${TEAM_MAX_TASKS} 个未删除任务`);
    }
    const { snapshot, result } = applyTeamCommand({
      snapshot: cur,
      actorId: input.actorId,
      now: input.now ?? Date.now(),
      command: input.command,
      expectedRevision: input.expectedRevision,
      err: teamErrorFactory,
    });
    cache.set(input.teamId, snapshot);
    await writeToDisk(snapshot);
    return { snapshot: cloneSnapshot(snapshot), result };
  });
  chains.set(input.teamId, run.catch(() => undefined));
  return run;
}
/** 删除任务（墓碑）：保留在日志里但对活动列表不可见 */
export function deleteTeamTask(input: { teamId: string; actorId: string; taskId: string; expectedRevision?: number }): Promise<TeamCommandResult> {
  return applyTeamUpdate({
    teamId: input.teamId,
    actorId: input.actorId,
    command: { action: 'delete', taskId: input.taskId },
    expectedRevision: input.expectedRevision,
  }).then((r) => r.result);
}

/** 归档已完成任务：给已完成且未归档的未删除任务打归档时间戳；返回本次归档条数与最新快照 */
export async function archiveCompletedTasks(input: { teamId: string; now?: number }): Promise<{ archived: number; snapshot: TeamSnapshot }> {
  return enqueue(input.teamId, async () => {
    const cur = cache.get(input.teamId) ?? (await readFromDisk(input.teamId));
    if (!cur) throw new TeamError('TEAM_TASK_NOT_FOUND', `团队未初始化：${input.teamId}`);
    if (!cur.enabled) throw new TeamError('TEAM_DISABLED', '团队模式未开启');
    // 归档时间：同一次归档共用
    const now = input.now ?? Date.now();
    // 本次归档的任务数
    let archived = 0;
    for (const task of cur.tasks) {
      if (task.deleted || task.archivedAt || task.status !== 'completed') continue;
      task.archivedAt = now;
      task.updatedAt = now;
      task.revision += 1;
      archived += 1;
    }
    if (archived > 0) {
      cur.updatedAt = now;
      cache.set(input.teamId, cur);
      await writeToDisk(cur);
    }
    return { archived, snapshot: cloneSnapshot(cur) };
  });
}

/** 清空某团队内存缓存（测试 / 重置） */
export async function dropTeam(teamId: string): Promise<void> {
  await enqueue(teamId, async () => {
    cache.delete(teamId);
    try {
      await fsp.unlink(filePathOf(teamId));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
  });
}

/** 列出所有已持久化团队 id（测试 / 管理用） */
export async function listTeamIds(): Promise<string[]> {
  if (!teamCoreRoot) return [];
  try {
    const names = await fsp.readdir(teamCoreRoot);
    return names.filter((n) => n.endsWith('.json')).map((n) => n.replace(/\.json$/, ''));
  } catch {
    return [];
  }
}

/** 汇总信息（桥返回用）：snapshot 投影 */
export function toWireSnapshot(snapshot: TeamSnapshot): {
  teamId: string;
  enabled: boolean;
  workspace: string;
  roster: TeamRoster;
  tasks: TeamTask[];
  nextSeq: number;
  updatedAt: number;
} {
  return cloneSnapshot(snapshot);
}

/** 解析 owner 名称对应的成员 id（解析不到返回原值让上层报错） */
export function resolveOwnerId(snapshot: TeamSnapshot, owner: string): string {
  return resolveMember(snapshot.roster, owner)?.id ?? owner;
}
