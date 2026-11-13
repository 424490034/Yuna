/**
 * secretsToolOutputCore — 工具结果载荷脱敏纯函数
 *
 * 工具结果的 output 会随消息回传模型，需与消息正文同口径脱敏：
 * text/error-text 处理字符串正文，json/error-json/content 递归处理全部字符串值。
 */

/** 文本变换签名 */
export type TextTransform = (text: string) => string;

/** 判断是否为可递归遍历的 JSON 容器（数组或普通对象） */
function isJsonContainer(value: unknown): value is Record<string, unknown> | unknown[] {
  return value !== null && typeof value === 'object';
}

/**
 * 递归变换 JSON 值中的全部字符串
 *
 * 未命中子树保持原引用，命中后才复制容器。
 *
 * @param value JSON 值
 * @param transform 文本变换
 * @returns 变换结果（无变化时返回原引用）
 */
function transformJsonStrings(value: unknown, transform: TextTransform): unknown {
  if (typeof value === 'string') {
    return transform(value);
  }
  if (Array.isArray(value)) {
    let changed = false;
    const next = value.map((item) => {
      const transformed = transformJsonStrings(item, transform);
      if (transformed !== item) {
        changed = true;
      }
      return transformed;
    });
    return changed ? next : value;
  }
  if (!isJsonContainer(value)) {
    return value;
  }
  const source = value as Record<string, unknown>;
  let changed = false;
  const next: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(source)) {
    const transformed = transformJsonStrings(item, transform);
    if (transformed !== item) {
      changed = true;
    }
    next[key] = transformed;
  }
  return changed ? next : value;
}

/**
 * 按工具结果 output 形状变换文本载体
 *
 * 覆盖 AI SDK 的 text/error-text/json/error-json/content/execution-denied 形状，
 * 并兼容无 type 且 value 为字符串的旧调用形状。
 *
 * @param output 工具结果 output
 * @param transform 文本变换
 * @returns 变换后的 output（无变化时返回原引用）
 */
export function transformToolResultOutput(output: unknown, transform: TextTransform): unknown {
  if (typeof output === 'string') {
    return transform(output);
  }
  if (!isJsonContainer(output) || Array.isArray(output)) {
    return output;
  }
  const record = output as Record<string, unknown>;
  const type = typeof record.type === 'string' ? record.type : '';
  // info 文本型输出：value 即模型可见正文
  if ((type === 'text' || type === 'error-text') && typeof record.value === 'string') {
    const transformed = transform(record.value);
    return transformed === record.value ? output : { ...record, value: transformed };
  }
  // info 结构化输出：递归处理全部字符串值，覆盖嵌套敏感字段
  if (
    (type === 'json' || type === 'error-json' || type === 'content') &&
    isJsonContainer(record.value)
  ) {
    const transformed = transformJsonStrings(record.value, transform);
    return transformed === record.value ? output : { ...record, value: transformed };
  }
  // info 拒绝原因：模型可见的文本载体
  if (type === 'execution-denied' && typeof record.reason === 'string') {
    const transformed = transform(record.reason);
    return transformed === record.reason ? output : { ...record, reason: transformed };
  }
  // info 兼容旧形状：无 type 但 value 为字符串
  if (typeof record.value === 'string') {
    const transformed = transform(record.value);
    return transformed === record.value ? output : { ...record, value: transformed };
  }
  return output;
}
