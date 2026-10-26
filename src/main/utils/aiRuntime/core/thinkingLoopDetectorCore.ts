/**
 * thinkingLoopDetectorCore — 有状态思考死循环检测器。
 *
 * 四类形态中的三类：精确后缀环（始终启用）、近重复段（word-trigram Jaccard）、
 * 进展词表停滞（低新词率且无新锚点的连续段落）。Gemini 摘要头 runaway 见
 * geminiHeaderRunCore。命中返回可读原因；调用方负责在首次命中后停流。
 */
import {
  SEGMENT_CHAR_CAP,
  SEGMENT_MIN_NORM_CHARS,
  SEGMENT_SIMILARITY,
  THINKING_CHECK_STRIDE,
  THINKING_TAIL_WINDOW,
  detectExactSuffixCycle,
  jaccard,
  normalizeSegment,
  trigramShingles,
} from './thinkingLoopCore';
import type { ThinkingLoopProfile } from './thinkingLoopCore';

/** 保留用于相似度比较的最近实质段数 */
const SEGMENT_WINDOW = 16;
/** 检测可触发前需先见的实质段数（预热） */
const SEGMENT_MIN_COUNT = 8;
/** 触发死循环的近重复簇大小（当前 + 匹配） */
const SEGMENT_MIN_CLUSTER = 4;
/** 新词基线窗口大小 */
const LEX_NOVELTY_WINDOW = 8;
/** 判定「复用措辞」的新词率下限 */
const LEX_STALL_NOVELTY_FLOOR = 0.2;
/** 触发词表停滞的低信息段连续 run 阈值 */
const LEX_STALL_MIN_RUN = 8;

// info 具体锚点：代码 span / 扩展名 / 多段路径 / snake / camel / Pascal 标识符
const CONCRETE_ANCHOR =
  /`[^`]+`|\b\w{2,}\.[a-zA-Z]\w{0,4}\b|[\w-]+(?:\/[\w-]+){2,}|\b\w+_\w+\b|\b[a-z]+[A-Z]\w*\b|\b[A-Z][a-z]+[A-Z]\w*\b/g;
// info 代码形行（围栏 / 缩进行 / 块级分隔符结尾），分析前剔除
const CODE_LINE =
  /^(?:[ \t]*```.*|(?: {2,}|\t)(?![ \t]*(?:[-*+]|\d+[.)])[ \t]).*|.*[{}[\](;,>][ \t]*)$/gm;

/**
 * 有状态思考环检测器。喂入流式思考增量，首次识别到环形态时返回可读原因。
 * 语义启发式（近重复 / 词表停滞）可按需关闭，精确后缀环始终启用；
 * 正文通道以独立实例复用（档位 profile 防正文合法重复结构误杀）。
 */
export class ThinkingLoopDetector {
  // info 精确后缀环滚动尾部
  private tail = '';
  // info 上次精确扫描时的累计增量字符数
  private exactScannedAt = 0;
  // info 未切分为完成段落的待处理文本
  private pending = '';
  // info 最近实质段落的指纹（≤ SEGMENT_WINDOW）
  private window: Set<string>[] = [];
  // info 已见实质段落数（预热门控）
  private count = 0;
  // info 最近段落的 unigram 词集（≤ LEX_NOVELTY_WINDOW）
  private wordWindow: Set<string>[] = [];
  // info 连续低信息段落 run
  private lexStallRun = 0;
  // info 最近段落的锚点集（≤ LEX_NOVELTY_WINDOW）
  private anchorWindow: Set<string>[] = [];

  constructor(
    private readonly semanticHeuristics = true,
    // info 环判定档位：正文通道传 shortCycle=false 降低合法重复结构误杀
    private readonly profile?: ThinkingLoopProfile,
  ) {}

  /** 喂入思考增量；命中返回原因，未命中返回 null */
  push(delta: string): string | null {
    if (!delta) return null;
    this.tail += delta;
    if (this.tail.length > THINKING_TAIL_WINDOW) this.tail = this.tail.slice(-THINKING_TAIL_WINDOW);
    this.exactScannedAt += delta.length;
    if (this.exactScannedAt >= THINKING_CHECK_STRIDE || delta.length >= THINKING_CHECK_STRIDE) {
      this.exactScannedAt = 0;
      const exact = detectExactSuffixCycle(this.tail, this.profile);
      if (exact) return `repeated an exact ${exact[0].length}-character cycle ${exact[1]}× back-to-back`;
    }
    if (!this.semanticHeuristics) return null;

    this.pending += delta;
    for (;;) {
      const boundary = /\n\s*\n/.exec(this.pending);
      let raw: string;
      if (boundary) {
        raw = this.pending.slice(0, boundary.index);
        this.pending = this.pending.slice(boundary.index + boundary[0].length);
      } else if (this.pending.length > SEGMENT_CHAR_CAP) {
        raw = this.pending.slice(0, SEGMENT_CHAR_CAP);
        this.pending = this.pending.slice(SEGMENT_CHAR_CAP);
      } else {
        return null;
      }
      for (let rest = raw; rest.length > 0; ) {
        const chunk = rest.length > SEGMENT_CHAR_CAP ? rest.slice(0, SEGMENT_CHAR_CAP) : rest;
        rest = rest.slice(chunk.length);
        const hit = this.consumeSegment(chunk);
        if (hit) return hit;
      }
    }
  }

  /** 处理未终止的尾段（思考块结束时调用，避免漏掉构成重复簇的最后一段） */
  flush(): string | null {
    const exact = detectExactSuffixCycle(this.tail, this.profile);
    if (exact) return `repeated an exact ${exact[0].length}-character cycle ${exact[1]}× back-to-back`;
    if (!this.semanticHeuristics || !this.pending) return null;
    let rest = this.pending;
    this.pending = '';
    while (rest.length > 0) {
      const chunk = rest.length > SEGMENT_CHAR_CAP ? rest.slice(0, SEGMENT_CHAR_CAP) : rest;
      rest = rest.slice(chunk.length);
      const hit = this.consumeSegment(chunk);
      if (hit) return hit;
    }
    return null;
  }

  // info 消费单个段落：剔除标题/代码行，判近重复簇与词表停滞
  private consumeSegment(raw: string): string | null {
    const segment = raw
      .replace(CODE_LINE, '')
      .replace(/^[ \t]*#{1,6}[ \t].*$/gm, '')
      .replace(/^[ \t]*\*{2,3}.+?\*{2,3}[ \t]*$/gm, '');
    const normalized = normalizeSegment(segment);
    if (normalized.length < SEGMENT_MIN_NORM_CHARS) return null;

    const fingerprint = trigramShingles(normalized);
    let cluster = 1;
    for (const prev of this.window) if (jaccard(fingerprint, prev) >= SEGMENT_SIMILARITY) cluster++;

    const words = new Set<string>(normalized.split(' ').filter(Boolean));
    const priorVocab = new Set<string>();
    for (const set of this.wordWindow) for (const w of set) priorVocab.add(w);
    let unseen = 0;
    for (const w of words) if (!priorVocab.has(w)) unseen++;
    const novelty = priorVocab.size === 0 ? 1 : unseen / words.size;

    const anchors = new Set<string>();
    for (const match of segment.matchAll(CONCRETE_ANCHOR)) {
      anchors.add(match[0].replace(/`/g, '').toLowerCase());
    }
    let newAnchor = false;
    for (const anchor of anchors) {
      if (this.anchorWindow.every((seen) => !seen.has(anchor))) {
        newAnchor = true;
        break;
      }
    }

    if (novelty <= LEX_STALL_NOVELTY_FLOOR && !newAnchor) this.lexStallRun++;
    else this.lexStallRun = 0;

    this.window.push(fingerprint);
    if (this.window.length > SEGMENT_WINDOW) this.window.shift();
    this.wordWindow.push(words);
    if (this.wordWindow.length > LEX_NOVELTY_WINDOW) this.wordWindow.shift();
    this.anchorWindow.push(anchors);
    if (this.anchorWindow.length > LEX_NOVELTY_WINDOW) this.anchorWindow.shift();
    this.count++;

    if (this.count >= SEGMENT_MIN_COUNT) {
      if (cluster >= SEGMENT_MIN_CLUSTER) {
        return `${cluster} near-identical segments within the last ${SEGMENT_WINDOW}`;
      }
      if (this.lexStallRun >= LEX_STALL_MIN_RUN) {
        return `${this.lexStallRun} low-information segments recycling recent wording`;
      }
    }
    return null;
  }
}
