// info JSONL 行分隔符转义核心：JSON.stringify 会原样保留 NEL/LINE SEPARATOR/PARAGRAPH SEPARATOR
// info 按行读取的外部消费者（如 Python str.splitlines 语义）会把它们当成换行，切断一帧

/** 需要转义的行/段分隔符（U+0085 / U+2028 / U+2029） */
const JSON_LINE_BREAKERS = /[\u0085\u2028\u2029]/g;

/**
 * 将已序列化 JSON 中的行/段分隔符改写为等值 `\u` 转义。
 * @param json 已序列化 JSON 文本
 * @returns 转义后文本；不含上述字符时原样返回
 */
export function escapeJsonLineBreakers(json: string): string {
  return json.replace(JSON_LINE_BREAKERS, (char) => {
    if (char === '\u0085') return '\\u0085';
    if (char === '\u2028') return '\\u2028';
    return '\\u2029';
  });
}

/**
 * 序列化一条 JSONL 记录（不含尾随换行），并转义行/段分隔符，保证一帧一行。
 * @param value 待序列化值
 * @returns 单行 JSON 文本
 */
export function stringifyJsonLine(value: unknown): string {
  const json = JSON.stringify(value);
  if (json === undefined) {
    throw new TypeError('value is not JSON-serializable');
  }
  return escapeJsonLineBreakers(json);
}
