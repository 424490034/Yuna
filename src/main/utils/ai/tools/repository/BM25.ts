// info BM25 关键词排序算法
// info k1=1.5 控制词频饱和度，b=0.75 控制文档长度归一化

// info 常用停用词（中英文）
const STOP_WORDS = new Set([
  '的', '了', '在', '是', '我', '有', '和', '就', '不', '人', '都', '一',
  '一个', '上', '也', '很', '到', '说', '要', '去', '你', '会', '着',
  '没有', '看', '好', '自己', '这', '他', '她', '它', '们',
  'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been',
  'being', 'have', 'has', 'had', 'do', 'does', 'did', 'will',
  'would', 'could', 'should', 'may', 'might', 'shall', 'can',
  'in', 'on', 'at', 'to', 'for', 'of', 'by', 'with', 'from',
  'and', 'or', 'but', 'if', 'not', 'this', 'that', 'these',
]);

export class BM25 {
  private k1: number;
  private b: number;
  private documents: string[];
  private docLengths: number[];
  private avgDocLength: number;
  private totalDocs: number;
  // info 词到文档频率的映射
  private df: Map<string, number>;

  constructor(documents: string[], k1 = 1.5, b = 0.75) {
    this.k1 = k1;
    this.b = b;
    this.documents = documents;
    this.totalDocs = documents.length;
    this.docLengths = documents.map((d) => this.tokenize(d).length);
    this.avgDocLength =
      this.docLengths.reduce((a, b) => a + b, 0) / Math.max(this.totalDocs, 1);
    this.df = this.buildDocumentFrequency();
  }

  // info 改进的分词器：支持中文二元分词 + 英文空格分词
  private tokenize(text: string): string[] {
    const tokens: string[] = [];
    const normalized = text.toLowerCase();

    // info 按字符类型分段处理
    let currentSegment = '';
    let segmentType: 'chinese' | 'latin' | 'other' | 'none' = 'none';

    const flushSegment = () => {
      if (!currentSegment) return;

      if (segmentType === 'chinese') {
        // info 中文：二元分词（bigram）
        for (let j = 0; j < currentSegment.length - 1; j++) {
          tokens.push(currentSegment.slice(j, j + 2));
        }
        // info 也保留单字作为低权重 token
        for (let j = 0; j < currentSegment.length; j++) {
          tokens.push(currentSegment[j]);
        }
      } else if (segmentType === 'latin') {
        // info 英文/数字：按空格和标点分割，过滤停用词
        const words = currentSegment.split(/[^a-z0-9]+/).filter(Boolean).filter(w => w.length > 1 && !STOP_WORDS.has(w));
        tokens.push(...words);
      } else {
        // info 其他字符：单个字符
        tokens.push(currentSegment);
      }

      currentSegment = '';
    };

    for (const char of normalized) {
      const code = char.charCodeAt(0);
      const isChinese = code >= 0x4e00 && code <= 0x9fff;
      const isLatin = (code >= 0x61 && code <= 0x7a) || (code >= 0x30 && code <= 0x39);

      const newType = isChinese ? 'chinese' : isLatin ? 'latin' : 'other';

      if (newType !== segmentType && segmentType !== 'none') {
        flushSegment();
      }

      segmentType = newType;
      currentSegment += char;
    }

    flushSegment();

    return tokens;
  }

  // info 构建词到文档频率的映射
  private buildDocumentFrequency(): Map<string, number> {
    const df = new Map<string, number>();
    for (const doc of this.documents) {
      const terms = new Set(this.tokenize(doc));
      for (const term of terms) {
        df.set(term, (df.get(term) || 0) + 1);
      }
    }
    return df;
  }

  // info 计算查询词在单个文档中的 TF
  private termFrequency(term: string, docTokens: string[]): number {
    let count = 0;
    for (const t of docTokens) {
      if (t === term) count++;
    }
    return count;
  }

  // info 计算查询与所有文档的 BM25 分数
  score(query: string): number[] {
    const queryTokens = this.tokenize(query);
    const scores: number[] = new Array(this.totalDocs).fill(0);

    for (const term of queryTokens) {
      const df = this.df.get(term) || 0;
      if (df === 0) continue;

      // info IDF 计算
      const idf = Math.log(
        (this.totalDocs - df + 0.5) / (df + 0.5) + 1,
      );

      for (let i = 0; i < this.totalDocs; i++) {
        const docTokens = this.tokenize(this.documents[i]);
        const tf = this.termFrequency(term, docTokens);
        const docLen = this.docLengths[i];

        // info BM25 分数公式
        const numerator = tf * (this.k1 + 1);
        const denominator =
          tf + this.k1 * (1 - this.b + this.b * (docLen / Math.max(this.avgDocLength, 1)));
        const score = idf * (numerator / Math.max(denominator, 0.001));

        scores[i] += score;
      }
    }

    return scores;
  }
}