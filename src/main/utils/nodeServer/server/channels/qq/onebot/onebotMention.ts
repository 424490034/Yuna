// info OneBot 前导 mention 剥离纯函数（无 IO，命令解析与入站映射共用）

// info 前导 mention 剥离选项
export interface LeadingMentionStripOptions {
  // info 机器人自身账号（保留字段，供后续精确匹配扩展）
  selfId?: string;
  // info 纯文本 @ 别名（仅在别名后紧跟斜杠命令时剥离一次）
  aliases?: string[];
}

// info 剥离开头连续的 mention 占位（@数字 / @全体成员），以及后接斜杠命令的别名前缀
export function stripLeadingMentionPlaceholders(
  text: string,
  options: LeadingMentionStripOptions = {},
): string {
  let result = text.trimStart();
  // info 连续 mention 占位全部剥离
  for (;;) {
    const match = result.match(/^@(?:\d+|全体成员)\s*/);
    if (!match) {
      break;
    }
    result = result.slice(match[0].length).trimStart();
  }
  // info 别名仅在后接斜杠命令时剥离一次，避免误伤普通正文
  for (const alias of options.aliases ?? []) {
    const normalized = alias.trim();
    if (!normalized || !result.startsWith(normalized)) {
      continue;
    }
    const rest = result.slice(normalized.length).trimStart();
    if (rest.startsWith('/')) {
      result = rest;
      break;
    }
  }
  return result;
}
