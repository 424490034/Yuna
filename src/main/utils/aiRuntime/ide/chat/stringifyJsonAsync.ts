/**
 * 异步分片 JSON 序列化
 *
 * 大载荷同步 JSON.stringify 会长时间占用主进程事件循环，导致窗口卡死。
 * 本模块按输出字符数分片让出事件循环，输出与 JSON.stringify 等价。
 */

/** 默认分片字符阈值 */
const DEFAULT_CHUNK_CHAR_LIMIT = 64_000;

/** 序列化选项 */
export interface StringifyJsonAsyncOptions {
  /** 累计输出字符达到该阈值时让出事件循环 */
  chunkCharLimit?: number;
  /** 让出事件循环实现（测试注入；缺省 setImmediate） */
  defer?: () => Promise<void> | void;
}

/** 默认让出事件循环 */
function defaultDefer(): Promise<void> {
  return new Promise<void>((resolve) => {
    setImmediate(resolve);
  });
}

/** 递归序列化状态 */
interface SerializeContext {
  /** 已输出片段 */
  chunks: string[];
  /** 当前分片已累计字符数 */
  pendingChars: number;
  /** 分片字符阈值 */
  chunkCharLimit: number;
  /** 让出事件循环 */
  defer: () => Promise<void> | void;
  /** 循环检测栈 */
  stack: Set<object>;
}

/** 追加输出片段并按阈值让出事件循环 */
async function pushChunk(context: SerializeContext, chunk: string): Promise<void> {
  if (!chunk) {
    return;
  }
  context.chunks.push(chunk);
  context.pendingChars += chunk.length;
  if (context.pendingChars >= context.chunkCharLimit) {
    context.pendingChars = 0;
    await context.defer();
  }
}

/** 判定值是否应按 JSON 语义省略（undefined/function/symbol） */
function isOmittable(value: unknown): boolean {
  return value === undefined || typeof value === 'function' || typeof value === 'symbol';
}

/** 序列化原始值（非对象）；不可序列化返回 undefined */
function serializePrimitive(value: unknown): string | undefined {
  if (value === null) {
    return 'null';
  }
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : 'null';
  }
  if (typeof value === 'bigint') {
    throw new TypeError('Do not know how to serialize a BigInt');
  }
  return undefined;
}

/**
 * 递归分片序列化任意值。
 * @param value 待序列化值
 * @param key 属性键（供 toJSON 使用）
 * @param context 序列化上下文
 * @param prefix 仅在值实际被序列化时写入的前缀（逗号/属性名）
 * @returns 是否实际输出了内容（false 表示该值按语义省略）
 */
async function serializeValue(
  value: unknown,
  key: string,
  context: SerializeContext,
  prefix = '',
): Promise<boolean> {
  let current = value;
  if (
    current &&
    typeof current === 'object' &&
    typeof (current as { toJSON?: unknown }).toJSON === 'function'
  ) {
    current = (current as { toJSON: (key: string) => unknown }).toJSON(key);
  }
  if (isOmittable(current)) {
    return false;
  }
  const primitive = serializePrimitive(current);
  if (primitive !== undefined) {
    await pushChunk(context, `${prefix}${primitive}`);
    return true;
  }
  const objectValue = current as object;
  if (context.stack.has(objectValue)) {
    throw new TypeError('Converting circular structure to JSON');
  }
  context.stack.add(objectValue);
  try {
    if (Array.isArray(current)) {
      await pushChunk(context, `${prefix}[`);
      for (let i = 0; i < current.length; i += 1) {
        const itemPrefix = i > 0 ? ',' : '';
        const serialized = await serializeValue(current[i], String(i), context, itemPrefix);
        if (!serialized) {
          await pushChunk(context, `${itemPrefix}null`);
        }
      }
      await pushChunk(context, ']');
      return true;
    }
    await pushChunk(context, `${prefix}{`);
    const record = current as Record<string, unknown>;
    const keys = Object.keys(record);
    let first = true;
    for (const entryKey of keys) {
      const entryPrefix = `${first ? '' : ','}${JSON.stringify(entryKey)}:`;
      const entrySerialized = await serializeValue(record[entryKey], entryKey, context, entryPrefix);
      if (entrySerialized) {
        first = false;
      }
    }
    await pushChunk(context, '}');
    return true;
  } finally {
    context.stack.delete(objectValue);
  }
}

/**
 * 异步分片序列化 JSON 值。
 * @param value 待序列化值
 * @param options 分片选项
 * @returns 与 JSON.stringify 等价的字符串；顶层不可序列化时返回 undefined
 */
export async function stringifyJsonAsync(
  value: unknown,
  options?: StringifyJsonAsyncOptions,
): Promise<string | undefined> {
  const context: SerializeContext = {
    chunks: [],
    pendingChars: 0,
    chunkCharLimit: Math.max(1, options?.chunkCharLimit ?? DEFAULT_CHUNK_CHAR_LIMIT),
    defer: options?.defer ?? defaultDefer,
    stack: new Set<object>(),
  };
  const serialized = await serializeValue(value, '', context);
  return serialized ? context.chunks.join('') : undefined;
}
