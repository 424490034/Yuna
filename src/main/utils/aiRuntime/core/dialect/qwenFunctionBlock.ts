/**
 * Qwen 聊天模板工具调用自愈。
 *
 * 口径：
 * - 解析单数 `<tool_call>` 内的 `<function=name><parameter=key>value</parameter></function>` 块；
 * - 参数正文按分隔符字面读取，不做 HTML 转义（`<br/>` 等不会误造幻影调用）；
 * - 字符串类型参数按调用方声明逐字保留，其余值可解析为 JSON 时取其解析值，否则保留原文；
 * - 一个区段内的多个函数块全部产出。
 */

/** 解析出的函数调用（参数为对象） */
export interface QwenFunctionCall {
  /** 工具名 */
  name: string;
  /** 参数对象 */
  args: Record<string, unknown>;
}

/** 字符串参数查询器：按工具名返回该工具全部字符串类型参数名 */
export type QwenStringArgsResolver = (toolName: string) => ReadonlySet<string>;

/** 函数块匹配（名字紧跟 `=`，闭合标签可能回写名字） */
const FUNCTION_BLOCK = /<function=([^<>=\s]+)>([\s\S]*?)<\/function(?:=[^>]*)?>/g;

/** 参数块匹配（参数正文按分隔符字面读取） */
const PARAMETER_BLOCK = /<parameter=([^<>=\s]+)>([\s\S]*?)<\/parameter>/g;

/** 判断调用体是否含 Qwen 函数块标记 */
export function hasQwenFunctionBlock(body: string): boolean {
  return body.includes('<function=');
}

/**
 * 解码标量值：可解析为 JSON 则取解析值，否则保留原文；
 * 空正文返回去空白后的空串。
 */
function decodeValue(raw: string): unknown {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return trimmed;
  }
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return raw;
  }
}

/**
 * 解析 Qwen 函数块（可能多个）。
 *
 * @param body 调用体中 `<function=…>` 起的内容
 * @param stringArgs 字符串参数查询器（缺省不区分类型，全部尝试 JSON 解码）
 * @returns 解析出的调用数组；无匹配返回空数组
 */
export function parseQwenFunctionBlocks(
  body: string,
  stringArgs: QwenStringArgsResolver = () => new Set<string>(),
): QwenFunctionCall[] {
  const calls: QwenFunctionCall[] = [];
  for (const block of body.matchAll(FUNCTION_BLOCK)) {
    const name = block[1];
    if (!name) {
      continue;
    }
    const args: Record<string, unknown> = {};
    const stringKeys = stringArgs(name);
    for (const [, key, raw = ''] of (block[2] ?? '').matchAll(PARAMETER_BLOCK)) {
      if (!key) {
        continue;
      }
      // info 模板把值写在标签之间的独立行，剥掉首尾各一个换行符还原模型本意
      const value = raw.replace(/^\r?\n/, '').replace(/\r?\n$/, '');
      args[key] = stringKeys.has(key) ? value : decodeValue(value);
    }
    calls.push({ name, args });
  }
  return calls;
}
