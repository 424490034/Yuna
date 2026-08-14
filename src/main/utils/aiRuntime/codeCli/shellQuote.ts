// info shell 引用与转义 helper（POSIX 引用 / cmd 批处理转义 / 模型 id 安全校验）

/** 单引号包裹任意字符串为单个 POSIX shell token（标准 '\'' 惯用法） */
export function posixQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** 转义嵌入 POSIX 双引号上下文的字符 */
export function escapeForDoubleQuotes(str: string): string {
  return str
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\$/g, '\\$')
    .replace(/`/g, '\\`');
}

/** 模型 id 安全正则（仅允许精选字符，防止 shell 注入） */
const SAFE_MODEL_ID = /^[A-Za-z0-9._:/@+-]+$/;

export function isShellSafeModelId(model: string): boolean {
  return SAFE_MODEL_ID.test(model);
}

/** 转义文本用于 cmd 批处理（处理 cmd 全部元字符与换行，防注入） */
export function escapeBatchText(text: string): string {
  if (!text) return '';
  return text
    .replace(/\^/g, '^^')
    .replace(/%/g, '%%')
    .replace(/&/g, '^&')
    .replace(/\|/g, '^|')
    .replace(/>/g, '^>')
    .replace(/</g, '^<')
    .replace(/"/g, '""')
    .replace(/\r\n/g, ' ')
    .replace(/\n/g, ' ');
}
