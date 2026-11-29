// info Super-agent 运行时门面：把各业务入口的事件收口为 Trigger 并落库
// info 红线：只新增一层，不改变原有链路；任何异常静默降级，绝不阻断业务

import { createTriggerId } from './idsCore';
import { openSuperAgentStore, type SuperAgentStore, type TriggerDisposition } from './storeCore';

/** 入口投放 Trigger 的入参（由各业务入口翻译后传入） */
export interface RuntimeTriggerInput {
  /** 来源类别（im / ide / cron / github / ci 等） */
  source: string;
  /** 来源实例标识（账号、窗口、任务 id 等） */
  sourceId: string;
  /** 触发者标识（人 id / bot id / 系统） */
  actor: string;
  /** 是否由人发送 */
  human: boolean;
  /** 事件所属对象 id（消息 id、PR 号、任务 id 等） */
  objectId: string;
  /** 所属 Thread 键（由各入口按 idsCore 规则推导） */
  threadKey: string;
  /** 内容预览（截断后入库，供面板展示） */
  preview: string;
  /** 事件时刻（来源给出的稳定时间戳） */
  at: string;
  /** 原始载荷（序列化后入库，供审计） */
  payload?: unknown;
  /** 是否在来源监听范围内（未监听的事件仍落库并记原因码） */
  listened?: boolean;
  /** 被过滤原因码（listened=false 时使用） */
  filterCode?: string;
}

/** 投放结果：落库 / 重复 / 被过滤 / 跳过（未初始化或异常） */
export type RuntimeTriggerResult = 'stored' | 'duplicate' | 'filtered' | 'skipped';

/** 运行时存储（首次使用时惰性打开） */
let store: SuperAgentStore | null = null;

/** 初始化失败后不再重试（避免每轮都打日志、反复争锁） */
let storeBroken = false;

/** 内容预览最大长度（超出截断，避免单条占满库） */
const PREVIEW_LIMIT = 500;

/**
 * 序列化载荷；不可序列化时返回空对象字符串。
 * @param payload 原始载荷
 * @returns JSON 字符串
 */
function safeSerialize(payload: unknown): string {
  if (payload === undefined) {
    return '{}';
  }
  try {
    return JSON.stringify(payload);
  } catch {
    return '{}';
  }
}

/**
 * 截断预览文本。
 * @param text 原始文本
 * @returns 截断后的文本
 */
function clampPreview(text: string): string {
  return text.length > PREVIEW_LIMIT ? `${text.slice(0, PREVIEW_LIMIT)}…` : text;
}

/**
 * 打开（或复用）运行时存储。
 * @param stateDir 状态目录；缺省读取环境变量或调用方不再重试
 * @returns 存储句柄；打不开返回 null
 */
function ensureStore(stateDir: string | undefined): SuperAgentStore | null {
  if (store) {
    return store;
  }
  if (storeBroken || !stateDir) {
    return null;
  }
  try {
    store = openSuperAgentStore(stateDir);
    return store;
  } catch (err) {
    storeBroken = true;
    console.warn('[superagent] 存储初始化失败，触发器收口降级为跳过:', err);
    return null;
  }
}

/**
 * 投放一条 Trigger：派生确定性 id 后幂等落库；被过滤的事件同样落库留痕。
 * @param input 入口投放入参
 * @param stateDir 状态目录（首次调用时用于打开存储）
 * @returns 投放结果
 */
export function recordTrigger(input: RuntimeTriggerInput, stateDir?: string): RuntimeTriggerResult {
  const db = ensureStore(stateDir);
  if (!db) {
    return 'skipped';
  }
  const listened = input.listened !== false;
  const disposition: TriggerDisposition = listened ? 'pending' : 'filtered';
  try {
    const id = createTriggerId({
      source: input.source,
      sourceId: input.sourceId,
      objectId: input.objectId,
      at: input.at,
    });
    const outcome = db.insertTrigger({
      id,
      source: input.source,
      sourceId: input.sourceId,
      actor: input.actor,
      human: input.human,
      objectId: input.objectId,
      threadKey: input.threadKey,
      preview: clampPreview(input.preview),
      at: input.at,
      payload: safeSerialize(input.payload),
      disposition,
      ...(listened ? {} : { filterCode: input.filterCode ?? 'not_listened' }),
      nodeId: 'local',
    });
    if (outcome === 'duplicate') {
      return 'duplicate';
    }
    return listened ? 'stored' : 'filtered';
  } catch (err) {
    console.warn('[superagent] Trigger 落库失败，已跳过:', err);
    return 'skipped';
  }
}

/**
 * 查询本进程已落库的 Trigger（供面板与联调自检）。
 * @param id Trigger id
 * @returns Trigger 记录；未初始化或不存在返回 undefined
 */
export function findRecordedTrigger(id: string) {
  return store?.getTrigger(id);
}

/**
 * 按 Thread 列出已落库的 Trigger（最新优先）。
 * @param threadKey Thread 键
 * @returns Trigger 列表；未初始化返回空数组
 */
export function listRecordedTriggers(threadKey: string) {
  return store?.listTriggersByThread(threadKey) ?? [];
}

/** 关闭运行时存储（应用退出或测试清理时调用） */
export function closeRuntimeStore(): void {
  store?.close();
  store = null;
  storeBroken = false;
}
