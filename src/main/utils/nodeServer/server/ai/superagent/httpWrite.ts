// info Super-agent 管理面板写路由：工单动作 / Trigger 动作 / 设置保存 / 运维（11 条）
// info 所有领域写入统一经 Engine，路由层只做参数解析与错误码翻译，不直接改状态

import type { LogicFuncProps } from '../../../router';
import { getSuperAgentRuntime } from '../../../../aiRuntime/superagent/runtime';
import { EngineRefusal } from '../../../../aiRuntime/superagent/engine';
import { createNotFound, createSuperAgentError } from './httpErrors';
import { readSettingsBlock } from './httpReadHelpers';
import { savePromptsOf, saveSettingsBlockOf } from '../../../../aiRuntime/superagent/settingsStore';
import { isSaUserErrorMissing, type SaUserErrorCode } from '../../../../../../shared/ide/superagent/codes';

/** 取路径参数 */
function param(props: LogicFuncProps<unknown, unknown>, name: string): string | undefined {
  const value = (props.requestBody.params as Record<string, unknown> | undefined)?.[name];
  return typeof value === 'string' && value ? value : undefined;
}

/** 取请求体 */
function body<T>(props: LogicFuncProps<unknown, unknown>): T | undefined {
  return (props.requestBody as { body?: T }).body;
}

/**
 * 把 Engine 拒绝翻译成契约错误码（missing 走 404，refused 走 400）。
 * @param err 捕获的错误
 * @returns 契约错误
 */
function translate(err: unknown): never {
  if (err instanceof EngineRefusal) {
    const code: SaUserErrorCode = err.code;
    throw isSaUserErrorMissing(code) ? createNotFound(code) : createSuperAgentError(code, err.message);
  }
  throw err;
}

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
  if (!id) {
    throw createNotFound('unknownTicket');
  }
  try {
    runtime.engine.retry(id);
  } catch (err) {
    translate(err);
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
  if (!id) {
    throw createNotFound('unknownTicket');
  }
  try {
    runtime.engine.stop(id);
  } catch (err) {
    translate(err);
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
  if (!id) {
    throw createNotFound('unknownTrigger');
  }
  // info 经 Engine 排队：已被工单拥有的跟进由 worker 决定归属，面板不能抢排队
  try {
    return { queued: runtime.engine.requeue(id) };
  } catch (err) {
    translate(err);
  }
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
  const removed = runtime.engine.unsubscribe(key);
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
  if (!id) {
    throw createNotFound('unknownProblem');
  }
  try {
    runtime.engine.dismissDecision(id);
  } catch (err) {
    translate(err);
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
  // info 乐观锁由 settingsStore 统一校验，与读取路由同源
  try {
    return saveSettingsBlockOf(
      runtime.domain,
      block,
      payload.value,
      typeof payload.revision === 'number' ? payload.revision : Number.NaN,
    );
  } catch (err) {
    throw createSuperAgentError('notAdmissible', err instanceof Error ? err.message : 'Revision conflict');
  }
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
  try {
    return savePromptsOf(
      runtime.domain,
      payload.config,
      typeof payload.baseRevision === 'number' ? payload.baseRevision : Number.NaN,
    );
  } catch (err) {
    throw createSuperAgentError('notAdmissible', err instanceof Error ? err.message : 'Revision conflict');
  }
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
