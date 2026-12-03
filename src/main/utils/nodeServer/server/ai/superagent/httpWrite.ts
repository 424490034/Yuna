// info Super-agent 管理面板写路由：工单动作 / Trigger 动作 / 设置保存 / 运维（11 条）
// info 所有领域写入统一经 Engine，路由层只做参数解析与错误码翻译，不直接改状态

import type { LogicFuncProps } from '../../../router';
import { getSuperAgentRuntime } from '../../../../aiRuntime/superagent/runtime';
import { EngineRefusal } from '../../../../aiRuntime/superagent/engine';
import { createTriggerId } from '../../../../aiRuntime/superagent/idsCore';
import { receiveTrigger } from '../../../../aiRuntime/superagent/intakeCore';
import { createIntakeDeps } from '../../../../aiRuntime/superagent/intakeWiring';
import { addTicketInput } from '../../../../aiRuntime/superagent/ticketEngine';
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
 * POST /ai/superagent/triggers/human
 * 面板人工发起一条任务请求：走摄入扇出——该 Thread 已有工单则作为新输入投递并唤醒它，
 * 无主时才入队评估。这样同 Thread 的跟进与 blocked 回答都会回到原工单，而不是各建一张新单。
 * @param props 请求
 * @returns 受理结果
 */
export async function createHumanTrigger(
  props: LogicFuncProps<unknown, unknown>,
): Promise<{ stored: boolean; threadKey: string; triggerId: string; fanout: string[] }> {
  const payload = body<{ text?: string; threadId?: string }>(props);
  const text = typeof payload?.text === 'string' ? payload.text.trim() : '';
  if (!text) {
    throw createSuperAgentError('emptyRequest', 'Request text is required');
  }
  // info 用户自选 Thread（追问既有工单）时沿用其键；新请求按 ide 线程推导
  const threadKey =
    typeof payload?.threadId === 'string' && payload.threadId
      ? payload.threadId
      : `ide:thread:harness-console`;
  const runtime = getSuperAgentRuntime();
  return intakeHumanTrigger(runtime, threadKey, text, {
    replyToAgent: true,
    surface: 'harness',
    // info 用户原话随 Trigger 落库（对话视图用全文渲染，preview 仅评估快照）
    text,
  });
}

/** 人工 Trigger 摄入共享入参（来源固定本机用户，面板与回答共用同一链路） */
interface IntakeOutcome {
  /** 是否落库（false=被过滤） */
  stored: boolean;
  /** Thread 键 */
  threadKey: string;
  /** Trigger id */
  triggerId: string;
  /** 扇出到的工单 id */
  fanout: string[];
}

/**
 * 人工 Trigger 摄入共享实现：落库 → 摄入扇出（既有工单直投/无主入评估）→ 唤醒 → 事件外发。
 * @param runtime 运行时
 * @param threadKey 目标 Thread 键
 * @param text 请求文本
 * @param payloadExtra 落库载荷附加字段
 * @returns 受理结果
 */
function intakeHumanTrigger(
  runtime: ReturnType<typeof getSuperAgentRuntime>,
  threadKey: string,
  text: string,
  payloadExtra: Record<string, unknown>,
): IntakeOutcome {
  /** 消息 id：毫秒级时间戳保证同文本多次发送各自成条 */
  const objectId = `human-${Date.now()}`;
  const at = new Date().toISOString();
  const triggerId = createTriggerId({ source: 'ide', sourceId: 'harness-console', objectId, at });
  /** 摄入扇出依赖：订阅表 + 工单状态 + 输入落库 + 唤醒 */
  const deps = createIntakeDeps({
    registry: runtime.registry,
    readTicketState: (ticketId) => {
      const ticket = runtime.domain.getTicket(ticketId);
      return ticket
        ? {
            id: ticket.id,
            open: !ticket.ended,
            endedByHuman: ticket.ended?.by === 'human',
          }
        : undefined;
    },
    hasTrigger: (id) => Boolean(runtime.store.getTrigger(id)),
    saveTrigger: (trigger) => {
      // info 面板发送者视为本机用户（ide 来源白名单默认含本机用户，见设置）
      const outcome = runtime.store.insertTrigger({
        id: trigger.id,
        source: 'ide',
        sourceId: 'harness-console',
        actor: 'local-user',
        human: trigger.human,
        objectId,
        threadKey: trigger.threadKey,
        preview: text.slice(0, 500),
        at: trigger.at,
        payload: JSON.stringify(payloadExtra),
        disposition: trigger.listened ? 'pending' : 'filtered',
        nodeId: 'local',
      });
      if (outcome === 'duplicate') {
        throw createSuperAgentError('notAdmissible', 'Duplicate request');
      }
    },
    saveDisposition: (id, disposition) => {
      // info 被过滤才记 filtered
      if (disposition.filtered) {
        runtime.store.markDisposition(id, 'filtered', disposition.filtered);
        return;
      }
      // info 仅当扇出对象中存在「拥有者」（活跃且非 context-only 订阅）时才算已被工单接手；
      // info 无拥有者必须保持 pending，否则评估驱动不会拾取这条无主候选
      const owners = disposition.fanout.filter((ticketId) => {
        const ticket = runtime.domain.getTicket(ticketId);
        if (!ticket || ticket.ended) {
          return false;
        }
        const sub = runtime.registry.followsOf(ticketId).find((item) => item.threadKey === threadKey);
        return !sub?.context;
      });
      if (owners.length > 0) {
        runtime.store.markDisposition(id, 'fanned-out');
      }
    },
    addInput: (ticketId, incomingTriggerId, contextOnly) => {
      const ticket = runtime.domain.getTicket(ticketId);
      if (!ticket) {
        return;
      }
      addTicketInput(runtime.domain, ticket, incomingTriggerId, at, contextOnly);
    },
    queueForEval: () => {
      // info 无主候选由评估驱动在下一轮心跳拾取，此处只需唤醒一次心跳
      runtime.effects.kick();
    },
    wake: (ticketId) => {
      const ticket = runtime.domain.getTicket(ticketId);
      if (ticket) {
        runtime.executor.deliver(ticket);
      }
    },
  });
  const outcome = receiveTrigger(deps, {
    id: triggerId,
    threadKey,
    human: true,
    listened: true,
    at,
  });
  // info 落库成功立即请跑一轮评估驱动（不等 2s 心跳）
  runtime.effects.kick();
  // info 收到请求是领域事实：事件外发供对话视图呈现（携带全文，前端渲染用户气泡）
  runtime.events.publish({
    kind: 'trigger-received',
    subject: triggerId,
    payload: { threadKey, human: true, preview: text.slice(0, 200), stored: outcome.result === 'stored', text },
  });
  return {
    stored: outcome.result === 'stored',
    threadKey,
    triggerId,
    fanout: outcome.fanout,
  };
}

/**
 * POST /ai/superagent/tickets/:id/answer
 * 回答工单澄清问题：把回答作为人工 Trigger 投回提问 Thread，经订阅扇出直投该工单并唤醒 worker
 * （worker 下一轮 report 记录 answers 后清除 attention 语义不变）。
 * @param props 请求
 * @returns 回答结果
 */
export async function answerTicketAction(
  props: LogicFuncProps<unknown, unknown>,
): Promise<{ answered: true; triggerId: string }> {
  const runtime = getSuperAgentRuntime();
  const id = param(props, 'id');
  const payload = body<{ text?: string }>(props);
  const text = typeof payload?.text === 'string' ? payload.text.trim() : '';
  if (!id) {
    throw createNotFound('unknownTicket');
  }
  if (!text) {
    throw createSuperAgentError('emptyRequest', 'Answer text is required');
  }
  const ticket = runtime.domain.getTicket(id);
  if (!ticket) {
    throw createNotFound('unknownTicket');
  }
  if (ticket.ended) {
    throw createSuperAgentError('ticketEnded', 'Ticket has ended');
  }
  if (!ticket.attention) {
    throw createSuperAgentError('noQuestion', 'Ticket has no question waiting for a person');
  }
  // info 回答投回提问所在的 Thread：提问未指定来源时回落 harness 主会话 Thread
  const question = ticket.attention;
  const askerTrigger = question.triggerId ? runtime.store.getTrigger(question.triggerId) : undefined;
  const threadKey = askerTrigger?.threadKey ?? 'ide:thread:harness-console';
  const outcome = intakeHumanTrigger(runtime, threadKey, text, {
    answersAttention: question.id,
    surface: 'harness',
  });
  return { answered: true, triggerId: outcome.triggerId };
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
