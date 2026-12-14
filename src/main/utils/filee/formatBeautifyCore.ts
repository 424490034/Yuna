/**
 * formatBeautifyCore — 内容美化纯核心（无 IO）。
 *
 * 负责：源格式识别与适用性判定、提示词契约、长文本分块、产出结构守卫，
 * 以及把美化后的大纲解析为演示页。模型调用与文件读写由 Service 层完成。
 */

import { extOfPath, normalizeExt } from './formatCleanCore';

/** 可抽取文本的源格式类别 */
export type BeautifySourceKind = 'text' | 'docx' | 'pptx' | 'pdf';

/** 纯文本源扩展名集合 */
const BEAUTIFY_TEXT_SOURCE_EXTS: ReadonlySet<string> = new Set([
  'md',
  'markdown',
  'txt',
  'html',
  'htm',
  'rtf',
  'csv',
  'json',
  'xml',
  'yaml',
  'yml',
  'log',
]);

/** Word 源扩展名集合 */
const BEAUTIFY_DOCX_SOURCE_EXTS: ReadonlySet<string> = new Set(['docx']);

/** 演示文稿源扩展名集合 */
const BEAUTIFY_PPTX_SOURCE_EXTS: ReadonlySet<string> = new Set(['pptx']);

/** PDF 源扩展名集合 */
const BEAUTIFY_PDF_SOURCE_EXTS: ReadonlySet<string> = new Set(['pdf']);

/**
 * 目标格式中不适合做内容重构的扩展名（媒体/归档/字体/可执行文件）。
 * 这些目标本身的转换与正文结构无关，强行美化只会破坏原转换效果。
 */
const BEAUTIFY_SKIP_TARGET_EXTS: ReadonlySet<string> = new Set([
  // info 图片
  'jpg',
  'jpeg',
  'png',
  'gif',
  'bmp',
  'tiff',
  'tif',
  'webp',
  'ico',
  'heic',
  'avif',
  'svg',
  // info 音频
  'mp3',
  'wav',
  'flac',
  'aac',
  'ogg',
  'm4a',
  'wma',
  'opus',
  // info 视频
  'mp4',
  'mkv',
  'avi',
  'mov',
  'wmv',
  'flv',
  'webm',
  'm4v',
  'mpg',
  'mpeg',
  // info 归档
  'zip',
  '7z',
  'rar',
  'tar',
  'gz',
  'bz2',
  'xz',
  'iso',
  'tgz',
  // info 字体与可执行文件
  'ttf',
  'otf',
  'woff',
  'woff2',
  'exe',
  'apk',
  'dmg',
  'msi',
]);

/** 直接本地写出的纯文本目标（无需再走 CLI） */
export const BEAUTIFY_DIRECT_TEXT_TARGET_EXTS: ReadonlySet<string> = new Set([
  'md',
  'markdown',
  'txt',
]);

/** 单段美化输入字符上限（超限分块提炼） */
export const BEAUTIFY_CHUNK_MAX_CHARS = 12_000;

/** 多段大纲合并的输入字符上限（超过时再做一次整合调用） */
export const BEAUTIFY_MERGE_INPUT_MAX_CHARS = 24_000;

/** 整篇美化字符上限（超限跳过，防上下文与成本失控） */
export const BEAUTIFY_TOTAL_MAX_CHARS = 400_000;

/** 演示页数量上限 */
export const BEAUTIFY_MAX_SLIDES = 60;

/** 单页要点数量上限 */
export const BEAUTIFY_MAX_BULLETS_PER_SLIDE = 8;

/** 产出最短字符数（原文足够长时，过短视为异常） */
const BEAUTIFY_MIN_OUTPUT_CHARS = 24;

/** 产出相对原文的最大膨胀比（防止模型扩写编造） */
const BEAUTIFY_MAX_GROWTH_RATIO = 1.8;

/** 按扩展名识别源格式类别，不支持返回 null */
export function resolveBeautifySourceKind(ext: string): BeautifySourceKind | null {
  const normalized = normalizeExt(ext);
  if (BEAUTIFY_TEXT_SOURCE_EXTS.has(normalized)) return 'text';
  if (BEAUTIFY_DOCX_SOURCE_EXTS.has(normalized)) return 'docx';
  if (BEAUTIFY_PPTX_SOURCE_EXTS.has(normalized)) return 'pptx';
  if (BEAUTIFY_PDF_SOURCE_EXTS.has(normalized)) return 'pdf';
  return null;
}

/**
 * 目标格式是否适合做内容美化：
 * 预设名（含 - / _ / 空格）与媒体/归档类目标不适用。
 */
export function isBeautifyTargetSupported(rawTarget: string): boolean {
  const raw = (rawTarget ?? '').trim().toLowerCase();
  if (!raw || raw.includes('/') || raw.includes('\\')) return false;
  if (/[-_\s]/.test(raw)) return false;
  const ext = normalizeExt(raw);
  if (!ext) return false;
  return !BEAUTIFY_SKIP_TARGET_EXTS.has(ext);
}

/** 适用性判定输入 */
export interface BeautifyApplicabilityInput {
  /** 源文件路径 */
  sourcePath: string;
  /** 目标格式（扩展名或预设 id） */
  target: string;
}

/** 适用性判定结论 */
export interface BeautifyApplicability {
  /** 是否适用内容美化 */
  applicable: boolean;
  /** 源格式类别（不适用时仍可能非空） */
  sourceKind: BeautifySourceKind | null;
  /** 归一化目标扩展名 */
  targetExt: string;
}

/** 判定单个转换是否适用内容美化 */
export function resolveBeautifyApplicability(input: BeautifyApplicabilityInput): BeautifyApplicability {
  const sourceKind = resolveBeautifySourceKind(extOfPath(input.sourcePath));
  const targetExt = normalizeExt(input.target);
  return {
    applicable: sourceKind !== null && isBeautifyTargetSupported(input.target),
    sourceKind,
    targetExt,
  };
}

/** 美化系统提示词（按目标格式给出结构约束） */
export function buildBeautifySystemPrompt(targetExt: string): string {
  const target = normalizeExt(targetExt);
  const common = [
    '你是文档内容重构助手，负责把原文提炼为目标格式友好的结构化大纲，而不是逐字保留原文。',
    '硬性要求：',
    '- 只使用原文中的事实、术语、数字与结论，严禁编造或引入原文之外的信息；',
    '- 合并重复表述、去除口水话与无关细节，保留全部关键信息；',
    '- 使用规范 Markdown：标题用 #/##/###，要点用 -，必要处用 1. 有序列表；',
    '- 保持原文语言，不要翻译；',
    '- 不要用 Markdown 代码围栏包裹整篇内容，不要输出解释说明。',
  ];
  if (target === 'pptx' || target === 'ppt') {
    return [
      ...common,
      '输出结构面向演示文稿：',
      '- 第一行用 # 给出演示总标题；',
      '- 每个 ## 二级标题代表一页幻灯片；',
      '- 每页下用 3-6 条 - 要点，单条尽量不超过 40 字；',
      '- 不要输出表格与代码块。',
    ].join('\n');
  }
  return [
    ...common,
    '输出结构面向文档：',
    '- 用 #/##/### 建立清晰层级；',
    '- 每个标题下用要点或短段落概括核心内容；',
    '- 表格与代码仅在原文确有且必须保留时少量保留。',
  ].join('\n');
}

/** 单段美化用户提示词输入 */
export interface BeautifyUserPromptInput {
  /** 原文（或原文分段） */
  text: string;
  /** 源文件扩展名（展示用） */
  ext: string;
  /** 目标扩展名 */
  targetExt: string;
  /** 当前分段下标（0 起，多段时提供） */
  partIndex?: number;
  /** 分段总数（多段时提供） */
  partTotal?: number;
}

/** 单段美化用户提示词 */
export function buildBeautifyUserPrompt(input: BeautifyUserPromptInput): string {
  const target = normalizeExt(input.targetExt).toUpperCase();
  const head =
    input.partTotal && input.partTotal > 1
      ? `请把以下 ${input.ext || '文档'}（第 ${(input.partIndex ?? 0) + 1}/${input.partTotal} 段）提炼为面向 ${target} 的结构化大纲。`
      : `请把以下 ${input.ext || '文档'} 提炼为面向 ${target} 的结构化大纲。`;
  return [head, '----- 原文开始 -----', input.text, '----- 原文结束 -----'].join('\n');
}

/** 多段大纲合并系统提示词 */
export function buildBeautifyMergeSystemPrompt(): string {
  return [
    '你是文档大纲整合器，输入为同一文档多段提炼出的 Markdown 大纲片段。',
    '要求：',
    '- 合并重复主题，保留全部关键事实与数字，不新增原文之外的信息；',
    '- 输出单一、层级清晰的规范 Markdown 大纲；',
    '- 不要用代码围栏包裹整篇内容，只输出大纲正文。',
  ].join('\n');
}

/** 多段大纲合并用户提示词 */
export function buildBeautifyMergeUserPrompt(input: {
  fragments: readonly string[];
  targetExt: string;
}): string {
  const target = normalizeExt(input.targetExt).toUpperCase();
  const body = input.fragments
    .map((fragment, index) => `### 片段 ${index + 1}\n${fragment}`)
    .join('\n\n');
  return [
    `请把以下 ${input.fragments.length} 段大纲合并为一份面向 ${target} 的完整大纲。`,
    '----- 大纲片段开始 -----',
    body,
    '----- 大纲片段结束 -----',
  ].join('\n');
}

/** 按目标格式与输入长度计算输出 token 预算 */
export function resolveBeautifyOutputTokenBudget(textLength: number): number {
  return Math.min(16_000, Math.max(2_048, Math.ceil(textLength * 0.9)));
}

/** 长文本分块（按行边界；单行超限时硬切） */
export function chunkTextForBeautify(text: string): string[] {
  const source = text ?? '';
  if (!source) return [];
  if (source.length <= BEAUTIFY_CHUNK_MAX_CHARS) return [source];
  const chunks: string[] = [];
  let current = '';
  for (const line of source.split(/(?<=\n)/)) {
    if (line.length > BEAUTIFY_CHUNK_MAX_CHARS) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      for (let offset = 0; offset < line.length; offset += BEAUTIFY_CHUNK_MAX_CHARS) {
        chunks.push(line.slice(offset, offset + BEAUTIFY_CHUNK_MAX_CHARS));
      }
      continue;
    }
    if (current.length > 0 && current.length + line.length > BEAUTIFY_CHUNK_MAX_CHARS) {
      chunks.push(current);
      current = '';
    }
    current += line;
  }
  if (current) chunks.push(current);
  return chunks;
}

/** 美化产出守卫结论 */
export interface BeautifyGuardResult {
  /** 是否允许采用美化结果 */
  ok: boolean;
  /** 拒绝原因 */
  reason: string;
  /** 产出与原文长度比 */
  ratio: number;
}

/** 是否包含大纲结构（标题 / 无序列表 / 有序列表） */
function hasOutlineStructure(text: string): boolean {
  return (
    /^\s{0,3}#{1,6}\s+\S/m.test(text) ||
    /^\s{0,3}[-*+]\s+\S/m.test(text) ||
    /^\s{0,3}\d+[.)]\s+\S/m.test(text)
  );
}

/**
 * 美化产出结构守卫：内容允许重构，因此不比对相似度，
 * 只校验非空、有结构、未被整体包裹为代码块、且未异常膨胀。
 */
export function guardBeautifiedMarkdown(input: {
  original: string;
  beautified: string;
}): BeautifyGuardResult {
  const beautified = (input.beautified ?? '').trim();
  if (!beautified) {
    return { ok: false, reason: '美化结果为空', ratio: 0 };
  }
  if (/^\s*```[\s\S]*```\s*$/.test(beautified)) {
    return { ok: false, reason: '输出被整体包裹为代码块', ratio: 0 };
  }
  if (!hasOutlineStructure(beautified)) {
    return { ok: false, reason: '输出缺少大纲结构', ratio: 0 };
  }
  const original = (input.original ?? '').trim();
  const ratio = original.length > 0 ? beautified.length / original.length : 1;
  if (original.length >= BEAUTIFY_MIN_OUTPUT_CHARS && beautified.length < BEAUTIFY_MIN_OUTPUT_CHARS) {
    return { ok: false, reason: `美化结果过短（${beautified.length} 字）`, ratio };
  }
  if (ratio > BEAUTIFY_MAX_GROWTH_RATIO) {
    return { ok: false, reason: `美化结果膨胀过大（${ratio.toFixed(2)}）`, ratio };
  }
  return { ok: true, reason: '', ratio };
}

/** 美化后的演示页 */
export interface BeautifySlide {
  /** 页标题 */
  title: string;
  /** 页要点 */
  bullets: string[];
}

/** 大纲转演示页结论 */
export interface OutlineToSlidesResult {
  /** 演示总标题 */
  title: string;
  /** 演示页列表（至少一页） */
  slides: BeautifySlide[];
}

/** 标题匹配 */
const OUTLINE_HEADING_RE = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/;

/** 无序列表匹配 */
const OUTLINE_BULLET_RE = /^\s{0,3}[-*+]\s+(.+)$/;

/** 有序列表匹配 */
const OUTLINE_NUMBERED_RE = /^\s{0,3}\d+[.)]\s+(.+)$/;

/** 表格分隔行匹配 */
const OUTLINE_TABLE_SEPARATOR_RE = /^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/;

/** 清洗单条要点：去掉行内 Markdown 标记并折叠空白 */
export function cleanSlideBullet(text: string): string {
  return (text ?? '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 把 Markdown 大纲解析为演示页：
 * - 首个 # 作为演示总标题并生成封面页；
 * - 每个 ## / 后续 # 开启一页；
 * - ### 及更深标题并入当前页要点；
 * - 无标题时退化为单页。
 */
export function outlineToSlides(markdown: string, fallbackTitle: string): OutlineToSlidesResult {
  const lines = (markdown ?? '').split(/\r?\n/);
  const slides: BeautifySlide[] = [];
  let title = '';
  let overflow = false;
  let paragraph: string[] = [];

  /** 当前页（超出页数上限后返回 null） */
  const currentSlide = (): BeautifySlide | null => {
    if (overflow || slides.length === 0) return null;
    return slides[slides.length - 1];
  };

  /** 提交段落缓冲到当前页 */
  const flushParagraph = (): void => {
    const text = cleanSlideBullet(paragraph.join(' '));
    paragraph = [];
    if (!text) return;
    const slide = currentSlide();
    if (slide) slide.bullets.push(text);
  };

  /** 新建一页（受页数上限约束） */
  const pushSlide = (slideTitle: string): void => {
    flushParagraph();
    if (slides.length >= BEAUTIFY_MAX_SLIDES) {
      overflow = true;
      return;
    }
    slides.push({ title: cleanSlideBullet(slideTitle), bullets: [] });
  };

  for (const line of lines) {
    if (!line.trim()) {
      flushParagraph();
      continue;
    }
    if (OUTLINE_TABLE_SEPARATOR_RE.test(line) || /^\s*\|.*\|\s*$/.test(line)) {
      // info 演示页不承载表格：把单元格文本并入当前页要点
      const cells = line
        .trim()
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((cell) => cleanSlideBullet(cell))
        .filter(Boolean);
      const slide = currentSlide();
      if (slide && cells.length > 0 && !OUTLINE_TABLE_SEPARATOR_RE.test(line)) {
        slide.bullets.push(cells.join(' / '));
      }
      continue;
    }
    const heading = OUTLINE_HEADING_RE.exec(line);
    if (heading) {
      const level = heading[1].length;
      const text = heading[2].trim();
      if (!title && level === 1) {
        title = cleanSlideBullet(text);
      }
      if (level <= 2 || !title) {
        pushSlide(text);
      } else {
        // info 三级及更深标题作为当前页要点
        flushParagraph();
        const slide = currentSlide();
        if (slide) slide.bullets.push(cleanSlideBullet(text));
      }
      continue;
    }
    const bullet = OUTLINE_BULLET_RE.exec(line) ?? OUTLINE_NUMBERED_RE.exec(line);
    if (bullet) {
      flushParagraph();
      if (!currentSlide()) pushSlide(title || fallbackTitle);
      const text = cleanSlideBullet(bullet[1]);
      const slide = currentSlide();
      if (slide && text) slide.bullets.push(text);
      continue;
    }
    paragraph.push(line.trim());
  }
  flushParagraph();

  // info 无任何页时退化为单页，避免生成失败
  if (slides.length === 0) {
    const body = cleanSlideBullet((markdown ?? '').replace(/^#+\s+/gm, ''));
    slides.push({ title: title || fallbackTitle, bullets: body ? [body] : [] });
  }
  for (const slide of slides) {
    slide.bullets = slide.bullets
      .filter((text) => Boolean(text))
      .slice(0, BEAUTIFY_MAX_BULLETS_PER_SLIDE);
    if (!slide.title) slide.title = fallbackTitle;
  }
  return { title: title || fallbackTitle, slides };
}
