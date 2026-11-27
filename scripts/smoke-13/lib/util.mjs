// 13 步升级冒烟：通用工具（类型判断、轮询、文本提取、错误摘要）

/** 判断未知值是否为普通对象 */
export function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 延时 */
export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 当前 ISO 时间 */
export function nowIso() {
  return new Date().toISOString();
}

/** 错误转可读文本 */
export function toMessage(error) {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

/**
 * 有界轮询直到谓词成立
 * @template T
 * @param {() => Promise<T>} fn 采样函数
 * @param {(value: T) => boolean} predicate 判定
 * @param {number} timeoutMs 超时
 * @param {number} [intervalMs] 间隔
 * @returns {Promise<T>}
 */
export async function poll(fn, predicate, timeoutMs, intervalMs = 250) {
  // 截止时间
  const deadline = Date.now() + timeoutMs;
  // 最后一次采样
  let last;
  while (Date.now() < deadline) {
    last = await fn();
    if (predicate(last)) {
      return last;
    }
    await sleep(intervalMs);
  }
  throw new Error(`轮询超时 ${timeoutMs}ms，最后值=${safeJson(last)}`);
}

/** 安全序列化，避免大对象撑爆日志 */
export function safeJson(value, max = 300) {
  try {
    return JSON.stringify(value)?.slice(0, max) ?? '';
  } catch {
    return String(value).slice(0, max);
  }
}

/** 提取内容中的纯文本片段（只取 text part，忽略工具结果） */
export function textFromContent(value, output = []) {
  // 字符串可能是 JSON 或原始文本
  if (typeof value === 'string') {
    const text = value;
    try {
      return textFromContent(JSON.parse(text), output);
    } catch {
      if (text.trim()) {
        output.push(text);
      }
      return output;
    }
  }
  // 数组逐项提取
  if (Array.isArray(value)) {
    for (const item of value) {
      textFromContent(item, output);
    }
    return output;
  }
  if (!isRecord(value)) {
    return output;
  }
  // parts 结构只取 text 片段
  if (Array.isArray(value.parts)) {
    for (const part of value.parts) {
      if (isRecord(part) && part.type === 'text' && typeof part.text === 'string') {
        output.push(part.text);
      }
    }
    return output;
  }
  // 常见文本字段
  for (const key of ['text', 'content', 'result']) {
    if (key in value) {
      textFromContent(value[key], output);
    }
  }
  return output;
}

/** 读取最后一条助手文本 */
export function lastAssistantText(messages) {
  // 助手文本列表
  const texts = (Array.isArray(messages) ? messages : [])
    .filter((message) => isRecord(message) && message.role === 'assistant')
    .flatMap((message) => textFromContent(message.content))
    .map((text) => text.trim())
    .filter(Boolean);
  return texts.at(-1) ?? '';
}

/** 读取最后一条用户文本，供 Mock 模型识别用例标记 */
export function lastUserText(body) {
  // 消息列表
  const messages = isRecord(body) && Array.isArray(body.messages) ? body.messages : [];
  // 最后一条用户消息
  const lastUser = [...messages].reverse().find((message) => isRecord(message) && message.role === 'user');
  if (!lastUser) {
    return '';
  }
  return textFromContent(lastUser.content).join('\n');
}

/** 判断消息列表是否包含工具结果（Mock 第二轮判定） */
export function hasToolResult(body) {
  // 消息列表
  const messages = isRecord(body) && Array.isArray(body.messages) ? body.messages : [];
  return messages.some((message) => isRecord(message) && (message.role === 'tool' || message.role === 'tool_result'));
}

/** 截取文本尾部 */
export function tailText(text, max = 4000) {
  const value = String(text ?? '');
  return value.length > max ? value.slice(value.length - max) : value;
}

/** 文件名安全化 */
export function safeSlug(value) {
  return String(value).replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'step';
}
