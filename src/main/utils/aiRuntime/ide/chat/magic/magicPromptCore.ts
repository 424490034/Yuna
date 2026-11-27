/**
 * magicPromptCore — magic 编辑的辅助模型提示词。
 *
 * 系统提示约定模型只能通过 replace/read/search 工具修改内存草稿，
 * 完成后回复 DONE；无法完成时回复 CANNOT。与真实文件无关，最终提交由上层完成。
 */

/** 辅助模型系统提示：只允许草稿工具调用 */
export const MAGIC_APPLY_SYSTEM_PROMPT = `Apply every requested change to the in-memory draft of one file. Reply exactly \`DONE\` when all changes are applied.

Tools (emit one JSON object per call, or a JSON array of them; a fenced block is fine):

\`\`\`json
{"name":"replace","arguments":{"old_string":"exact draft text","new_string":"replacement"}}
{"name":"read","arguments":{"start_line":1,"end_line":20}}
{"name":"search","arguments":{"query":"literal fragment"}}
\`\`\`

- \`replace\`: copy a unique \`old_string\` from the current draft, including its whitespace but not the \`N│\` prefix. Set \`new_string\` to the replacement, or \`""\` to delete. Calls run in order.
- \`read\`: get numbered lines from the current draft. \`search\`: find a literal fragment.
- When a replacement fails, inspect the draft and correct it. Earlier successful replacements are still in the draft.
- Write requested new code and leave unrelated code alone.
- If you cannot complete the change, reply \`CANNOT: <reason>\` to discard the draft.`;

/** 单次请求选项 */
export interface MagicApplyRequestOptions {
  /** 目标文件路径，仅用于展示 */
  path: string;
  /** 带行号的文件视图文本 */
  file: string;
  /** 视图是否为省略摘要 */
  partial: boolean;
  /** 自然语言改动 */
  change: string;
  /** 文件总行数（可选） */
  totalLines?: number;
}

/** 构造辅助模型首轮请求 */
export function buildMagicApplyRequest(options: MagicApplyRequestOptions): string {
  const total = options.totalLines !== undefined ? ` (${options.totalLines} lines)` : '';
  const head = `File \`${options.path}\`${total}. In \`N│text\`, only the text after \`│\` is part of the file.`;
  const partial = options.partial
    ? '`⋮` marks omitted lines. Use `read` or `search` if you need to inspect an omitted part of the file.'
    : '';
  const parts = [head];
  if (partial) {
    parts.push(partial);
  }
  parts.push(`<file>\n${options.file}\n</file>`, `Change to make:\n\n${options.change}`);
  return parts.join('\n\n');
}

/** 构造一轮反馈（追加在对话记录之后） */
export function buildMagicFeedback(input: {
  /** 回复被输出长度截断 */
  truncated?: boolean;
  /** 语法诊断文本 */
  syntax?: string;
  /** 至少一次 replace 失败 */
  failed?: boolean;
  /** 回复看起来像调用但无法解析 */
  callFormat?: boolean;
}): string {
  if (input.truncated) {
    return 'The last response hit the output limit. Use smaller `replace` calls, one section at a time.';
  }
  if (input.syntax) {
    return `The draft no longer parses. ${input.syntax}\nUse \`read\` and \`replace\` to repair the draft; successful edits are still in it.`;
  }
  if (input.callFormat) {
    return 'Use one JSON object per tool call, for example {"name":"read","arguments":{"start_line":1,"end_line":5}}.';
  }
  if (input.failed) {
    return 'At least one replacement failed. Correct the failed change in the draft before replying `DONE`.';
  }
  return 'Apply the requested changes with `replace` before replying `DONE`. Use `read` or `search` if needed.';
}
