/**
 * 流式朗读切分器
 *
 * 口径：
 * - 每段回复创建一个实例，逐块消费增量文本；
 * - 句末标点出现即产出片段，首段优先在较短边界切出；
 * - 代码块与表格行不朗读，链接读标签、网址读域名；
 * - 缓冲超过上限即强制切分，保证内存有界。
 */

import {
  FIRST_CLAUSE_MIN,
  FIRST_FORCED_MAX,
  FIRST_SENTENCE_MIN,
  HR_LINE_RE,
  MAX_BUFFER_CHARS,
  MAX_SEGMENT,
  MIN_SEGMENT,
  SOFT_CLAUSE_LEN,
  classifyPrefix,
  findClauseCut,
  findForcedCut,
  findLastClauseCut,
  findSentenceCut,
  normalizeSpeakable,
} from './streamingSpeakableCore';

/** 块级解析状态 */
type BlockMode = 'lineStart' | 'prose' | 'swallow' | 'code';

/**
 * 流式朗读切分器
 *
 * `push` 消费增量并返回就绪片段；`flush` 在回复结束时排空；
 * `flushIdle` 在生成停顿（工具调用、思考块）时提前排空。
 */
export class SpeakableStream {
  /** 当前块级状态 */
  #mode: BlockMode = 'lineStart';
  /** 行首待判定前缀 */
  #prefix = '';
  /** 当前代码块围栏 */
  #fence = '';
  /** 代码块行首探测 */
  #codeLine = '';
  /** 吞行结束后的状态 */
  #afterSwallow: BlockMode = 'lineStart';
  /** 待切分正文缓冲 */
  #buf = '';
  /** 是否已产出过片段（启用首段快切） */
  #spoke = false;

  /** 消费一段增量，返回就绪片段 */
  push(delta: string): string[] {
    const out: string[] = [];
    for (const ch of delta) {
      this.#consume(ch, out);
    }
    this.#extract(out);
    this.#bound(out);
    return out;
  }

  /** 回复结束：排空剩余文本（含未完结句子） */
  flush(): string[] {
    const out: string[] = [];
    if (this.#mode === 'lineStart' && this.#prefix.length > 0 && !HR_LINE_RE.test(this.#prefix)) {
      this.#buf += this.#prefix;
    }
    this.#prefix = '';
    this.#mode = 'lineStart';
    this.#drain(out);
    return out;
  }

  /** 生成停顿：缓冲已形成完整语义或足够长时提前排空 */
  flushIdle(): string[] {
    const out: string[] = [];
    const pending = this.#buf.trimEnd();
    const completeThought = /[.!?…][)\]"'»”’]*$/.test(pending);
    if (!completeThought && pending.length < MIN_SEGMENT) {
      return out;
    }
    this.#drain(out);
    return out;
  }

  /** 按块级状态消费单个字符 */
  #consume(ch: string, out: string[]): void {
    switch (this.#mode) {
      case 'lineStart':
        this.#consumeLineStart(ch, out);
        return;
      case 'prose':
        if (ch === '\n') {
          this.#hardBreak(out);
        } else {
          this.#buf += ch;
        }
        return;
      case 'swallow':
        if (ch === '\n') {
          this.#mode = this.#afterSwallow;
        }
        return;
      case 'code':
        this.#consumeCode(ch);
        return;
    }
  }

  /** 行首字符判定 */
  #consumeLineStart(ch: string, out: string[]): void {
    if (ch === '\n') {
      const line = this.#prefix;
      this.#prefix = '';
      if (line.length > 0 && !HR_LINE_RE.test(line)) {
        this.#buf += line;
      }
      this.#hardBreak(out);
      return;
    }
    this.#prefix += ch;
    const decision = classifyPrefix(this.#prefix);
    if (decision.kind === 'undecided') {
      if (this.#prefix.length > 8) {
        this.#buf += this.#prefix;
        this.#prefix = '';
        this.#mode = 'prose';
      }
      return;
    }
    this.#prefix = '';
    switch (decision.kind) {
      case 'prose':
        this.#buf += decision.text;
        this.#mode = 'prose';
        return;
      case 'marker':
        this.#buf += decision.spoken;
        this.#mode = 'prose';
        return;
      case 'swallow':
        this.#mode = 'swallow';
        this.#afterSwallow = 'lineStart';
        return;
      case 'fence':
        this.#fence = decision.fence;
        this.#codeLine = '';
        this.#mode = 'swallow';
        this.#afterSwallow = 'code';
        return;
    }
  }

  /** 代码块内仅探测闭合围栏 */
  #consumeCode(ch: string): void {
    if (ch === '\n') {
      this.#codeLine = '';
      return;
    }
    if (this.#codeLine.length < 3) {
      this.#codeLine += ch;
      if (this.#codeLine === this.#fence) {
        this.#mode = 'swallow';
        this.#afterSwallow = 'lineStart';
      }
    }
  }

  /** 换行边界：短行不立即产出，累积到最短片段长度再排空（避免 1~2 字符碎片） */
  #hardBreak(out: string[]): void {
    this.#mode = 'lineStart';
    // info 缓冲不足最短片段长度时继续累积：Markdown 列表/标题等短行合并为一段可朗读文本，
    // info 否则每行都会触发一次独立合成与播放，导致逐段被打断、听感只剩开头一两个字
    const pending = this.#buf.trim();
    if (pending && pending.length < MIN_SEGMENT) {
      // info 保留行间分隔空白，语义上仍连续可读
      this.#buf += ' ';
      return;
    }
    this.#drain(out);
  }

  /** 排空缓冲 */
  #drain(out: string[]): void {
    this.#extract(out);
    const text = this.#buf;
    this.#buf = '';
    this.#emit(text, out);
  }

  /** 从缓冲头部切出就绪片段 */
  #extract(out: string[]): void {
    for (;;) {
      const buf = this.#buf;
      const min = this.#spoke ? MIN_SEGMENT : FIRST_SENTENCE_MIN;
      const sentence = findSentenceCut(buf, min);
      if (sentence !== -1 && sentence <= MAX_SEGMENT) {
        this.#cut(sentence, out);
        continue;
      }
      if (!this.#spoke && buf.length >= FIRST_CLAUSE_MIN) {
        const clause = findClauseCut(buf, FIRST_SENTENCE_MIN);
        if (clause !== -1 && clause <= FIRST_FORCED_MAX) {
          this.#cut(clause, out);
          continue;
        }
        if (buf.length >= FIRST_FORCED_MAX) {
          this.#cut(findForcedCut(buf, FIRST_FORCED_MAX), out);
          continue;
        }
      }
      if (this.#spoke && buf.length >= SOFT_CLAUSE_LEN) {
        const clause = findLastClauseCut(buf, MIN_SEGMENT, SOFT_CLAUSE_LEN);
        if (clause !== -1) {
          this.#cut(clause, out);
          continue;
        }
      }
      if (buf.length > MAX_SEGMENT) {
        const clause = findLastClauseCut(buf, MIN_SEGMENT, MAX_SEGMENT);
        this.#cut(clause !== -1 ? clause : findForcedCut(buf, MAX_SEGMENT), out);
        continue;
      }
      return;
    }
  }

  /** 缓冲超上限时强制切分，保证内存有界 */
  #bound(out: string[]): void {
    while (this.#buf.length > MAX_BUFFER_CHARS) {
      this.#cut(findForcedCut(this.#buf, MAX_BUFFER_CHARS), out);
    }
  }

  /** 按位置切出片段 */
  #cut(at: number, out: string[]): void {
    const head = this.#buf.slice(0, at);
    this.#buf = this.#buf.slice(at);
    this.#emit(head, out);
  }

  /** 归一化并产出片段 */
  #emit(raw: string, out: string[]): void {
    const spoken = normalizeSpeakable(raw);
    if (!spoken) {
      return;
    }
    out.push(spoken);
    this.#spoke = true;
  }
}
