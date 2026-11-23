/**
 * magicPromptCore — magic 编辑的辅助模型提示词。
 *
 * 系统提示约束模型只输出逐行 JSON 操作；请求提示给出带行号文件视图、
 * 自然语言改动，以及上一轮被拒绝的回复与原因，供模型自我修正。
 */

/** 辅助模型系统提示：只产出逐行 JSON 操作 */
export const MAGIC_APPLY_SYSTEM_PROMPT = `You turn a described change into line operations on a numbered file. Reply with JSON arrays only, one operation per line, nothing else.

Operations; numbers are the line numbers shown in the file:

\`\`\`text
["delete", first, last]                  delete lines first..last
["replace", first, last, "text"]         replace lines first..last with whole new lines, indentation included
["sub", line, "old", "new"]              in that one line, replace every "old" with "new"
["sub", "all", "old", "new"]             in the whole file, replace every "old" with "new"
["insert", "before", line, "text"]       add new lines before a line ("after" adds them after it)
["move", first, last, "before", line]    move lines first..last to just before a line ("after": just after it)
["swap", first, last, first2, last2]     exchange two ranges; blank lines at their edges stay in place
["indent", first, last, 2]               add 2 spaces (or "tab") to lines first..last
["dedent", first, last, 2]               remove 2 spaces (or "tab") from lines first..last
\`\`\`

- For one line, first and last are the same number.
- In text, \`\\n\` separates lines; \`""\` is one blank line.
- Never retype a line you can keep: use \`sub\` to change part of a line, and \`move\`, \`swap\`, \`indent\`, \`dedent\` for lines that keep their text.
- A block's first line shows its span, like \`12-20\`: delete, move or swap the block with those two numbers. Blank lines between blocks are kept as separators; leave them out of ranges.
- Number every operation against the original file; no two operations touch the same line.
- Change nothing that was not asked.

Example, for "rename every \`cnt\` to \`count\`, change \`limit = 5\` to \`limit = 10\` on line 7, and put the \`reset()\` function before \`run()\`", where \`reset()\` shows \`12-20\` and \`run()\` starts on line 3:

\`\`\`text
["sub", "all", "cnt", "count"]
["sub", 7, "5", "10"]
["move", 12, 20, "before", 3]
\`\`\`

Cannot find what the change names? Reply \`CANNOT: <reason>\`.`;

/** 构建一次请求的选项 */
export interface MagicApplyRequestOptions {
  /** 目标文件路径（用于提示展示） */
  path: string;
  /** 带行号的文件视图文本 */
  file: string;
  /** 视图是否为省略后的摘要 */
  partial: boolean;
  /** 自然语言改动 */
  change: string;
  /** 上一轮被拒绝的回复（首轮缺省） */
  previous?: string;
  /** 上一轮拒绝原因（首轮缺省） */
  rejection?: string;
}

/** 构建辅助模型请求正文（含上一轮拒绝反馈） */
export function buildMagicApplyRequest(options: MagicApplyRequestOptions): string {
  const head = `File \`${options.path}\`. Each line is shown as its number, a tab, then its text; the number and the tab are not part of the file. A line that opens a block shows the block's first and last line instead of its number: \`20-49\` opens a block that ends on line 49.`;
  const partial = options.partial
    ? '`⋮` marks omitted lines. If the change needs omitted lines, reply `CANNOT: <what is missing>`.'
    : '';
  const parts = [head];
  if (partial) {
    parts.push(partial);
  }
  parts.push(`<file>\n${options.file}\n</file>`, `Change to make:\n\n${options.change}`);
  if (options.previous !== undefined) {
    const rejection = options.rejection ?? '';
    parts.push(
      [
        'Your previous reply was rejected and nothing was applied.',
        '',
        `<reply>\n${options.previous}\n</reply>`,
        '',
        `<rejection>\n${rejection}\n</rejection>`,
        '',
        'Reply again with all the corrected operations.',
      ].join('\n'),
    );
  }
  return parts.join('\n\n');
}
