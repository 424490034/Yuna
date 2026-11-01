/**
 * 会话操作封装：建线程、发送、等空闲、读转录、pending 交互巡检与自动应答
 */
import { sleep } from '../../cdp-e2e/lib.mjs';

/** 单用例默认超时（毫秒，可用环境变量覆盖） */
export const CASE_TIMEOUT_MS = Number(process.env.STRESS_CASE_TIMEOUT_MS || 240_000);

/** 空闲巡检间隔 */
const IDLE_POLL_MS = 1500;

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
  const status = session?.session?.status;
  if (status === 'running' || status === 'waiting_input') {
    return true;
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
 * pending 交互巡检应答（allow-safe 默认策略）
 * @param {object} rpc 客户端
 * @param {string} threadId 线程
 * @param {'APPROVE'|'DENY'|'SCRIPT'|undefined} policy 用例声明的策略
 * @param {object|undefined} scriptHandler SCRIPT 策略自定义处理函数 ctx 形态
 * @returns 本次处理的交互条数
 */
export async function respondPending(rpc, threadId, policy, scriptHandler) {
  const resp = await rpc.chat('chat:pendingInteractions', [threadId]).catch(() => null);
  const items = resp?.items ?? [];
  let handled = 0;
  for (const item of items) {
    if (item.kind === 'tool_approval') {
      if (policy === 'DENY') {
        await rpc.chat('agent:toolApprovalRespond', [{ approvalId: item.id, approved: false }]);
        handled += 1;
      } else if (policy === 'SCRIPT' && scriptHandler) {
        await scriptHandler(item, rpc);
        handled += 1;
      } else if (policy === 'APPROVE' || policy === undefined) {
        // info allow-safe：未声明时默认放行工具审批
        await rpc.chat('agent:toolApprovalRespond', [{ approvalId: item.id, approved: true }]);
        handled += 1;
      }
    } else if (item.kind === 'first_chunk_gate') {
      if (policy === 'SCRIPT' && scriptHandler) {
        await scriptHandler(item, rpc);
        handled += 1;
      }
    } else if (item.kind === 'mistake_limit') {
      if (policy === 'SCRIPT' && scriptHandler) {
        await scriptHandler(item, rpc);
        handled += 1;
      }
    } else if (item.kind === 'user_input') {
      if (policy === 'SCRIPT' && scriptHandler) {
        await scriptHandler(item, rpc);
        handled += 1;
      }
    } else if (item.kind === 'cfg' || item.kind === 'plan_question') {
      if (policy === 'SCRIPT' && scriptHandler) {
        await scriptHandler(item, rpc);
        handled += 1;
      }
    }
  }
  return handled;
}

/**
 * 等待线程空闲：running=false 且 pending 清空，30s 内完成
 * @returns { ok: boolean, timedOut: boolean, pendingUnhandled: number }
 */
export async function waitForIdle(rpc, threadId, { timeoutMs = 30_000, policy, scriptHandler } = {}) {
  const deadline = Date.now() + timeoutMs;
  let pendingUnhandled = 0;
  while (Date.now() < deadline) {
    const busy = await isRunning(rpc, threadId);
    if (!busy) {
      const resp = await rpc.chat('chat:pendingInteractions', [threadId]).catch(() => null);
      const items = resp?.items ?? [];
      if (items.length === 0) {
        return { ok: true, timedOut: false, pendingUnhandled: 0 };
      }
      // info 有待处理交互：按策略应答后继续轮询
      await respondPending(rpc, threadId, policy, scriptHandler);
      const after = await rpc.chat('chat:pendingInteractions', [threadId]).catch(() => null);
      pendingUnhandled = (after?.items ?? []).length;
      if (pendingUnhandled === 0) {
        return { ok: true, timedOut: false, pendingUnhandled: 0 };
      }
    }
    await sleep(IDLE_POLL_MS);
  }
  return { ok: false, timedOut: true, pendingUnhandled };
}

/**
 * 发送并等待空闲（核心驱动）
 * @returns { sendResp, idle, messages, lastAssistant }
 */
export async function sendAndWait(rpc, threadId, payload, opts = {}) {
  const sendResp = await rpc.chat('chat:send', [{ threadId, ...payload }]);
  if (!sendResp.ok && sendResp.error !== 'chat-in-flight') {
    return { sendResp, idle: { ok: false, timedOut: false, pendingUnhandled: 0 }, messages: [], lastAssistant: null };
  }
  const idle = await waitForIdle(rpc, threadId, opts);
  const messages = await readMessages(rpc, threadId).catch(() => []);
  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant') ?? null;
  return { sendResp, idle, messages, lastAssistant };
}

/** 统计用户消息数（H-MSG-CONSISTENT 用） */
export function countUserMessages(messages) {
  return messages.filter((m) => m.role === 'user' && !m.meta?.compaction).length;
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
              const result = typeof p.result === 'string' ? p.result.slice(0, 160) : '[structured]';
              return `[工具卡 ${p.name} success=${p.success}] ${result}`;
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
  return text.length > maxChars ? `${text.slice(0, maxChars)}\n...(转录截断)` : text;
}
