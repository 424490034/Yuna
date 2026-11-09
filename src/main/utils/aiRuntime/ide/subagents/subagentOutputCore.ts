/**
 * subagentOutputCore — 子代理结构化输出解析（纯函数）。
 *
 * 子代理被要求输出 JSON；模型可能包裹 ```json 围栏或前后解释文本，
 * 这里做宽松提取：去围栏 → 整段/数组片段/对象片段依次尝试 JSON.parse；失败返回 null。
 */

/** 去 Markdown 代码围栏（```json ... ``` / ``` ... ```） */
function stripCodeFence(text: string): string {
  const trimmed = text.trim();
  const match = /^```[a-zA-Z0-9_-]*\s*\r?\n([\s\S]*?)\r?\n```$/.exec(trimmed);
  return match ? (match[1] ?? '').trim() : trimmed;
}

/**
 * 从子代理输出文本中提取结构化 JSON。
 * @param text 子代理最终输出
 * @returns 解析后的 JSON 对象/数组；无法解析返回 null
 */
export function parseSubagentStructuredOutput(text: string): unknown {
  if (!text || !text.trim()) {
    return null;
  }
  const body = stripCodeFence(text);
  const tryParse = (candidate: string): unknown => {
    try {
      const parsed = JSON.parse(candidate);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  };
  // info 依次尝试：整段 → 数组片段 → 对象片段（容忍前后解释文本与围栏）
  const candidates: string[] = [body];
  const arrayStart = body.indexOf('[');
  const arrayEnd = body.lastIndexOf(']');
  if (arrayStart >= 0 && arrayEnd > arrayStart) {
    candidates.push(body.slice(arrayStart, arrayEnd + 1));
  }
  const objectStart = body.indexOf('{');
  const objectEnd = body.lastIndexOf('}');
  if (objectStart >= 0 && objectEnd > objectStart) {
    candidates.push(body.slice(objectStart, objectEnd + 1));
  }
  for (const candidate of candidates) {
    const parsed = tryParse(candidate);
    if (parsed !== null) {
      return parsed;
    }
  }
  return null;
}
