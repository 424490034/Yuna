/**
 * 将标准 Markdown 转换为 Slack mrkdwn 格式
 *
 * 关键差异：
 * - 粗体: **text**  ->  *text*
 * - 斜体: *text*   ->  _text_
 * - 删除线: ~~text~~ ->  ~text~
 * - 链接: [text](url) -> <url|text>
 * - 标题: # text   ->  *text* (粗体替代)
 *
 * 代码块和内联代码保留原样
 */

type Segment = { type: 'code'; text: string } | { type: 'text'; text: string };

function splitCodeSegments(input: string): Segment[] {
  const segments: Segment[] = [];
  const codePattern = /(```[\s\S]*?```|`[^`\n]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = codePattern.exec(input)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: 'text', text: input.slice(lastIndex, match.index) });
    }
    segments.push({ type: 'code', text: match[0] });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < input.length) {
    segments.push({ type: 'text', text: input.slice(lastIndex) });
  }

  return segments;
}

function convertTextSegment(text: string): string {
  // 链接: [text](url) -> <url|text>
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<$2|$1>');

  // 粗体 + 斜体: 先提取粗体占位符，避免 * 冲突
  const boldSpans: string[] = [];
  text = text.replace(/\*\*(.+?)\*\*/g, (_, content: string) => {
    const idx = boldSpans.length;
    boldSpans.push(content);
    return `%%BOLD_${idx}%%`;
  });

  // 斜体: *text* -> _text_
  text = text.replace(/\*(.+?)\*/g, '_$1_');

  // 恢复粗体占位符 -> *text*
  text = text.replace(/%%BOLD_(\d+)%%/g, (_, idx: string) => `*${boldSpans[Number(idx)]}*`);

  // 删除线: ~~text~~ -> ~text~
  text = text.replace(/~~(.+?)~~/g, '~$1~');

  // 标题: # 开头的行 -> 粗体
  text = text.replace(/^#{1,6}\s+(.+)$/gm, '*$1*');

  return text;
}

/**
 * 将标准 Markdown 文本转换为 Slack mrkdwn 格式
 * 保留代码块和内联代码不变
 */
export function toSlackMarkdown(markdown: string): string {
  if (!markdown) return markdown;
  const segments = splitCodeSegments(markdown);
  return segments.map((s) => (s.type === 'code' ? s.text : convertTextSegment(s.text))).join('');
}