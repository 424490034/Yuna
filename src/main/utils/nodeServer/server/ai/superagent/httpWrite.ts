// info Super-agent 管理面板写路由：工单动作 / Trigger 动作 / 设置保存 / 运维（11 条）
// info 动作只改状态、不等异步（派发由后续阶段 effect 承接）

import type { LogicFuncProps } from '../../../router';
import { getSuperAgentRuntime } from '../../../../aiRuntime/superagent/runtime';
import { retryTicket, stopTicket } from '../../../../aiRuntime/superagent/ticketEngine';
import { dropSubscriptions } from '../../../../aiRuntime/superagent/subscriptionCore';
import { queueForEval } from '../../../../aiRuntime/superagent/evalEngine';
import { createNotFound, createSuperAgentError } from './httpErrors';
import { readSettingsBlock } from './httpReadHelpers';
import { PROMPTS_CONFIG_KEY, PROMPTS_REVISION_KEY } from './httpReadHelpers';
import type { SaUserErrorCode } from '../../../../../../shared/ide/superagent/codes';

/** 设置块 KV 前缀 */
const SETTINGS_KEY_PREFIX = 'settings.';

/** 设置修订号 KV 键（与 readSettingsRevision 同源） */
const SETTINGS_REVISION_KEY = `${SETTINGS_KEY_PREFIX}revision`;

/** 取路径参数 */
function param(props: LogicFuncProps<unknown, unknown>, name: string): string | undefined {
  const value = (props.requestBody.params as Record<string, unknown> | undefined)?.[name];
  return typeof value === 'string' && value ? value : undefined;
}

/** 取请求体 */
function body<T>(props: LogicFuncProps<unknown, unknown>): T | undefined {
  return (props.requestBody as { body?: T }).body;
}

/** 当前时刻 */
const nowIso = (): string => new Date().toISOString();

/**
 * POST /ai/superagent/tickets/:id/retry
 * @param props 请求
 * @returns 重试结果
 */
export async function retryTicketAction(
  props: LogicFuncProps<unknown, unknown>,
): Promise<{ retried: true }> {
  const runtime = getSuperAgentRuntime();
  const id = param(props, 'id');
  const ticket = id ? runtime.domain.getTicket(id) : undefined;
  if (!id || !ticket) {
    throw createNotFound('unknownTicket');
  }
  const assignment = retryTicket(runtime.domain, ticket, nowIso());
  if (!assignment) {
    throw createSuperAgentError('notRetryable');
  }
  return { retried: true };
}

/**
 * POST /ai/superagent/tickets/:id/stop
 * @param props 请求
 * @returns 停止结果
 */
export async function stopTicketAction(
  props: LogicFuncProps<unknown, unknown>,
): Promise<{ stopped: true }> {
  const runtime = getSuperAgentRuntime();
  const id = param(props, 'id');
  const ticket = id ? runtime.domain.getTicket(id) : undefined;
  if (!id || !ticket) {
    throw createNotFound('unknownTicket');
  }
  const result = stopTicket(runtime.domain, ticket, nowIso());
  if (!result.stopped) {
    const reason = result.reason?.code;
    const code: SaUserErrorCode = reason === 'stopUnknown' ? 'ticketEnded' : 'ticketEnded';
    throw createSuperAgentError(code);
  }
  return { stopped: true };
}

/**
 * POST /ai/superagent/executor/pause
 * @param props 请求（body.paused）
 * @returns 当前暂停状态
 */
export async function setExecutorPaused(
  props: LogicFuncProps<unknown, unknown>,
): Promise<{ paused: boolean }> {
  const runtime = getSuperAgentRuntime();
  const paused = body<{ paused?: boolean }>(props)?.paused;
  if (typeof paused !== 'boolean') {
    throw createSuperAgentError('notAdmissible', 'body.paused must be a boolean');
  }
  runtime.setPaused(paused);
  return { paused };
}

/**
 * POST /ai/superagent/triggers/:id/requeue
 * @param props 请求
 * @returns 入队结果
 */
export async function requeueTriggerAction(
  props: LogicFuncProps<unknown, unknown>,
): Promise<{ queued: boolean }> {
  const runtime = getSuperAgentRuntime();
  const id = param(props, 'id');
  const trigger = id ? runtime.store.getTrigger(id) : undefined;
  if (!id || !trigger) {
    throw createNotFound('unknownTrigger');
  }
  queueForEval(runtime.domain, trigger.threadKey, [trigger.id], nowIso());
  return { queued: true };
}

/**
 * POST /ai/superagent/threads/:key/unsubscribe
 * @param props 请求
 * @returns 解绑结果
 */
export async function unsubscribeThreadAction(
  props: LogicFuncProps<unknown, unknown>,
): Promise<{ removed: boolean }> {
  const runtime = getSuperAgentRuntime();
  const key = param(props, 'key');
  if (!key) {
    throw createNotFound('unknownTrigger', 'Thread key is required');
  }
  const removed = dropSubscriptions(runtime.registry, key);
  return { removed: removed.length > 0 };
}

/**
 * POST /ai/superagent/decisions/:id/dismiss
 * @param props 请求
 * @returns 忽略结果
 */
export async function dismissDecisionAction(
  props: LogicFuncProps<unknown, unknown>,
): Promise<{ dismissed: true }> {
  const runtime = getSuperAgentRuntime();
  const id = param(props, 'id');
  const decision = id
    ? runtime.domain.listDecisionsByKinds(['unavailable'], 500).find((item) => item.id === id)
    : undefined;
  if (!id || !decision) {
    throw createNotFound('unknownProblem');
  }
  if (decision.kind !== 'unavailable') {
    throw createSuperAgentError('notAdmissible', 'Only unavailable decisions can be dismissed');
  }
  if (!runtime.domain.dismissDecision(id)) {
    throw createNotFound('unknownProblem');
  }
  return { dismissed: true };
}

/**
 * PUT /ai/superagent/settings/:block
 * @param props 请求（路径 block / body.value / body.revision）
 * @returns 新修订号
 */
export async function saveSettingsBlock(
  props: LogicFuncProps<unknown, unknown>,
): Promise<{ revision: number }> {
  const runtime = getSuperAgentRuntime();
  const block = param(props, 'block');
  const payload = body<{ value?: unknown; revision?: unknown }>(props);
  if (!block) {
    throw createNotFound('unknownBlock');
  }
  if (!payload || typeof payload.value !== 'object' || payload.value === null) {
    throw createSuperAgentError('notAdmissible', 'body.value must be an object');
  }
  // info 乐观锁：base revision 必须与当前一致，否则拒绝且不丢草稿
  const currentRaw = runtime.domain.getValue(SETTINGS_REVISION_KEY);
  const current = currentRaw === undefined ? 0 : Number(currentRaw);
  const base = typeof payload.revision === 'number' ? payload.revision : Number.NaN;
  if (!Number.isFinite(base) || base !== current) {
    throw createSuperAgentError(
      'notAdmissible',
      `Revision conflict: expected ${current}, received ${String(payload.revision)}`,
    );
  }
  const next = current + 1;
  runtime.domain.setValue(`${SETTINGS_KEY_PREFIX}${block}`, JSON.stringify(payload.value));
  runtime.domain.setValue(SETTINGS_REVISION_KEY, String(next));
  return { revision: next };
}

/**
 * PUT /ai/superagent/prompts/save
 * @param props 请求（body.config / body.baseRevision）
 * @returns 新修订号
 */
export async function savePrompts(
  props: LogicFuncProps<unknown, unknown>,
): Promise<{ revision: number }> {
  const runtime = getSuperAgentRuntime();
  const payload = body<{ config?: unknown; baseRevision?: unknown }>(props);
  if (!payload || typeof payload.config !== 'object' || payload.config === null) {
    throw createSuperAgentError('notAdmissible', 'body.config must be an object');
  }
  // info 修订号与配置体使用同一组 KV 键，与读取路由同源
  const currentRaw = runtime.domain.getValue(PROMPTS_REVISION_KEY);
  const current = currentRaw === undefined ? 0 : Number(currentRaw);
  const base = typeof payload.baseRevision === 'number' ? payload.baseRevision : Number.NaN;
  if (!Number.isFinite(base) || base !== current) {
    throw createSuperAgentError(
      'notAdmissible',
      `Revision conflict: expected ${current}, received ${String(payload.baseRevision)}`,
    );
  }
  const next = current + 1;
  runtime.domain.setValue(PROMPTS_REVISION_KEY, String(next));
  runtime.domain.setValue(PROMPTS_CONFIG_KEY, JSON.stringify(payload.config));
  return { revision: next };
}

/**
 * POST /ai/superagent/setup/check
 * @returns 检查启动结果
 */
export async function recheckSetup(): Promise<{ restarting: true }> {
  // info 启动检查由 setup 流程承接；此处只回答「已受理」，实际重算在下次启动完成
  return { restarting: true };
}

/**
 * POST /ai/superagent/policy-sync/:id
 * @param props 请求
 * @returns 策略分片
 */
export async function syncPolicy(
  props: LogicFuncProps<unknown, unknown>,
): Promise<{ policy: unknown }> {
  const id = param(props, 'id');
  if (!id) {
    throw createSuperAgentError('nothingToSync', 'Source id is required');
  }
  const value = readSettingsBlock('source');
  const policy = (value as Record<string, unknown>)[id];
  if (!policy) {
    throw createSuperAgentError('nothingToSync', `Source ${id} has no policy to sync`);
  }
  return { policy };
}

/**
 * POST /ai/superagent/sources/:id/labels
 * @param props 请求
 * @returns 新增标签
 */
export async function refreshSourceLabels(
  props: LogicFuncProps<unknown, unknown>,
): Promise<{ added: string[] }> {
  const runtime = getSuperAgentRuntime();
  const id = param(props, 'id');
  if (!id) {
    throw createSuperAgentError('noLabels', 'Source id is required');
  }
  const labels = runtime.domain.getValue(`source.${id}.labels`);
  if (!labels) {
    throw createSuperAgentError('noLabels');
  }
  return { added: [] };
}
