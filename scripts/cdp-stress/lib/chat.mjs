/**
 * 会话操作封装：建线程、发送、等空闲、读转录、pending 交互巡检与自动应答
 */
import { sleep } from '../../cdp-e2e/lib.mjs';

/** 单用例默认超时（毫秒，可用环境变量覆盖） */
export const CASE_TIMEOUT_MS = Number(process.env.STRESS_CASE_TIMEOUT_MS || 240_000);

/** 空闲巡检间隔 */
const IDLE_POLL_MS = 1500;

/** 发送后首次巡检前的静默等待（等待运行态登记，避免抢跑判定空闲） */
const TURN_SETTLE_MS = 2000;

/** 会话终态集合（出现即视为本轮已结束） */
const TERMINAL_STATUSES = new Set(['completed', 'failed', 'aborted', 'cancelled', 'closed', 'idle']);

/** APPROVE 策略下 mistake_limit 的默认最大 continue 次数（达到上限后转 stop，防止无限续跑） */
export const DEFAULT_MISTAKE_LIMIT_MAX_CONTINUES = 2;

/**
 * 新建线程并重命名为压测标准名
 * @param {object} rpc createRpc 客户端
 * @param {string} name 线程名（STRESS-<WAVE>-<CASE>-<ts>）
 * @param {string} [root] 可选建会根（种子工作区）
 * @returns 线程 id
 */
export async function createThread(rpc, name, root) {
  const resp = await rpc.chat('threads:create', root ? [root] : []);
  if (!resp.ok) {
    throw new Error(`threads:create 失败: ${JSON.stringify(resp)}`);
  }
  await rpc.chat('threads:rename', [resp.id, name]);
  return resp.id;
}

/** 删除线程（清理用，失败忽略） */
export async function deleteThread(rpc, threadId) {
  await rpc.chat('threads:delete', [threadId]).catch(() => undefined);
}

/**
 * 读取线程消息
 * @returns 消息数组
 */
export async function readMessages(rpc, threadId) {
  const resp = await rpc.chat('threads:messages', [threadId]);
  if (!resp.ok) {
    throw new Error(`threads:messages 失败: ${JSON.stringify(resp)}`);
  }
  return resp.messages ?? [];
}

/**
 * 判断线程是否仍在运行（agent 会话状态 + 消息角色双口径）
 */
export async function isRunning(rpc, threadId) {
  const session = await rpc.chat('agent:getSession', [threadId]).catch(() => null);
  const status = session?.session?.agents
    ? Object.values(session.session.agents)[0]?.status
    : session?.session?.status;
  if (status === 'running' || status === 'waiting_input') {
    return true;
  }
  // info 终态优先：会话已收尾时不再按消息角色兜底（防失败轮被判为永久进行中）
  if (TERMINAL_STATUSES.has(status)) {
    return false;
  }
  // info 兜底口径：最后一条可见消息是 user 且会话无终态 → 视为进行中
  const msgs = await readMessages(rpc, threadId).catch(() => null);
  if (msgs && msgs.length > 0 && msgs[msgs.length - 1].role === 'user') {
    const pending = await rpc.chat('chat:pendingInteractions', [threadId]).catch(() => null);
    if ((pending?.items ?? []).length > 0) {
      return true;
    }
  }
  return false;
}

/**
 * 非审批类交互门的安全回执（提问/计划提问/错误上限/首包预警/cfg 写审批）
 * @param {object} rpc 客户端
 * @param {object} item 挂起交互
 * @param {'APPROVE'|'DENY'|undefined} policy 用例策略（缺省按 allow-safe 应答）
 * @param {object|undefined} gateState 跨轮巡检状态（mistake_limit 续跑计数）
 */
async function respondOtherInteraction(rpc, item, policy, gateState) {
  const deny = policy === 'DENY';
  try {
    if (item.kind === 'user_input') {
      await rpc.chat('agent:userInputRespond', [{ requestId: item.request?.requestId ?? item.id, answers: {} }]);
    } else if (item.kind === 'plan_question') {
      await rpc.chat('plan:toolQuestionRespond', [
        { requestId: item.request?.requestId ?? item.id, answerText: '', skipped: true },
      ]);
    } else if (item.kind === 'mistake_limit') {
      // info 达到配置上限后强制 stop：避免 APPROVE 对同一失败门无限 continue 导致轮次永不收尾
      const cap = gateState?.mistakeLimitMaxContinues ?? DEFAULT_MISTAKE_LIMIT_MAX_CONTINUES;
      const used = gateState?.mistakeContinues ?? 0;
      const action = deny || used >= cap ? 'stop' : 'continue';
      if (action === 'continue' && gateState) {
        gateState.mistakeContinues = used + 1;
      }
      await rpc.chat('agent:mistakeLimitRespond', [
        { recoveryId: item.request?.recoveryId ?? item.id, action },
      ]);
    } else if (item.kind === 'first_chunk_gate') {
      await rpc.chat('agent:firstChunkGateRespond', [
        { gateId: item.request?.gateId ?? item.id, action: deny ? 'stop' : 'continue' },
      ]);
    } else if (item.kind === 'cfg') {
      await rpc.chat('agent:cfgApprovalRespond', [
        { approvalId: item.id, decision: deny ? 'deny' : 'once' },
      ]);
    }
  } catch {
    // info 回执失败交给轮询下一轮重试（不阻断等待主链路）
  }
}

/**
 * pending 交互巡检应答（allow-safe 默认策略）
 * @param {object} rpc 客户端
 * @param {string} threadId 线程
 * @param {'APPROVE'|'DENY'|'SCRIPT'|undefined} policy 用例声明的策略
 * @param {object|undefined} scriptHandler SCRIPT 策略自定义处理函数 ctx 形态
 * @param {object|undefined} gateState 跨轮巡检状态（mistake_limit 续跑计数）
 * @returns 本次处理的交互条数
 */
export async function respondPending(rpc, threadId, policy, scriptHandler, gateState) {
  const resp = await rpc.chat('chat:pendingInteractions', [threadId]).catch(() => null);
  const items = resp?.items ?? [];
  let handled = 0;
  for (const item of items) {
    // info 策略直接决策的交互门（审批/提问/错误上限/首包预警）：统一按 allow-safe 回执解锁
    if (policy === 'SCRIPT' && scriptHandler) {
      await scriptHandler(item, rpc);
      handled += 1;
      continue;
    }
    if (item.kind === 'tool_approval') {
      if (policy === 'DENY') {
        await rpc.chat('agent:toolApprovalRespond', [{ approvalId: item.id, approved: false }]);
        handled += 1;
      } else if (policy === 'APPROVE' || policy === undefined) {
        // info allow-safe：未声明时默认放行工具审批
        await rpc.chat('agent:toolApprovalRespond', [{ approvalId: item.id, approved: true }]);
        handled += 1;
      }
      continue;
    }
    if (policy === 'DENY' || policy === 'APPROVE' || policy === undefined) {
      // info 非审批类交互门（计划提问/错误上限/首包预警/用户输入）同样会挂住轮次：
      // info 未声明策略时按 allow-safe 默认应答（与 tool_approval 的默认放行同口径）
      await respondOtherInteraction(rpc, item, policy, gateState);
      handled += 1;
    }
  }
  return handled;
}

/**
 * 等待线程空闲：running=false 且 pending 清空，30s 内完成
 * @returns { ok: boolean, timedOut: boolean, pendingUnhandled: number }
 */
export async function waitForIdle(
  rpc,
  threadId,
  { timeoutMs = 30_000, policy, scriptHandler, settleMs, mistakeLimitMaxContinues } = {},
) {
  // info 快速模式（STRESS_FAST=1）：缩短 settle 与轮询，仅用于内核回归提速
  const fast = process.env.STRESS_FAST === '1';
  const effectiveSettle = settleMs ?? (fast ? 500 : TURN_SETTLE_MS);
  const pollMs = fast ? 500 : IDLE_POLL_MS;
  // info mistake_limit 上限：用例可声明，缺省为通用安全值（达到后 stop，防 APPROVE 无限续跑）
  const mistakeCap = Number.isFinite(mistakeLimitMaxContinues)
    ? Math.max(0, mistakeLimitMaxContinues)
    : DEFAULT_MISTAKE_LIMIT_MAX_CONTINUES;
  const gateState = { mistakeLimitMaxContinues: mistakeCap, mistakeContinues: 0 };
  // info 先等运行态登记落地，避免发送后首轮巡检抢跑判定空闲
  if (effectiveSettle > 0) {
    await sleep(effectiveSettle);
  }
  const deadline = Date.now() + timeoutMs;
  let pendingUnhandled = 0;
  while (Date.now() < deadline) {
    // info 审批卡在轮次运行中即抛出（busy=true），必须先应答再判定空闲，否则 DENY 用例永久挂起
    const resp = await rpc.chat('chat:pendingInteractions', [threadId]).catch(() => null);
    const items = resp?.items ?? [];
    if (items.length > 0) {
      // info 仅在有策略或脚本处理器时自动应答；否则交由调用方（如审批门用例）自行驱动
      const handled = await respondPending(rpc, threadId, policy, scriptHandler, gateState);
      pendingUnhandled = handled > 0 ? items.length - handled : items.length;
      await sleep(pollMs);
      continue;
    }
    pendingUnhandled = 0;
    const busy = await isRunning(rpc, threadId);
    if (!busy) {
      return { ok: true, timedOut: false, pendingUnhandled: 0 };
    }
    await sleep(pollMs);
  }
  return { ok: false, timedOut: true, pendingUnhandled };
}

/**
 * 终止当前轮并等待空闲（idle 超时后先 abort 再收尾，避免下一轮命中 chat-in-flight）
 * @returns waitForIdle 结果
 */
export async function abortAndWaitIdle(rpc, threadId, opts = {}) {
  await rpc.chat('chat:abort', [threadId]).catch(() => undefined);
  return waitForIdle(rpc, threadId, opts);
}

/**
 * 发送并等待空闲（核心驱动）
 * @returns { sendResp, sendRejected, idle, messages, lastAssistant }
 *   sendRejected=true 表示本次消息未被接受（如 chat-in-flight），调用方不得把旧轮助手消息当本轮结果
 */
export async function sendAndWait(rpc, threadId, payload, opts = {}) {
  const sendResp = await rpc.chat('chat:send', [{ threadId, ...payload }]);
  const sendRejected = sendResp.ok !== true;
  // info 非占线类拒绝直接返回：不上屏、不等待，明确标记本轮未发出
  if (sendRejected && sendResp.error !== 'chat-in-flight') {
    const messages = await readMessages(rpc, threadId).catch(() => []);
    const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant') ?? null;
    return {
      sendResp,
      sendRejected: true,
      idle: { ok: false, timedOut: false, pendingUnhandled: 0, rejected: true },
      messages,
      lastAssistant,
    };
  }
  // info 模型回复常超过 30s：统一放宽默认空闲等待，用例可显式覆盖
  const idle = await waitForIdle(rpc, threadId, { timeoutMs: 240_000, ...opts });
  // info 必须在空闲后再读消息，避免把流式中间态或上一轮结果当成本轮终态
  const messages = await readMessages(rpc, threadId).catch(() => []);
  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant') ?? null;
  return { sendResp, sendRejected, idle, messages, lastAssistant };
}

/** 统计用户消息数（H-MSG-CONSISTENT 用；压缩摘要卡与压缩分隔线均为系统生成，不计入） */
export function countUserMessages(messages) {
  return messages.filter((m) => {
    if (m.role !== 'user' || m.meta?.compaction || m.meta?.compactionDivider) {
      return false;
    }
    const content = typeof m.content === 'string' ? m.content : '';
    // info 后台任务完成等系统通知以 user 角色落库，但不是用户实际发送
    return !content.trimStart().startsWith('<system-notice>');
  }).length;
}

/**
 * 取助手消息纯文本（结构化载荷解出 parts 文本）
 */
export function assistantText(message) {
  if (!message) {
    return '';
  }
  const raw = typeof message.content === 'string' ? message.content : JSON.stringify(message.content);
  if (raw.trimStart().startsWith('{') && raw.includes('"_asyncAssistant":1')) {
    try {
      const payload = JSON.parse(raw);
      return (payload.parts ?? [])
        .filter((p) => p.type === 'text')
        .map((p) => p.text)
        .join('\n');
    } catch {
      return raw;
    }
  }
  return raw;
}

/**
 * 转录压平（评审输入）：用户/助手交替 + 工具卡摘要
 */
export function flattenTranscript(messages, { maxChars = 60_000 } = {}) {
  const lines = [];
  for (const m of messages) {
    if (m.role === 'user') {
      const body = typeof m.content === 'string' ? m.content : JSON.stringify(m.content);
      lines.push(`[user${m.status ? `/${m.status}` : ''}] ${body}`);
    } else {
      const raw = typeof m.content === 'string' ? m.content : JSON.stringify(m.content);
      if (raw.trimStart().startsWith('{') && raw.includes('"_asyncAssistant":1')) {
        try {
          const payload = JSON.parse(raw);
          const parts = (payload.parts ?? []).map((p) => {
            if (p.type === 'tool') {
              // info 评审取证需要真实结果：160 字符会把 ps/env 等长输出腰斩，导致“编造”误判
              const result = typeof p.result === 'string' ? p.result.slice(0, 8_000) : '[structured]';
              const args = p.args ? `args=${JSON.stringify(p.args).slice(0, 500)} ` : '';
              return `[工具卡 ${p.name} success=${p.success}] ${args}${result}`;
            }
            return p.text ?? '';
          });
          lines.push(`[assistant${m.status ? `/${m.status}` : ''}] ${parts.join('\n')}`);
        } catch {
          lines.push(`[assistant] ${raw}`);
        }
      } else {
        lines.push(`[assistant${m.status ? `/${m.status}` : ''}] ${raw}`);
      }
    }
  }
  const text = lines.join('\n');
  if (text.length <= maxChars) {
    return text;
  }
  // info 超长转录保留头部输入与尾部最新回复，避免评审因截断看不到被测答案
  const tailChars = Math.min(24_000, Math.floor(maxChars * 0.4));
  const headChars = Math.max(0, maxChars - tailChars);
  return `${text.slice(0, headChars)}\n...(转录中段截断，保留尾部最新回复)...\n${text.slice(-tailChars)}`;
}
