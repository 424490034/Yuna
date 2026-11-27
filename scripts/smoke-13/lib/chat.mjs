// 13 步升级冒烟：会话消息读取与发送等待
import { isRecord, lastAssistantText, poll, safeJson, sleep } from './util.mjs';

/**
 * 读取线程消息
 * @param {object} rpc RPC 客户端
 * @param {string} threadId 线程 id
 */
export async function readMessages(rpc, threadId) {
  // RPC 响应
  const response = await rpc.chat('threads:messages', [threadId]);
  if (response?.ok === false) {
    throw new Error(`threads:messages 失败: ${safeJson(response)}`);
  }
  return Array.isArray(response?.messages) ? response.messages : [];
}

/**
 * 读取待处理交互
 * @param {object} rpc RPC 客户端
 * @param {string} threadId 线程 id
 */
export async function readPending(rpc, threadId) {
  // RPC 响应
  const response = await rpc.chat('chat:pendingInteractions', [threadId]).catch(() => null);
  return Array.isArray(response?.items) ? response.items : [];
}

/**
 * 发送一轮并等待助手文本稳定
 * @param {{
 *   rpc: object,
 *   threadId: string,
 *   modelId: string,
 *   prompt: string,
 *   timeoutMs?: number,
 *   stableMs?: number,
 *   onSample?: (text: string, messages: unknown[]) => void,
 *   onPending?: (item: object) => Promise<void> | void,
 * }} options 发送参数
 */
export async function sendAndWait(options) {
  // 超时
  const timeoutMs = options.timeoutMs ?? 180_000;
  // 稳定判定时长
  const stableMs = options.stableMs ?? 2_000;
  // 发送前消息数
  const before = (await readMessages(options.rpc, options.threadId)).length;
  // 发送响应
  const sent = await options.rpc.chat('chat:send', [
    {
      threadId: options.threadId,
      text: options.prompt,
      mode: 'agent',
      modelId: options.modelId,
      streamNonce: `smoke13-${Date.now()}`,
    },
  ]);
  if (sent?.ok !== true) {
    throw new Error(`chat:send 失败: ${safeJson(sent, 400)}`);
  }

  // 最近稳定文本
  let stable = '';
  // 稳定起始时间
  let stableSince = Date.now();
  // 已处理交互 id
  const handled = new Set();
  // 采样文本集合
  const samples = [];
  // 截止时间
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    // 当前消息
    const messages = await readMessages(options.rpc, options.threadId);
    // 本轮新增消息
    const added = messages.slice(before);
    // 最新助手文本
    const text = lastAssistantText(added);
    if (options.onSample) {
      samples.push(text.length);
      options.onSample(text, messages);
    }
    if (text !== stable) {
      stable = text;
      stableSince = Date.now();
    }
    // 待处理交互
    const items = await readPending(options.rpc, options.threadId);
    if (items.length > 0 && options.onPending) {
      for (const item of items) {
        // 交互标识
        const id = isRecord(item) && typeof item.id === 'string' ? item.id : safeJson(item, 80);
        if (handled.has(id)) {
          continue;
        }
        handled.add(id);
        await options.onPending(item);
      }
      await sleep(300);
      continue;
    }
    if (stable && items.length === 0 && Date.now() - stableSince >= stableMs) {
      return { text: stable, messages, samples };
    }
    await sleep(250);
  }
  await options.rpc.chat('chat:abort', [options.threadId]).catch(() => undefined);
  throw new Error(`等待回复超时 ${timeoutMs}ms，最后文本=${stable.slice(0, 160)}`);
}

/** 等待消息中出现压缩标记 */
export async function waitForCompaction(rpc, threadId, timeoutMs = 90_000) {
  return poll(
    () => readMessages(rpc, threadId),
    (messages) => messages.some(hasCompactionMarker),
    timeoutMs,
    1_000,
  );
}

/** 判断单条消息是否携带压缩标记 */
export function hasCompactionMarker(message) {
  if (!isRecord(message)) {
    return false;
  }
  if (isRecord(message.meta) && message.meta.compaction) {
    return true;
  }
  if (message.role !== 'assistant') {
    return false;
  }
  // 消息原始文本
  const raw = typeof message.content === 'string' ? message.content : safeJson(message.content, 2_000);
  return /compact(ed|ion)/i.test(raw) || raw.includes('上下文已压缩') || raw.includes('压缩摘要');
}
