// info 流式句子切分器：LLM 增量文本入、完整句出，供 TTS 逐句合成
// info 纯字符串状态机，无 IO 无依赖；代码块围栏按行判定，缓冲/围栏状态跨 push 保持

/** 代码块闭合后输出的占位句（一个代码块一个，无论多长） */
const CODE_PLACEHOLDER = '[代码省略]';

/** 200 字无终止符软切阈值（软切句不带标点） */
const SOFT_CUT_LEN = 200;

/** 句子终止符集合（出现即在此字符后断句；换行断句不保留在句尾） */
const TERMINATORS: ReadonlySet<string> = new Set(['。', '！', '？', '!', '?', '；', ';']);

/** 闭合引号集合（终止符后紧跟的闭合引号并入当前句尾） */
const CLOSING_QUOTES: ReadonlySet<string> = new Set(['”', '』', '」', '"', "'"]);

/** 代码块围栏标记（行首 ``` 即围栏行，含 ```js 等语言后缀） */
const FENCE = '```';

/**
 * 流式句子切分器：增量文本入、完整句出；代码块围栏状态跨增量保持
 */
export class SentenceSegmenter {
  /** 待扫描文本缓冲（跨 push 持续；代码块内容整行吞掉不入句缓冲） */
  private buffer = '';

  /** 是否处于未闭合代码块内（块内内容不输出，TTS 不读代码） */
  private inCodeBlock = false;

  /** 扫描位置是否处于行首（围栏按行判定依据，跨增量保持） */
  private lineStart = true;

  /** 推入一段增量文本，返回本次切出的完整句数组（可能为空） */
  push(delta: string): string[] {
    if (delta.length === 0) {
      return [];
    }
    this.buffer += delta;
    return this.process();
  }

  /** 结束输入，冲出缓冲中的剩余内容（含未闭合代码块的占位句） */
  flush(): string[] {
    const sentences = this.process();
    if (this.inCodeBlock) {
      // info 未闭合代码块：冲出占位句并丢弃残余代码内容（残余为未成行的闭合围栏或代码）
      sentences.push(CODE_PLACEHOLDER);
      this.inCodeBlock = false;
      this.lineStart = true;
      this.buffer = '';
      return sentences;
    }
    // info 剩余无终止符文本整体冲出为末句（trim 后为空则跳过）
    const rest = this.buffer.trim();
    this.buffer = '';
    if (rest.length > 0) {
      sentences.push(rest);
    }
    return sentences;
  }

  /** 清空状态（打断/新回合时复用实例） */
  reset(): void {
    this.buffer = '';
    this.inCodeBlock = false;
    this.lineStart = true;
  }

  /** 主扫描：逐字符切句，行首处按行判定围栏，输出顺序与文本顺序一致 */
  private process(): string[] {
    const sentences: string[] = [];
    /** 当前未成句内容（遇终止符/换行结算，不跨行保留） */
    let current = '';
    /** 本次扫描是否消费过换行符（末行残余按完整行输出的依据） */
    let sawLineBreak = false;
    let i = 0;
    while (i < this.buffer.length) {
      // info 代码块内：按行吞内容，整行围栏则闭合出占位句；无完整行则等待后续增量
      if (this.inCodeBlock) {
        const nl = this.buffer.indexOf('\n', i);
        if (nl < 0) {
          break;
        }
        const line = this.buffer.slice(i, nl + 1);
        i = nl + 1;
        sawLineBreak = true;
        if (line.trim().startsWith(FENCE)) {
          this.inCodeBlock = false;
          this.lineStart = true;
          sentences.push(CODE_PLACEHOLDER);
        }
        continue;
      }
      // info 行首按行判围栏：完整围栏行开启代码块；无换行时行首仅可能为围栏的内容持留等换行
      if (this.lineStart) {
        const nl = this.buffer.indexOf('\n', i);
        if (nl >= 0) {
          const line = this.buffer.slice(i, nl + 1);
          if (line.trim().startsWith(FENCE)) {
            this.inCodeBlock = true;
            sawLineBreak = true;
            i = nl + 1;
            continue;
          }
          this.lineStart = false;
        } else if (this.buffer.slice(i).trimStart().startsWith('`')) {
          // info 行首反引号无换行：可能是被拆半的 ```，持留等下一增量（围栏按行判定）
          break;
        } else {
          this.lineStart = false;
        }
      }
      const ch = this.buffer[i];
      // info 换行断句：换行符不保留在句尾，空句跳过
      if (ch === '\n') {
        i += 1;
        sawLineBreak = true;
        this.lineStart = true;
        const trimmed = current.trim();
        if (trimmed.length > 0) {
          sentences.push(trimmed);
        }
        current = '';
        continue;
      }
      // info 终止符断句：终止符保留在句尾，后跟闭合引号一并并入；句前无内容则终止符吞掉
      if (TERMINATORS.has(ch)) {
        i += 1;
        let sentence = current + ch;
        while (i < this.buffer.length && CLOSING_QUOTES.has(this.buffer[i])) {
          sentence += this.buffer[i];
          i += 1;
        }
        if (current.trim().length > 0) {
          sentences.push(sentence.trim());
        }
        current = '';
        this.lineStart = false;
        continue;
      }
      // info 200 字软切：无终止符达阈值即硬断（软切句不带标点）
      if (current.length >= SOFT_CUT_LEN) {
        const trimmed = current.trim();
        if (trimmed.length > 0) {
          sentences.push(trimmed);
        }
        current = '';
        this.lineStart = false;
        continue;
      }
      // info 常规字符累积进当前句
      current += ch;
      i += 1;
      this.lineStart = false;
    }
    // info 本次扫描出现过换行断句时，末行残余按完整行冲出（换行即行完结语义）
    if (sawLineBreak && current.trim().length > 0) {
      sentences.push(current.trim());
      current = '';
    }
    // info 余量回填缓冲：未成句内容与持留的未完整行留待下次增量
    this.buffer = current + this.buffer.slice(i);
    return sentences;
  }
}
