/**
 * 子代理持久化初始记录核心：启动冷恢复的判定输入。
 *
 * 记录子代理创建时的任务正文、委派类型、工作区与工具面，
 * 重启后按策略重建其未完成轮次。
 */

import {
  normalizeSubagentProviderPin,
  type SubagentProviderPin,
} from './subagentProviderPinCore';

/** 子代理持久化状态 */
export type SubagentPersistStatus = 'running' | 'completed' | 'failed' | 'stopped' | 'resumed';

/** 冷恢复策略 */
export type SubagentRevivePolicy = 'resume' | 'discard';

/** 子代理持久化初始记录 */
export interface SubagentInitRecord {
  /** 记录版本 */
  version: 1;
  /** 所属线程 */
  threadId: string;
  /** 子代理任务 id */
  agentId: string;
  /** 创建时间 */
  createdAt: number;
  /** 最近更新时间 */
  updatedAt: number;
  /** 运行状态（进程退出时仍为 running 即视为未完成轮次） */
  status: SubagentPersistStatus;
  /** 初始任务正文（冷恢复续跑输入） */
  task: string;
  /** 委派类型（配置子代理名或 explore） */
  subagentType?: string;
  /** 按调用指定模型条目 id（冷恢复重派时回传；缺省沿用代理常规路由） */
  model?: string;
  /** 是否 workpool keep-alive worker */
  keepAlive?: boolean;
  /** 创建工作区根（冷恢复工具面根） */
  workspaceRoot?: string;
  /** 原轮模型 id（冷恢复继承） */
  modelId?: string;
  /** 创建该任务的 TaskCreate 工具调用 id */
  parentToolCallId?: string;
  /** 冷恢复后新建任务 id */
  resumedTaskId?: string;
  /** 上游 provider 钉住记录（冷恢复重派时回传，禁止静默跨 provider） */
  providerPin?: SubagentProviderPin;
}

/** 恢复计划条目 */
export interface SubagentRestoreDecision {
  /** 原记录 */
  record: SubagentInitRecord;
  /** 判定原因 */
  reason: string;
}

/** 恢复计划 */
export interface SubagentRestorePlan {
  /** 需冷恢复的记录 */
  resume: SubagentInitRecord[];
  /** 按策略或条件丢弃的记录 */
  discard: SubagentRestoreDecision[];
  /** 逐条说明 */
  notes: string[];
}

/** 解析入参 */
export interface PlanSubagentRestoreParams {
  /** 扫描到的全部记录 */
  records: readonly SubagentInitRecord[];
  /** 恢复策略 */
  policy: SubagentRevivePolicy;
  /** 已写墓碑的子代理键（`threadId/agentId`） */
  tombstonedKeys: ReadonlySet<string>;
}

/** 子代理键（墓碑与去重共用） */
export function subagentPersistKey(threadId: string, agentId: string): string {
  return `${threadId}/${agentId}`;
}

/**
 * 解析持久化初始记录（非法输入返回 null）
 *
 * @param raw JSON.parse 后的原始对象
 * @returns 归一化记录
 */
export function parseSubagentInit(raw: unknown): SubagentInitRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const threadId = typeof record.threadId === 'string' ? record.threadId.trim() : '';
  const agentId = typeof record.agentId === 'string' ? record.agentId.trim() : '';
  const task = typeof record.task === 'string' ? record.task : '';
  if (!threadId || !agentId) {
    return null;
  }
  const statusRaw = typeof record.status === 'string' ? record.status : '';
  const status: SubagentPersistStatus =
    statusRaw === 'running' ||
    statusRaw === 'completed' ||
    statusRaw === 'failed' ||
    statusRaw === 'stopped' ||
    statusRaw === 'resumed'
      ? statusRaw
      : 'running';
  const createdAt = typeof record.createdAt === 'number' && Number.isFinite(record.createdAt)
    ? record.createdAt
    : 0;
  const updatedAt = typeof record.updatedAt === 'number' && Number.isFinite(record.updatedAt)
    ? record.updatedAt
    : createdAt;
  // info provider 钉住记录按最小结构归一：损坏记录不阻断冷恢复
  const providerPin = normalizeSubagentProviderPin(record.providerPin);
  return {
    version: 1,
    threadId,
    agentId,
    createdAt,
    updatedAt,
    status,
    task,
    ...(typeof record.subagentType === 'string' && record.subagentType.trim()
      ? { subagentType: record.subagentType.trim() }
      : {}),
    ...(typeof record.model === 'string' && record.model.trim() ? { model: record.model.trim() } : {}),
    ...(record.keepAlive === true ? { keepAlive: true } : {}),
    ...(typeof record.workspaceRoot === 'string' && record.workspaceRoot.trim()
      ? { workspaceRoot: record.workspaceRoot.trim() }
      : {}),
    ...(typeof record.modelId === 'string' && record.modelId.trim() ? { modelId: record.modelId.trim() } : {}),
    ...(typeof record.parentToolCallId === 'string' && record.parentToolCallId
      ? { parentToolCallId: record.parentToolCallId }
      : {}),
    ...(typeof record.resumedTaskId === 'string' && record.resumedTaskId
      ? { resumedTaskId: record.resumedTaskId }
      : {}),
    ...(providerPin ? { providerPin } : {}),
  };
}

/**
 * 判定单条记录是否可冷恢复
 *
 * @param record 记录
 * @param tombstoned 是否已写墓碑（显式停止）
 * @returns 是否可恢复
 */
export function isSubagentResumable(record: SubagentInitRecord, tombstoned: boolean): boolean {
  return record.status === 'running' && record.task.trim().length > 0 && !tombstoned;
}

/**
 * 规划启动冷恢复
 *
 * @param params 记录、策略与墓碑集合
 * @returns 恢复计划（resume/discard 与逐条说明）
 */
export function planSubagentRestore(params: PlanSubagentRestoreParams): SubagentRestorePlan {
  const resume: SubagentInitRecord[] = [];
  const discard: SubagentRestoreDecision[] = [];
  const notes: string[] = [];
  for (const record of params.records) {
    if (record.status !== 'running') {
      continue;
    }
    const tombstoned = params.tombstonedKeys.has(subagentPersistKey(record.threadId, record.agentId));
    if (params.policy === 'discard') {
      discard.push({ record, reason: '按废弃策略丢弃（policy=discard）' });
      notes.push(`子代理 ${record.agentId} 按废弃策略丢弃，不冷恢复。`);
      continue;
    }
    if (tombstoned) {
      discard.push({ record, reason: '已显式停止（墓碑存在）' });
      notes.push(`子代理 ${record.agentId} 已显式停止，不冷恢复。`);
      continue;
    }
    if (!record.task.trim()) {
      discard.push({ record, reason: '缺少初始任务正文' });
      notes.push(`子代理 ${record.agentId} 缺少初始任务正文，不冷恢复。`);
      continue;
    }
    resume.push(record);
    notes.push(`子代理 ${record.agentId} 存在未完成轮次，按续跑策略冷恢复。`);
  }
  return { resume, discard, notes };
}
