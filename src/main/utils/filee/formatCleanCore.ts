/**
 * formatCleanCore — 格式清洗纯核心（无 IO）。
 *
 * 负责：按扩展名判定清洗阶段（前置/后置）、清洗模式（同格式/转 Markdown）、
 * 提示词契约、内容保真守卫与长文本分块。模型调用与文件读写由 Service 层完成。
 */

/** 清洗阶段 */
export type FormatCleanStage = 'pre' | 'post' | 'none';

/** 清洗模式：same-format（保持原格式）/ markdown（输出规范 Markdown） */
export type FormatCleanMode = 'same-format' | 'markdown';

/** 可做前置清洗的文本源格式 */
export const CLEAN_TEXT_SOURCE_EXTS: ReadonlySet<string> = new Set([
  'md',
  'markdown',
  'txt',
  'html',
  'htm',
]);

/** 可做后置清洗的文本目标格式 */
export const CLEAN_TEXT_TARGET_EXTS: ReadonlySet<string> = new Set([
  'md',
  'markdown',
  'txt',
  'html',
  'htm',
]);

/** 可做后置清洗的文档目标格式（二进制，需重建） */
export const CLEAN_DOCX_TARGET_EXTS: ReadonlySet<string> = new Set(['docx']);

/** 单次清洗输入字符上限（超限分块；HTML 不分块） */
export const CLEAN_CHUNK_MAX_CHARS = 8_000;

/** 整篇清洗字符上限（超限跳过，防上下文与成本失控） */
export const CLEAN_TOTAL_MAX_CHARS = 200_000;

/** HTML 单块上限（HTML 不分块，超限跳过） */
export const CLEAN_HTML_MAX_CHARS = 50_000;

/** 归一扩展名：小写、去点、去查询串 */
export function normalizeExt(raw: string): string {
  const value = (raw ?? '').trim().toLowerCase();
  const dot = value.lastIndexOf('.');
  const ext = dot >= 0 ? value.slice(dot + 1) : value;
  return ext.replace(/[^a-z0-9]/g, '');
}

/** 从文件路径取扩展名（无扩展名返回空串） */
export function extOfPath(filePath: string): string {
  const base = (filePath ?? '').split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
}

/** 阶段判定输入 */
export interface FormatCleanStageInput {
  /** 源文件路径 */
  sourcePath: string;
  /** 目标格式（扩展名或预设 id） */
  target: string;
}

/** 阶段判定结论 */
export interface FormatCleanStageDecision {
  /** 清洗阶段 */
  stage: FormatCleanStage;
  /** 清洗模式（stage 为 none 时无意义） */
  mode: FormatCleanMode;
}

/**
 * 按扩展名判定清洗阶段：
 * - 文本源（md/txt/html/rtf）→ 前置清洗（保持源格式）；
 * - 二进制源 → 文本目标后置清洗（保持目标格式）；
 * - 二进制源 → docx 目标后置清洗（输出 Markdown 后重建 docx）；
 * - 其余（图片/音视频/压缩包/预设）不清洗。
 */
export function resolveFormatCleanStage(input: FormatCleanStageInput): FormatCleanStageDecision {
  const sourceExt = extOfPath(input.sourcePath);
  const targetExt = normalizeExt(input.target);
  if (CLEAN_TEXT_SOURCE_EXTS.has(sourceExt)) {
    return { stage: 'pre', mode: 'same-format' };
  }
  if (CLEAN_TEXT_TARGET_EXTS.has(targetExt)) {
    return { stage: 'post', mode: 'same-format' };
  }
  if (CLEAN_DOCX_TARGET_EXTS.has(targetExt)) {
    return { stage: 'post', mode: 'markdown' };
  }
  return { stage: 'none', mode: 'same-format' };
}

/** 清洗系统提示词 */
export function buildFormatCleanSystemPrompt(mode: FormatCleanMode): string {
  const common = [
    '你是文档格式清洗器，只做格式规范化，绝不改写内容。',
    '硬性要求：',
    '- 不新增、删除、改写、翻译、总结任何文字内容；',
    '- 只调整空白、换行、段落、标题层级、列表符号、表格分隔、标点全半角等格式；',
    '- 保留代码块、链接、图片引用、脚注与原有语义；',
    '- 无法在不改动内容的前提下改善格式时，原样返回输入；',
    '- 只输出清洗后的文档正文，不要解释、不要 Markdown 代码围栏包裹整篇。',
  ];
  if (mode === 'markdown') {
    return [
      ...common,
      '输出格式：规范 Markdown（标题用 #，列表用 - 或 1.，表格用管道表格，段落空行分隔）。',
    ].join('\n');
  }
  return [...common, '输出格式：与输入完全相同的文档格式（Markdown 仍是 Markdown，HTML 仍是 HTML，纯文本仍是纯文本）。'].join(
    '\n',
  );
}

/** 清洗用户提示词输入 */
export interface FormatCleanPromptInput {
  /** 清洗模式 */
  mode: FormatCleanMode;
  /** 文档扩展名（展示用） */
  ext: string;
  /** 待清洗文本 */
  text: string;
}

/** 清洗用户提示词 */
export function buildFormatCleanUserPrompt(input: FormatCleanPromptInput): string {
  return [
    `请清洗以下 ${input.ext || '文档'} 的格式，保持内容完全不变。`,
    '----- 原文开始 -----',
    input.text,
    '----- 原文结束 -----',
  ].join('\n');
}

/** 去掉 HTML 标签（内容比对用） */
export function stripHtmlTags(text: string): string {
  return (text ?? '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
}

/** 去掉 Markdown 结构标记（内容比对用；保留代码块、链接与图片替代文本） */
export function stripMarkdownMarkers(text: string): string {
  return (text ?? '')
    .replace(/```[^\n]*\n?([\s\S]*?)```/g, ' $1 ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, ' $1 ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, ' $1 ')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s{0,3}[-*+]\s+/gm, '')
    .replace(/^\s{0,3}\d+[.)]\s+/gm, '')
    .replace(/\|/g, ' ');
}

/** 内容归一：去 Markdown/HTML 结构标记、折叠空白（大小写视为内容，保留） */
export function normalizeForCompare(text: string, _mode: FormatCleanMode): string {
  return stripHtmlTags(stripMarkdownMarkers(text))
    .replace(/\s+/g, ' ')
    .trim();
}

/** 字符二元组集合（中文/英文通用的相似度素材） */
function charBigrams(text: string): Map<string, number> {
  const map = new Map<string, number>();
  for (let index = 0; index + 1 < text.length; index += 1) {
    const gram = text.slice(index, index + 2);
    map.set(gram, (map.get(gram) ?? 0) + 1);
  }
  return map;
}

/** Dice 相似度（0-1） */
export function diceSimilarity(left: string, right: string): number {
  if (!left && !right) {
    return 1;
  }
  if (!left || !right) {
    return 0;
  }
  const a = charBigrams(left);
  const b = charBigrams(right);
  let overlap = 0;
  let total = 0;
  for (const [gram, count] of a) {
    total += count;
    overlap += Math.min(count, b.get(gram) ?? 0);
  }
  for (const count of b.values()) {
    total += count;
  }
  return total === 0 ? 1 : (2 * overlap) / total;
}

/** 内容保真守卫结论 */
export interface FormatCleanGuardResult {
  /** 是否允许采用清洗结果 */
  ok: boolean;
  /** 拒绝原因 */
  reason: string;
  /** 内容相似度（0-1） */
  similarity: number;
}

/** 内容保真阈值：低于该相似度视为改动了内容 */
export const CLEAN_MIN_SIMILARITY = 0.85;

/**
 * 内容保真守卫：清洗结果不得显著改变正文。
 * 规则：非空 + 字符数比例 0.6-1.6 + 归一内容 Dice 相似度 >= 阈值。
 */
export function guardCleanedText(input: {
  original: string;
  cleaned: string;
  mode: FormatCleanMode;
  ext?: string;
}): FormatCleanGuardResult {
  const cleaned = (input.cleaned ?? '').trim();
  if (!cleaned) {
    return { ok: false, reason: '清洗结果为空', similarity: 0 };
  }
  const ext = normalizeExt(input.ext ?? '');
  // info 格式形态守卫：HTML 必须仍有标签；Markdown 不得整体被代码围栏包裹
  if ((ext === 'html' || ext === 'htm') && /<[a-z][\s\S]*>/i.test(input.original) && !/<[a-z][\s\S]*>/i.test(cleaned)) {
    return { ok: false, reason: '输出不再是 HTML', similarity: 0 };
  }
  if ((input.mode === 'markdown' || ext === 'md' || ext === 'markdown') && /^\s*```[\s\S]*```\s*$/.test(cleaned)) {
    return { ok: false, reason: '输出被整体包裹为代码块', similarity: 0 };
  }
  const originalNorm = normalizeForCompare(input.original, input.mode);
  const cleanedNorm = normalizeForCompare(cleaned, input.mode);
  if (!originalNorm) {
    return { ok: true, reason: '原文为空', similarity: 1 };
  }
  const ratio = cleanedNorm.length / Math.max(1, originalNorm.length);
  if (ratio < 0.6 || ratio > 1.6) {
    return { ok: false, reason: `正文长度变化过大（${ratio.toFixed(2)}）`, similarity: 0 };
  }
  const similarity = diceSimilarity(originalNorm, cleanedNorm);
  if (similarity < CLEAN_MIN_SIMILARITY) {
    return {
      ok: false,
      reason: `正文相似度过低（${similarity.toFixed(2)}）`,
      similarity,
    };
  }
  return { ok: true, reason: '', similarity };
}

/** 长文本分块（按行边界，尽量不拆散段）；HTML 不分块（超限由调用方跳过） */
export function chunkTextForClean(text: string, _mode: FormatCleanMode): string[] {
  const source = text ?? '';
  // info HTML 含标签，按行切块会拆散跨行标签，保持单块
  if (/<[a-z][\s\S]*>/i.test(source)) {
    return source.length > 0 ? [source] : [];
  }
  return splitByLines(source);
}

/** 按行累计分块，块间不丢换行 */
function splitByLines(text: string): string[] {
  if (text.length <= CLEAN_CHUNK_MAX_CHARS) {
    return text.length > 0 ? [text] : [];
  }
  const lines = text.split(/(?<=\n)/);
  const chunks: string[] = [];
  let current = '';
  for (const line of lines) {
    if (current.length > 0 && current.length + line.length > CLEAN_CHUNK_MAX_CHARS) {
      chunks.push(current);
      current = '';
    }
    current += line;
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}
