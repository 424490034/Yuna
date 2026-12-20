/**
 * DSH 官方工作区登记的主进程权威层。
 *
 * IDE 原有的当前工作区快照服务于窗口挂载，DSH 插件契约则要求跨窗口共享的工作区
 * 身份、成员关系、归档集合、pin 顺序和显式排序。本模块把这些 Host 状态集中持久化，
 * 会话正文仍由 IDE chat store 持有，工作区删除不会删除会话或磁盘文件。
 */

import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { StoreStorageKey } from '../../../../consts';
import {
  folderIdentityOf,
  workspaceStore,
} from './workspaceSnapshotStore';
import { applySessionPin } from '../../../aiRuntime/ide/chat/sessionPinCore';
import { loadPinnedSessionIds } from '../../../aiRuntime/ide/chat/sessionPinPersistence';

const REGISTRY_VERSION = 1;
const MAX_ARCHIVED_SESSIONS = 10000;

/** DSH 插件看到的工作区行（字段与官方 WorkspaceView 一致）。 */
export interface DshWorkspaceView {
  workspaceId: string;
  path: string;
  title: string;
  sessionIds: string[];
  createdAt: string;
  updatedAt: string;
}

/** DSH 工作区列表快照（字段与官方 WorkspaceSnapshot 一致）。 */
export interface DshWorkspaceSnapshot {
  items: DshWorkspaceView[];
  archivedSessionIds: string[];
  pinnedSessionIds: string[];
  state: 'idle' | 'loading' | 'error';
  phase: 'pending' | 'ready';
  error: null;
}

/** 可由 IDE chat store 提供的会话权威投影。 */
export interface DshWorkspaceSessionView {
  sessionId: string;
  identity: string | null;
  running: boolean;
  updatedAt: number;
}

/** 工作区层订阅的会话权威；chatRpc 在模块装载时注册。 */
export interface DshWorkspaceSessionProvider {
  list(): readonly DshWorkspaceSessionView[];
  stopActivity(sessionId: string): Promise<void>;
}

interface PersistedWorkspaceRecord {
  workspaceId: string;
  identity: string;
  path: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  sessionOrder: string[];
}

interface PersistedRegistryState {
  version: number;
  workspaces: PersistedWorkspaceRecord[];
  archivedSessionIds: string[];
  /**
   * 首次自动创建的工作区身份。即使该登记随后被删除也保留，和官方
   * “deleting that registration permanently disables automatic creation” 语义一致。
   */
  defaultWorkspaceId?: string;
}

/** 工作区业务错误；code 保留官方错误分类供适配层直接映射 RemoteFailure。 */
export class DshWorkspaceRegistryError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'DshWorkspaceRegistryError';
  }
}

let sessionProvider: DshWorkspaceSessionProvider | null = null;

/** 注入 IDE 会话权威；只允许一个宿主提供方，重载时由新模块替换。 */
export function registerDshWorkspaceSessionProvider(provider: DshWorkspaceSessionProvider): void {
  sessionProvider = provider;
}

function emptyState(): PersistedRegistryState {
  return { version: REGISTRY_VERSION, workspaces: [], archivedSessionIds: [] };
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') {
      continue;
    }
    const normalized = item.trim();
    if (!normalized || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    result.push(normalized);
  }
  return result;
}

function timestamp(value: unknown, fallback: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    return fallback;
  }
  return Number.isFinite(Date.parse(value)) ? value : fallback;
}

function readState(): PersistedRegistryState {
  const raw = workspaceStore.get(StoreStorageKey.IdeYunaDshWorkspaceRegistry) as
    | Record<string, unknown>
    | undefined;
  if (!raw || typeof raw !== 'object' || raw.version !== REGISTRY_VERSION) {
    return emptyState();
  }
  const createdAt = new Date(0).toISOString();
  const workspaces: PersistedWorkspaceRecord[] = [];
  const ids = new Set<string>();
  const identities = new Set<string>();
  const rawWorkspaces = Array.isArray(raw.workspaces) ? raw.workspaces : [];
  for (const candidate of rawWorkspaces) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
      continue;
    }
    const record = candidate as Record<string, unknown>;
    const workspaceId = typeof record.workspaceId === 'string' ? record.workspaceId.trim() : '';
    const identity = typeof record.identity === 'string' ? record.identity.trim() : '';
    const workspacePath = typeof record.path === 'string' ? record.path.trim() : '';
    if (!workspaceId || !identity || !workspacePath || ids.has(workspaceId) || identities.has(identity)) {
      continue;
    }
    ids.add(workspaceId);
    identities.add(identity);
    const normalizedPath = path.resolve(workspacePath);
    const stableCreatedAt = timestamp(record.createdAt, createdAt);
    workspaces.push({
      workspaceId,
      identity,
      path: normalizedPath,
      title:
        typeof record.title === 'string' && record.title.trim()
          ? record.title.trim()
          : path.basename(normalizedPath) || normalizedPath,
      createdAt: stableCreatedAt,
      updatedAt: timestamp(record.updatedAt, stableCreatedAt),
      sessionOrder: stringArray(record.sessionOrder),
    });
  }
  return {
    version: REGISTRY_VERSION,
    workspaces,
    archivedSessionIds: stringArray(raw.archivedSessionIds).slice(0, MAX_ARCHIVED_SESSIONS),
    defaultWorkspaceId:
      typeof raw.defaultWorkspaceId === 'string' && raw.defaultWorkspaceId.trim()
        ? raw.defaultWorkspaceId.trim()
        : undefined,
  };
}

function writeState(state: PersistedRegistryState): void {
  workspaceStore.set(StoreStorageKey.IdeYunaDshWorkspaceRegistry, {
    version: REGISTRY_VERSION,
    workspaces: state.workspaces,
    archivedSessionIds: state.archivedSessionIds,
    ...(state.defaultWorkspaceId ? { defaultWorkspaceId: state.defaultWorkspaceId } : {}),
  });
}

function sessions(): readonly DshWorkspaceSessionView[] {
  return sessionProvider?.list() ?? [];
}

function findRecord(state: PersistedRegistryState, workspaceId: string): PersistedWorkspaceRecord {
  const target = workspaceId.trim();
  const record = state.workspaces.find((item) => item.workspaceId === target);
  if (!record) {
    throw new DshWorkspaceRegistryError('workspace/not-found', `unknown workspace: ${target}`);
  }
  return record;
}

function sessionExists(sessionId: string): boolean {
  return sessions().some((item) => item.sessionId === sessionId);
}

function orderedMembers(
  record: PersistedWorkspaceRecord,
  authority: readonly DshWorkspaceSessionView[],
): DshWorkspaceSessionView[] {
  const members = authority.filter((item) => item.identity === record.identity);
  const byId = new Map(members.map((item) => [item.sessionId, item]));
  const ordered: DshWorkspaceSessionView[] = [];
  const used = new Set<string>();
  for (const id of record.sessionOrder) {
    const member = byId.get(id);
    if (member) {
      ordered.push(member);
      used.add(id);
    }
  }
  for (const member of members) {
    if (!used.has(member.sessionId)) {
      ordered.push(member);
    }
  }
  return ordered;
}

function toView(
  record: PersistedWorkspaceRecord,
  authority: readonly DshWorkspaceSessionView[],
): DshWorkspaceView {
  const members = orderedMembers(record, authority);
  const newestSessionAt = members.reduce((latest, item) => Math.max(latest, item.updatedAt), 0);
  const updatedAt = Math.max(Date.parse(record.updatedAt) || 0, newestSessionAt);
  return {
    workspaceId: record.workspaceId,
    path: record.path,
    title: record.title,
    sessionIds: members.map((item) => item.sessionId),
    createdAt: record.createdAt,
    updatedAt: new Date(updatedAt || Date.parse(record.createdAt) || Date.now()).toISOString(),
  };
}

/** 读取官方形状快照；成员关系在读取时由 chat store 权威校正，已删会话自动消失。 */
export function getDshWorkspaceSnapshot(): DshWorkspaceSnapshot {
  const state = readState();
  const authority = sessions();
  const liveIds = new Set(authority.map((item) => item.sessionId));
  const archived = state.archivedSessionIds.filter((id) => liveIds.has(id));
  const pinned = loadPinnedSessionIds().filter((id) => liveIds.has(id));
  return {
    items: state.workspaces.map((record) => toView(record, authority)),
    archivedSessionIds: archived,
    pinnedSessionIds: pinned,
    state: 'idle',
    phase: 'ready',
    error: null,
  };
}

function addWorkspace(state: PersistedRegistryState, input: {
  identity: string;
  path: string;
  title?: string;
  createdAt?: string;
  updatedAt?: string;
  workspaceId?: string;
}, prepend = false): { record: PersistedWorkspaceRecord; created: boolean } {
  const existing = state.workspaces.find((item) => item.identity === input.identity);
  if (existing) {
    return { record: existing, created: false };
  }
  const now = new Date().toISOString();
  const absolutePath = path.resolve(input.path);
  const record: PersistedWorkspaceRecord = {
    workspaceId: input.workspaceId?.trim() || `dsh-ws-${randomUUID()}`,
    identity: input.identity,
    path: absolutePath,
    title: input.title?.trim() || path.basename(absolutePath) || absolutePath,
    createdAt: input.createdAt ?? now,
    updatedAt: input.updatedAt ?? input.createdAt ?? now,
    sessionOrder: [],
  };
  if (prepend) state.workspaces.unshift(record);
  else state.workspaces.push(record);
  return { record, created: true };
}

/** 登记一个已有绝对目录；同一目录幂等解析已有工作区。 */
export function createDshWorkspace(workspacePath: string): {
  workspace: DshWorkspaceView;
  created: boolean;
} {
  const absolutePath = path.resolve(workspacePath);
  const state = readState();
  const { record, created } = addWorkspace(state, {
    identity: folderIdentityOf(absolutePath),
    path: absolutePath,
  }, true);
  writeState(state);
  return { workspace: toView(record, sessions()), created };
}

/**
 * 首次启动时按官方资格建立默认工作区。
 *
 * 已登记工作区、归档集合或任一会话存在时都表示用户已经拥有历史，此时
 * 不创建默认项。解析目录期间也可能启动会话，因此落盘前要再检查一次。
 * 默认项一旦创建，其身份会永久保留，删除后不会被后续启动重新创建。
 */
export async function initializeDshDefaultWorkspace(
  resolveDirectory: () => Promise<string>,
): Promise<DshWorkspaceView | undefined> {
  const initial = readState();
  if (initial.defaultWorkspaceId) {
    const existing = initial.workspaces.find((item) => item.workspaceId === initial.defaultWorkspaceId);
    return existing ? toView(existing, sessions()) : undefined;
  }
  if (
    initial.workspaces.length > 0 ||
    initial.archivedSessionIds.length > 0 ||
    sessions().length > 0
  ) {
    return undefined;
  }

  const rawPath = (await resolveDirectory()).trim();
  if (!rawPath || !path.isAbsolute(rawPath)) {
    throw new DshWorkspaceRegistryError('workspace/invalid-path', `workspace path is not absolute: ${rawPath}`);
  }

  // 等待目录解析时，工作区或会话可能已被另一条入口建立。
  const state = readState();
  if (state.defaultWorkspaceId) {
    const existing = state.workspaces.find((item) => item.workspaceId === state.defaultWorkspaceId);
    return existing ? toView(existing, sessions()) : undefined;
  }
  if (state.workspaces.length > 0 || state.archivedSessionIds.length > 0 || sessions().length > 0) {
    return undefined;
  }

  const absolutePath = path.resolve(rawPath);
  const { record } = addWorkspace(state, {
    identity: folderIdentityOf(absolutePath),
    path: absolutePath,
    title: path.basename(absolutePath) || absolutePath,
  }, true);
  state.defaultWorkspaceId = record.workspaceId;
  writeState(state);
  return toView(record, sessions());
}

/** 把 IDE 的既有别名、组合工作区身份迁移进 DSH registry（不覆盖已存在项）。 */
export function importDshWorkspace(input: {
  identity: string;
  path: string;
  title?: string;
  workspaceId?: string;
  createdAt?: string;
  updatedAt?: string;
}): DshWorkspaceView {
  const identity = input.identity.trim();
  const workspacePath = input.path.trim();
  if (!identity || !workspacePath) {
    throw new DshWorkspaceRegistryError('workspace/invalid', 'workspace identity and path are required');
  }
  const state = readState();
  const { record } = addWorkspace(state, { ...input, identity, path: workspacePath });
  writeState(state);
  return toView(record, sessions());
}

/** 重命名；空标题拒绝，返回值同步反映最新成员顺序。 */
export function renameDshWorkspace(workspaceId: string, title: string): DshWorkspaceView {
  const normalized = title.trim();
  if (!normalized) {
    throw new DshWorkspaceRegistryError(
      'gateway/bad-request',
      'Workspace rename requires a non-blank title',
    );
  }
  const state = readState();
  const record = findRecord(state, workspaceId);
  if (
    record.title !== normalized &&
    state.workspaces.some((candidate) => candidate.workspaceId !== record.workspaceId && candidate.title === normalized)
  ) {
    throw new DshWorkspaceRegistryError(
      'workspace/name-conflict',
      `Workspace name '${normalized}' is already in use`,
    );
  }
  record.title = normalized;
  record.updatedAt = new Date().toISOString();
  writeState(state);
  return toView(record, sessions());
}

/** 删除登记，保留所有会话及磁盘文件。 */
export function deleteDshWorkspace(workspaceId: string): void {
  const state = readState();
  findRecord(state, workspaceId);
  state.workspaces = state.workspaces.filter((item) => item.workspaceId !== workspaceId);
  writeState(state);
}

/** 按 Host 持久顺序移动工作区；before 省略表示移到末尾。 */
export function insertDshWorkspaceBefore(workspaceId: string, beforeWorkspaceId?: string): void {
  const state = readState();
  const record = findRecord(state, workspaceId);
  const anchorId = beforeWorkspaceId?.trim();
  if (anchorId && !state.workspaces.some((item) => item.workspaceId === anchorId)) {
    throw new DshWorkspaceRegistryError('workspace/not-found', `unknown workspace: ${anchorId}`);
  }
  state.workspaces = state.workspaces.filter((item) => item.workspaceId !== workspaceId);
  const anchorIndex = anchorId
    ? state.workspaces.findIndex((item) => item.workspaceId === anchorId)
    : -1;
  if (anchorIndex >= 0) {
    state.workspaces.splice(anchorIndex, 0, record);
  } else {
    state.workspaces.push(record);
  }
  writeState(state);
}

/** 归档会话；默认拒绝仍在运行的会话，stopActivity 在归档写入前发起停止且不等待它结束。 */
export async function archiveDshSession(
  sessionId: string,
  options: { stopActivity?: boolean } = {},
): Promise<void> {
  const target = sessionId.trim();
  const session = sessions().find((item) => item.sessionId === target);
  if (!session) {
    throw new DshWorkspaceRegistryError('workspace/session-not-found', `unknown session: ${target}`);
  }
  if (session.running && !options.stopActivity) {
    throw new DshWorkspaceRegistryError('workspace/session-active', 'session has running work');
  }
  if (session.running && options.stopActivity) {
    if (!sessionProvider) {
      throw new DshWorkspaceRegistryError('workspace/stop-unsupported', 'session stop is unavailable');
    }
    let stopping: Promise<void>;
    try {
      stopping = sessionProvider.stopActivity(target);
    } catch (error) {
      throw new DshWorkspaceRegistryError(
        'workspace/stop-unsupported',
        error instanceof Error ? error.message : String(error),
      );
    }
    // 官方契约要求停止请求在归档写入前发起，但不在归档响应前等待它完成。
    // 显式观察异步失败，避免调用方没有处理后台拒绝时触发 unhandledRejection。
    void Promise.resolve(stopping).catch(() => undefined);
  }
  const state = readState();
  state.archivedSessionIds = [target, ...state.archivedSessionIds.filter((id) => id !== target)].slice(
    0,
    MAX_ARCHIVED_SESSIONS,
  );
  writeState(state);
  applySessionPin(loadPinnedSessionIds(), target, false);
}

/** 从归档集合移除会话，成员顺序仍由原工作区记录恢复。 */
export function unarchiveDshSession(sessionId: string): void {
  const target = sessionId.trim();
  const state = readState();
  state.archivedSessionIds = state.archivedSessionIds.filter((id) => id !== target);
  writeState(state);
}

/** 归档工作区中全部未归档成员；任一成员运行时整体失败，保持原子性。 */
export async function archiveAllDshWorkspaceSessions(workspaceId: string): Promise<string[]> {
  const state = readState();
  const record = findRecord(state, workspaceId);
  const activeArchived = new Set(state.archivedSessionIds);
  const members = orderedMembers(record, sessions())
    .map((item) => item.sessionId)
    .filter((id) => !activeArchived.has(id));
  const authority = new Map(sessions().map((item) => [item.sessionId, item]));
  const running = members.filter((id) => authority.get(id)?.running);
  if (running.length > 0) {
    throw new DshWorkspaceRegistryError(
      'workspace/sessions-active',
      `workspace sessions have running work: ${running.join(', ')}`,
    );
  }
  state.archivedSessionIds = [...members, ...state.archivedSessionIds].slice(0, MAX_ARCHIVED_SESSIONS);
  writeState(state);
  for (const id of members) {
    applySessionPin(loadPinnedSessionIds(), id, false);
  }
  return members;
}

/** 置顶；sessionPinPersistence 已将最近 pin 放在最前。 */
export function pinDshSession(sessionId: string): void {
  const target = sessionId.trim();
  if (!sessionExists(target)) {
    throw new DshWorkspaceRegistryError('workspace/session-not-found', `unknown session: ${target}`);
  }
  if (readState().archivedSessionIds.includes(target)) {
    throw new DshWorkspaceRegistryError('gateway/bad-request', 'an archived session cannot be pinned');
  }
  applySessionPin(loadPinnedSessionIds(), target, true);
}

/** 取消置顶，不改变工作区保存的成员顺序。 */
export function unpinDshSession(sessionId: string): void {
  const target = sessionId.trim();
  applySessionPin(loadPinnedSessionIds(), target, false);
}

/** 在工作区成员内移动会话；未列出的新成员先按当前权威顺序纳入，再执行移动。 */
export function insertDshSessionBefore(
  workspaceId: string,
  sessionId: string,
  beforeSessionId?: string,
): DshWorkspaceView {
  const state = readState();
  const record = findRecord(state, workspaceId);
  const current = orderedMembers(record, sessions()).map((item) => item.sessionId);
  const target = sessionId.trim();
  if (!current.includes(target)) {
    throw new DshWorkspaceRegistryError('workspace/session-not-member', 'session is not a workspace member');
  }
  const anchor = beforeSessionId?.trim();
  if (anchor && !current.includes(anchor)) {
    throw new DshWorkspaceRegistryError('workspace/session-not-member', 'anchor session is not a workspace member');
  }
  const next = current.filter((id) => id !== target);
  const anchorIndex = anchor ? next.indexOf(anchor) : -1;
  if (anchorIndex >= 0) {
    next.splice(anchorIndex, 0, target);
  } else {
    next.push(target);
  }
  record.sessionOrder = next;
  record.updatedAt = new Date().toISOString();
  writeState(state);
  return toView(record, sessions());
}

/** 测试隔离：清空模块级会话提供方。 */
export function resetDshWorkspaceSessionProviderForTest(): void {
  sessionProvider = null;
}

/** IDE 全局数据重置时同步清理 DSH registry。 */
export function clearDshWorkspaceRegistry(): void {
  workspaceStore.delete(StoreStorageKey.IdeYunaDshWorkspaceRegistry);
}
