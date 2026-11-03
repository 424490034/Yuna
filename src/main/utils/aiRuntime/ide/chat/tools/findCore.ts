/**
 * findCore — 语义检索（find）的纯算法核心：查询词法化、IDF 加权、候选文件排序、
 * 分窗打分与窗口选取。无 IO、无模型调用，便于确定性单测。
 *
 * 设计取向（级联思路）：不建索引，每次调用实时扫描。词法先验先把候选文件从全仓
 * 收敛到前 N 个，再按字节窗口切分给出可直接 read 的行区间。分数是「相对词法相关度」
 * 而不是概率——没有判定模型时不得伪造概率语义，低于阈值只能是弱证据。
 */

/** 词干化后缀（去复数/进行时/过去式；仅当词干长度不小于 4 时生效） */
const FIND_STEM_SUFFIXES = ['ing', 'ed', 'es', 's'] as const;

/** 词干化保留的最小词干长度 */
const FIND_MIN_STEM_LENGTH = 4;

/** 关键词最小字节长度（过短词噪声大） */
const FIND_MIN_KEYWORD_BYTES = 3;

/**
 * 描述性停用词：功能词与泛化名词，出现在查询里不代表实现位置。
 * 仅在词法排序阶段剔除，不影响调用方显式传入的关键词。
 */
const FIND_STOPWORDS: ReadonlySet<string> = new Set([
  'the',
  'a',
  'an',
  'and',
  'or',
  'to',
  'is',
  'are',
  'be',
  'when',
  'where',
  'how',
  'that',
  'this',
  'of',
  'in',
  'on',
  'at',
  'for',
  'with',
  'by',
  'its',
  'it',
  'as',
  'from',
  'into',
  'like',
  'get',
  'gets',
  'up',
  'which',
  'what',
  'does',
  'do',
  'code',
  'file',
  'files',
  'over',
  'all',
  'user',
  'using',
  'then',
  'than',
  'there',
  'their',
  'they',
  'them',
  'you',
  'your',
  'we',
  'our',
  'has',
  'have',
  'had',
  'was',
  'were',
  'been',
  'being',
  'will',
  'would',
  'should',
  'can',
  'could',
  'not',
  'but',
  'if',
  'so',
  'such',
  'via',
  'per',
  'any',
  'some',
  'each',
  'every',
  'also',
  'just',
  'only',
  'more',
  'most',
  'other',
  'out',
  'off',
  'about',
  'after',
  'before',
  'between',
  'through',
  'during',
  'without',
  'within',
  'one',
  'two',
  'new',
  'used',
  'use',
  'make',
  'makes',
  'made',
  'run',
  'runs',
  'way',
  'thing',
  'things',
  'something',
  'actually',
  'really',
  'still',
  'yet',
]);

/** 查询词法化分隔符（非字母/数字/下划线） */
const FIND_TOKEN_SPLIT_RE = /[^\p{L}\p{N}_]+/u;

/** 纯数字 token（版本号、行号无检索价值） */
const FIND_DIGITS_RE = /^[0-9]+$/;

/** 单个文本窗口 */
export interface FindWindow {
  /** 起始行号（1 基，含） */
  start: number;
  /** 结束行号（1 基，含） */
  end: number;
  /** 带 `L<n>| ` 行号标签的窗口正文 */
  text: string;
  /** 窗口词法得分 */
  score: number;
}

/** 单文件的关键词命中计数 */
export interface FindFileCounts {
  /** 文件相对路径 */
  rel: string;
  /** 按关键词顺序的出现次数 */
  counts: number[];
}

/** 候选文件及其词法得分 */
export interface FindFileCandidate {
  /** 文件相对路径 */
  rel: string;
  /** 词法得分 */
  score: number;
}

/** 统计 needle 在 haystack 中的非重叠出现次数（空 needle 记 0） */
export function countOccurrences(haystack: string, needle: string): number {
  if (needle.length === 0) {
    return 0;
  }
  let count = 0;
  let from = 0;
  for (;;) {
    const at = haystack.indexOf(needle, from);
    if (at === -1) {
      return count;
    }
    count += 1;
    from = at + needle.length;
  }
}

/** 轻量词干化：让 left/lefted 之类的屈折形式能被同一子串覆盖 */
export function stemFindToken(token: string): string {
  for (const suffix of FIND_STEM_SUFFIXES) {
    if (token.endsWith(suffix)) {
      const base = token.slice(0, -suffix.length);
      if (base.length >= FIND_MIN_STEM_LENGTH) {
        return base;
      }
    }
  }
  return token;
}

/**
 * 从自然语言查询提取词法关键词：引号短语整体保留，其余按非字母数字切分，
 * 去掉停用词、纯数字与过短 token，再做词干化与去重。
 */
export function findKeywordsFromQuery(query: string): string[] {
  const out: string[] = [];
  let rest = '';
  const chars = Array.from(query);
  for (let i = 0; i < chars.length; i += 1) {
    const char = chars[i] ?? '';
    if (char !== '"' && char !== "'") {
      rest += char;
      continue;
    }
    let phrase = '';
    let closed = false;
    while (i + 1 < chars.length) {
      i += 1;
      if (chars[i] === char) {
        closed = true;
        break;
      }
      phrase += chars[i] ?? '';
    }
    phrase = phrase.trim().toLowerCase();
    if (closed && Buffer.byteLength(phrase) >= FIND_MIN_KEYWORD_BYTES) {
      out.push(phrase);
      rest += ' ';
      continue;
    }
    rest += `${phrase} `;
  }
  for (const token of rest.split(FIND_TOKEN_SPLIT_RE)) {
    const lower = token.toLowerCase();
    if (Buffer.byteLength(lower) < FIND_MIN_KEYWORD_BYTES) {
      continue;
    }
    if (FIND_STOPWORDS.has(lower) || FIND_DIGITS_RE.test(lower)) {
      continue;
    }
    const stemmed = stemFindToken(lower);
    if (!out.includes(stemmed)) {
      out.push(stemmed);
    }
  }
  return out;
}

/** 查询关键词 + 调用方显式补充的关键词（小写去重） */
export function findKeywords(query: string, extra: readonly string[]): string[] {
  const out = findKeywordsFromQuery(query);
  for (const raw of extra) {
    const keyword = raw.trim().toLowerCase();
    if (keyword.length > 0 && !out.includes(keyword)) {
      out.push(keyword);
    }
  }
  return out;
}

/**
 * 逆文档频率：越稀有的关键词权重越高，夹在 [0.5, 6]。
 * 上限防止某个只出现在测试夹具里的词压过包含多个查询概念的真实实现。
 */
export function findIdf(args: {
  /** 关键词列表 */
  keywords: readonly string[];
  /** 各文件关键词计数 */
  perFileCounts: ReadonlyMap<string, readonly number[]>;
  /** 参与扫描的文件总数 */
  filesScanned: number;
}): number[] {
  return args.keywords.map((_, index) => {
    let documentFrequency = 0;
    for (const counts of args.perFileCounts.values()) {
      if ((counts[index] ?? 0) > 0) {
        documentFrequency += 1;
      }
    }
    const weight = Math.log((args.filesScanned + 1) / (documentFrequency + 1));
    return Math.min(6, Math.max(0.5, weight));
  });
}

/**
 * 生成物/第三方目录的得分阻尼系数：这些树里的文本密度极高（压缩脚本、i18n 全量串、
 * 重复的资源副本），会把真实实现挤出前列。只做降权、绝不做排除——若全仓只有这里有
 * 命中，它仍然会出现在结果里，只是排在后面。
 */
const FIND_DAMPENED_PATH_RE =
  /(^|\/)(public|dist|release|vendor|third[_-]?party|node_modules|coverage)\/|\.min\.(js|css)$|(^|\/)ci\/assets\//;

/** 阻尼后的得分乘数 */
const FIND_DAMPENED_FACTOR = 0.55;

/**
 * 单文件词法得分：稀有词权重更高，log 压缩词频避免超大文件淹没紧凑实现，
 * 关键词命中路径额外加 2 个 log 单位（文件名通常直指意图）。
 *
 * info 关键项是「概念覆盖度」乘数：把「命中 2 个词但每个词刷了几十次」压到
 * 「命中大部分查询概念但每个只出现一次」之下，否则 i18n/压缩脚本这类高频泛词文件
 * 会长期占据榜首。
 */
export function findFileScore(args: {
  /** 该文件的关键词计数 */
  counts: readonly number[];
  /** 各关键词 IDF 权重 */
  weights: readonly number[];
  /** 文件相对路径 */
  rel: string;
  /** 关键词列表 */
  keywords: readonly string[];
}): number {
  const lower = args.rel.toLowerCase();
  let base = 0;
  let covered = 0;
  for (let index = 0; index < args.keywords.length; index += 1) {
    const count = args.counts[index] ?? 0;
    if (count > 0) {
      covered += 1;
    }
    const inPath = lower.includes(args.keywords[index] ?? '') ? 1 : 0;
    base += (args.weights[index] ?? 0) * (2 * inPath + Math.log1p(count));
  }
  if (base <= 0 || args.keywords.length === 0) {
    return 0;
  }
  const coverage = covered / args.keywords.length;
  const score = base * (0.35 + 0.65 * coverage);
  return FIND_DAMPENED_PATH_RE.test(lower) ? score * FIND_DAMPENED_FACTOR : score;
}

/** 按词法得分降序排出候选文件（同分按路径升序，保证结果稳定） */
export function rankFindFiles(args: {
  /** 关键词列表 */
  keywords: readonly string[];
  /** 各文件关键词计数 */
  perFileCounts: ReadonlyMap<string, readonly number[]>;
  /** 参与扫描的文件总数 */
  filesScanned: number;
  /** 保留的候选数上限 */
  limit: number;
}): FindFileCandidate[] {
  const weights = findIdf({
    keywords: args.keywords,
    perFileCounts: args.perFileCounts,
    filesScanned: args.filesScanned,
  });
  const candidates: FindFileCandidate[] = [];
  for (const [rel, counts] of args.perFileCounts) {
    const score = findFileScore({
      counts,
      weights,
      rel,
      keywords: args.keywords,
    });
    if (score > 0) {
      candidates.push({ rel, score });
    }
  }
  candidates.sort((a, b) => b.score - a.score || a.rel.localeCompare(b.rel));
  return candidates.slice(0, Math.max(1, args.limit));
}

/**
 * 把文件正文切成按字节上限的整行窗口，每行带 `L<n>| ` 行号标签。
 * 单行超出预算时在该行内按码点截断，行号仍保留真实值。
 */
export function findWindows(args: {
  /** 文件正文 */
  text: string;
  /** 单窗口字节上限 */
  windowBytes: number;
  /** 关键词列表 */
  keywords: readonly string[];
  /** 各关键词 IDF 权重 */
  weights: readonly number[];
}): FindWindow[] {
  const source = splitFindLines(args.text);
  const windows: FindWindow[] = [];
  let start = 0;
  while (start < source.length) {
    let end = start;
    let content = '';
    let used = 0;
    while (end < source.length) {
      const line = source[end] ?? '';
      const prefix = `L${end + 1}| `;
      const overhead = prefix.length + 1;
      if (end > start && used + Buffer.byteLength(line) + overhead > args.windowBytes) {
        break;
      }
      const piece = `${prefix}${clipFindBytes(line, Math.max(0, args.windowBytes - (used + overhead)))}\n`;
      content += piece;
      used += Buffer.byteLength(piece);
      end += 1;
      if (used >= args.windowBytes) {
        break;
      }
    }
    const lower = content.toLowerCase();
    let score = 0;
    for (let index = 0; index < args.keywords.length; index += 1) {
      score +=
        (args.weights[index] ?? 0) * Math.log1p(countOccurrences(lower, args.keywords[index] ?? ''));
    }
    windows.push({ start: start + 1, end, text: content, score });
    start = end;
  }
  return windows;
}

/**
 * 选取词法得分最高的窗口；若全部窗口零分，则在文件内均匀取样，
 * 避免总是退化到文件开头。返回结果按行号升序。
 */
export function selectFindWindows(args: {
  /** 全部窗口 */
  windows: readonly FindWindow[];
  /** 保留的窗口数上限 */
  limit: number;
}): FindWindow[] {
  let selected = [...args.windows];
  if (selected.length > args.limit) {
    if (selected.every((window) => window.score === 0)) {
      const length = selected.length;
      const step = Math.max(args.limit - 1, 1);
      const keep = new Set<number>();
      for (let index = 0; index < args.limit; index += 1) {
        keep.add(Math.floor((index * (length - 1)) / step));
      }
      selected = selected.filter((_, index) => keep.has(index));
    } else {
      selected = selected
        .sort((a, b) => b.score - a.score || a.start - b.start)
        .slice(0, args.limit);
    }
  }
  return selected.sort((a, b) => a.start - b.start);
}

/** 从窗口内挑出关键词权重最高的一行作为摘要（去行号标签、压缩空白、按字符截断） */
export function snippetFromWindow(args: {
  /** 目标窗口 */
  window: FindWindow;
  /** 关键词列表 */
  keywords: readonly string[];
  /** 各关键词 IDF 权重 */
  weights: readonly number[];
  /** 摘要最大字符数 */
  maxChars: number;
}): string {
  const lines = splitFindLines(args.window.text);
  let bestLine = '';
  let bestScore = -1;
  for (let index = 0; index < lines.length; index += 1) {
    const raw = stripFindLineTag(lines[index] ?? '', args.window.start + index);
    const compact = raw.trim().replace(/\s+/g, ' ');
    if (compact.length === 0) {
      continue;
    }
    const lower = compact.toLowerCase();
    let score = 0;
    for (let key = 0; key < args.keywords.length; key += 1) {
      if (lower.includes(args.keywords[key] ?? '')) {
        score += args.weights[key] ?? 0;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestLine = compact;
    }
  }
  if (bestLine.length > args.maxChars) {
    return `${bestLine.slice(0, args.maxChars)}…`;
  }
  return bestLine;
}

/** 剥掉 `L<n>| ` 行号标签（前缀不匹配时原样返回） */
export function stripFindLineTag(line: string, lineNumber: number): string {
  const prefix = `L${lineNumber}| `;
  return line.startsWith(prefix) ? line.slice(prefix.length) : line;
}

/** 按 `\n` 分行并去掉末尾 `\r`（与常见编辑器的行语义一致，末尾换行不产生空行） */
export function splitFindLines(text: string): string[] {
  if (text.length === 0) {
    return [];
  }
  const out = text.split('\n');
  if (out[out.length - 1] === '') {
    out.pop();
  }
  for (let index = 0; index < out.length; index += 1) {
    const line = out[index] ?? '';
    if (line.endsWith('\r')) {
      out[index] = line.slice(0, -1);
    }
  }
  return out;
}

/** 取不超过 bytes 个 UTF-8 字节的最长前缀（不切断码点） */
export function clipFindBytes(text: string, bytes: number): string {
  if (Buffer.byteLength(text) <= bytes) {
    return text;
  }
  let used = 0;
  let end = 0;
  for (const char of text) {
    const width = Buffer.byteLength(char);
    if (used + width > bytes) {
      break;
    }
    used += width;
    end += char.length;
  }
  return text.slice(0, end);
}
