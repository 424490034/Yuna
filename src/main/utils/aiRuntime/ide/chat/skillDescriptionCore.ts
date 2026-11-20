/**
 * skillDescriptionCore — 技能描述提取与清洗纯核心。
 * 优先使用 frontmatter description；缺失时取正文首个非标题段落，
 * 统一去除标题行、空行与块标量标记，并限制为单行短描述。
 */

/** 单行描述最大长度 */
export const SKILL_DESCRIPTION_MAX_CHARS = 140;

/** 词边界回退下限：过短的词边界会丢弃过多内容，改按预算截断 */
export const SKILL_DESCRIPTION_MIN_WORD_CUT = 40;

/** Markdown ATX 标题行 */
const HEADING_LINE_RE = /^\s{0,3}#{1,6}\s+/;

/** 裸块标量标记行 */
const BLOCK_SCALAR_MARKER_RE = /^[|>][+-]?$/;

/** 代码围栏行 */
const FENCE_LINE_RE = /^\s*(?:```|~~~)/;

/** 归一化换行 */
function normalizeNewlines(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

/** 折叠为单行并压缩空白 */
function toSingleLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * 截断描述到指定预算（有空格时回退到最后一个词边界，不截半个英文词）
 *
 * CJK 等无空格文本按预算截断；词边界过早（如 CJK 中夹一个英文词）
 * 时回退预算截断，避免丢弃过多内容。
 *
 * @param text 已折叠为单行的描述
 * @param maxChars 最大字符数（含省略号）
 * @returns 截断后的描述
 */
export function truncateSkillDescription(
  text: string,
  maxChars: number = SKILL_DESCRIPTION_MAX_CHARS,
): string {
  const limit = Math.max(1, Math.floor(maxChars));
  if (text.length <= limit) {
    return text;
  }
  const boundary = text.slice(0, Math.max(0, limit - 1));
  const space = boundary.lastIndexOf(' ');
  const cut = space >= SKILL_DESCRIPTION_MIN_WORD_CUT ? boundary.slice(0, space) : boundary;
  return `${cut.trimEnd()}…`;
}

/** 截断到单行长度上限（有空格时回退到最后一个词边界，不截半个词） */
function truncateDescription(text: string): string {
  return truncateSkillDescription(text, SKILL_DESCRIPTION_MAX_CHARS);
}

/** 判断是否为应跳过的结构行 */
function isStructuralLine(line: string): boolean {
  const trimmed = line.trim();
  return (
    trimmed.length === 0 ||
    HEADING_LINE_RE.test(trimmed) ||
    BLOCK_SCALAR_MARKER_RE.test(trimmed) ||
    FENCE_LINE_RE.test(trimmed)
  );
}

/**
 * 清洗描述文本：去掉标题行、空行、块标量标记与代码围栏，折叠为单行。
 * @param raw 原始描述
 * @returns 清洗后的描述；无有效文本返回空串
 */
export function sanitizeSkillDescription(raw?: string): string {
  const text = normalizeNewlines(raw ?? '').trim();
  if (!text) {
    return '';
  }
  const contentLines = text
    .split('\n')
    .filter((line) => !isStructuralLine(line))
    .map((line) => line.trim());
  if (contentLines.length === 0) {
    return '';
  }
  return truncateDescription(toSingleLine(contentLines.join(' ')));
}

/**
 * 从正文提取首个非标题段落：标题行与空行不参与描述。
 * @param body 技能正文（应已剥离 frontmatter）
 * @returns 单行描述；无有效正文返回空串
 */
export function deriveSkillDescriptionFromBody(body?: string): string {
  const lines = normalizeNewlines(body ?? '').split('\n');
  const paragraph: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (paragraph.length > 0) {
        break;
      }
      continue;
    }
    if (HEADING_LINE_RE.test(trimmed) || BLOCK_SCALAR_MARKER_RE.test(trimmed)) {
      if (paragraph.length > 0) {
        break;
      }
      continue;
    }
    if (FENCE_LINE_RE.test(trimmed)) {
      if (paragraph.length > 0) {
        break;
      }
      continue;
    }
    paragraph.push(trimmed);
  }
  return truncateDescription(toSingleLine(paragraph.join(' ')));
}

/**
 * 解析技能描述：优先 frontmatter description，缺失时回退正文首个非标题段落。
 * @param input 描述与正文
 * @returns 单行描述；均无有效文本返回空串
 */
export function resolveSkillDescription(input: {
  description?: string;
  body?: string;
}): string {
  const description = sanitizeSkillDescription(input.description);
  if (description) {
    return description;
  }
  return deriveSkillDescriptionFromBody(input.body);
}
