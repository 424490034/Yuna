/**
 * Kimi K2 字节域 BPE 计数核心
 *
 * tiktoken 词表（`kimi-tokenizer.model`，163584 条 `<base64 token> <rank>` 行）
 * 天然无 merges 表——合并优先级直接取 pair 合并产物的 rank，逐对合并 rank 最小者，
 * 与官方 tiktoken 引擎完全同语义；相比 HF tokenizer.json 转换路径，无拆点歧义问题。
 *
 * 三层结构：
 * 1. rank 表：token 字节序列 → rank（Map<latin1 串, rank>，latin1 串即字节载体）
 * 2. pre-tokenizer：kimi 8 分支码点扫描器（官方 tokenization_kimi.py pat_str 的
 *    leftmost-first / 贪婪回溯语义的手写等价实现）
 * 3. merge：tiktoken byte_pair_merge（线性重扫版，piece ≤128B；超长走堆版）
 */
import { existsSync, readFileSync } from 'node:fs';
import { describeTokenizerTableInstallCommand, resolveTokenizerTablePath, verifyTokenizerTable, listTokenizerTableEntries } from './tokenizerTableCore';

/** 词表条目最小形态（从 tokenizerTableCore 表清单取 kimi 项） */
interface KimiTableEntryLike {
  /** 编码族 */
  family: string;
  /** 缓存目录内的文件名 */
  fileName: string;
  /** 登记的 SHA-256 摘要 */
  sha256: string;
}

/** 取 kimi 词表条目（未登记返回 null） */
function findKimiEntry(): KimiTableEntryLike | null {
  return listTokenizerTableEntries().find((entry) => entry.family === 'kimi') ?? null;
}

/** 词表校验结论缓存（进程内一次） */
let tableVerdict: { ok: boolean; reason?: string } | null = null;

/**
 * 校验 kimi 词表：文件就位且 SHA-256 严格匹配登记值
 */
export function verifyKimiTable(): { ok: boolean; reason?: string } {
  if (tableVerdict) {
    return tableVerdict;
  }
  const entry = findKimiEntry();
  if (!entry) {
    tableVerdict = { ok: false, reason: 'missing' };
    return tableVerdict;
  }
  tableVerdict = verifyTokenizerTable({
    family: 'kimi',
    fileName: entry.fileName,
    url: '',
    sha256: entry.sha256,
  });
  return tableVerdict;
}

/** 清空词表校验结论与 rank 表缓存（测试与词表热更新场景使用） */
export function clearKimiBpeCache(): void {
  tableVerdict = null;
  rankTable = null;
  pieceMemo.clear();
}

/** rank 表：latin1 串（字节载体）→ rank */
let rankTable: Map<string, number> | null = null;

/** piece 计数 memo：latin1 串 → token 数（整进程共享，容量上限受裁剪） */
const pieceMemo = new Map<string, number>();

/** piece memo 容量上限（超出时清空重建，避免无界增长） */
const PIECE_MEMO_LIMIT = 100_000;

/**
 * 解析 tiktoken.model 文本为 rank 表
 *
 * @param text 文件全文（每行 `<base64 token> <rank>`）
 * @returns latin1 串 → rank 的映射
 */
function parseRankTable(text: string): Map<string, number> {
  const table = new Map<string, number>();
  for (const line of text.split('\n')) {
    if (line.length === 0) {
      continue;
    }
    const sp = line.indexOf(' ');
    if (sp < 0) {
      throw new Error('kimi 词表行格式非法（缺少 rank 分隔符）');
    }
    const rank = Number(line.slice(sp + 1));
    if (!Number.isInteger(rank) || rank < 0) {
      throw new Error('kimi 词表行格式非法（rank 非法）');
    }
    table.set(Buffer.from(line.slice(0, sp), 'base64').toString('latin1'), rank);
  }
  return table;
}

/**
 * 加载 kimi rank 表（进程内单例；词表缺失或未通过 SHA 校验时抛错，由上层降级）
 */
function loadRankTable(): Map<string, number> {
  if (rankTable) {
    return rankTable;
  }
  // info 先做完整性校验：缺失 / 未登记 / 摘要不符一律拒绝按精确计数（与 HF 后端同口径）
  const verdict = verifyKimiTable();
  if (!verdict.ok) {
    const reason = verdict.reason ?? 'unknown';
    throw new Error(
      `词表完整性校验失败：kimi 表（${reason}），` +
        `请执行 ${describeTokenizerTableInstallCommand('kimi')} 重新安装`,
    );
  }
  const filePath = resolveTokenizerTablePath('kimi');
  if (!filePath || !existsSync(filePath)) {
    throw new Error(
      `词表缺失：kimi 族本地词表不存在（期望路径：${filePath ?? '未登记'}），` +
        `请先执行 ${describeTokenizerTableInstallCommand('kimi')} 完成安装`,
    );
  }
  const table = parseRankTable(readFileSync(filePath, 'latin1'));
  if (table.size === 0) {
    throw new Error('词表加载失败：kimi 词表内容为空');
  }
  rankTable = table;
  return table;
}

/** 码点分类缓存：码点 → 类别位标记 */
const charClassCache = new Map<string, number>();

/** 类别位：字母（\p{L}） */
const CLS_LETTER = 1;
/** 类别位：数字（\p{N}） */
const CLS_NUMBER = 2;
/** 类别位：标记（\p{M}） */
const CLS_MARK = 4;
/** 类别位：大写系（Lu/Lt/Lm/Lo/M） */
const CLS_UPPER_SET = 8;
/** 类别位：小写系（Ll/Lm/Lo/M） */
const CLS_LOWER_SET = 16;
/** 类别位：汉字（Script=Han） */
const CLS_HAN = 32;

/** 预编译分类用正则（每个码点只测一次，结果进缓存） */
const RE_LETTER = /\p{L}/u;
const RE_NUMBER = /\p{N}/u;
const RE_MARK = /\p{M}/u;
const RE_UPPER_LETTER = /[\p{Lu}\p{Lt}\p{Lm}\p{Lo}]/u;
const RE_LOWER_LETTER = /[\p{Ll}\p{Lm}\p{Lo}]/u;
const RE_HAN = /\p{Script=Han}/u;

/**
 * 取码点的类别位标记（带缓存）
 *
 * @param ch 单码点字符串
 * @returns 类别位组合
 */
function charClass(ch: string): number {
  const cached = charClassCache.get(ch);
  if (cached !== undefined) {
    return cached;
  }
  let cls = 0;
  const isMark = RE_MARK.test(ch);
  if (RE_LETTER.test(ch)) {
    cls |= CLS_LETTER;
  }
  if (RE_NUMBER.test(ch)) {
    cls |= CLS_NUMBER;
  }
  if (isMark) {
    cls |= CLS_MARK;
  }
  // 大写系：Lu/Lt/Lm/Lo 任一或 Mark 组（与参考正则 [\p{Lu}\p{Lt}\p{Lm}\p{Lo}\p{M}] 一致）
  if (RE_UPPER_LETTER.test(ch) || isMark) {
    cls |= CLS_UPPER_SET;
  }
  // 小写系：Ll/Lm/Lo 任一或 Mark 组
  if (RE_LOWER_LETTER.test(ch) || isMark) {
    cls |= CLS_LOWER_SET;
  }
  if (RE_HAN.test(ch)) {
    cls |= CLS_HAN;
  }
  charClassCache.set(ch, cls);
  return cls;
}

/** 文本切分为码点数组（代理对合为一项） */
function toCodePoints(text: string): string[] {
  return Array.from(text);
}

/** 缩写结尾判定：(?i:'s|'t|'re|'ve|'m|'ll|'d)（简单大小写折叠，含 U+017F ſ） */
function contractionEnd(cps: string[], pos: number): number {
  if (cps[pos] !== "'") {
    return pos;
  }
  const c1 = cps[pos + 1];
  if (c1 === undefined) {
    return pos;
  }
  const lower = c1 === 'ſ' ? 's' : c1.toLowerCase();
  const one = pos + 2;
  switch (lower) {
    case 's':
    case 't':
    case 'm':
    case 'd':
      return one;
    case 'r':
    case 'v':
      return (cps[one] ?? '').toLowerCase() === 'e' ? one + 1 : pos;
    case 'l':
      return (cps[one] ?? '').toLowerCase() === 'l' ? one + 1 : pos;
    default:
      return pos;
  }
}

/** 数字段判定：\p{N}{1,3}，返回段尾（不匹配返回 -1） */
function digitsEnd(cps: string[], pos: number): number {
  let i = pos;
  for (let n = 0; n < 3; n += 1) {
    const c = cps[i];
    if (c !== undefined && (charClass(c) & CLS_NUMBER) !== 0) {
      i += 1;
    } else {
      break;
    }
  }
  return i > pos ? i : -1;
}

/** 标点段判定：` ?[^\s\p{L}\p{N}]+[\r\n]*`，返回段尾（不匹配返回 -1） */
function punctEnd(cps: string[], pos: number, cpsLen: number): number {
  let i = pos;
  if (cps[i] === ' ') {
    i += 1;
  }
  const start = i;
  while (i < cpsLen) {
    const c = cps[i];
    const cls = charClass(c);
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f' || c === '\v' || (cls & (CLS_LETTER | CLS_NUMBER)) !== 0) {
      break;
    }
    // 其它 Unicode 空白（\s = White_Space 属性）
    if (/\s/u.test(c)) {
      break;
    }
    i += 1;
  }
  if (i === start) {
    return -1;
  }
  while (i < cpsLen && (cps[i] === '\r' || cps[i] === '\n')) {
    i += 1;
  }
  return i;
}

/** 空白段判定：`\s*[\r\n]+|\s+(?!\S)|\s+`，返回段尾（不匹配返回 -1） */
function wsEnd(cps: string[], pos: number, cpsLen: number): number {
  let i = pos;
  let lastNlEnd = -1;
  let lastLen = 0;
  let count = 0;
  while (i < cpsLen) {
    const c = cps[i];
    if (!/\s/u.test(c)) {
      break;
    }
    i += 1;
    if (c === '\r' || c === '\n') {
      lastNlEnd = i;
    }
    lastLen = 1;
    count += 1;
  }
  if (count === 0) {
    return -1;
  }
  if (lastNlEnd >= 0) {
    return lastNlEnd;
  }
  if (i === cpsLen) {
    return i;
  }
  return count > 1 ? i - lastLen : i;
}

/** 字母核心（分支 2/3 共用）：`A* B+` 或 `A+ B*`，返回收缩后缀处理完的段尾（不匹配返回 -1） */
function letterCore(cps: string[], pos: number, cpsLen: number, upperFirst: boolean): number {
  const inA = (c: string) => {
    const cls = charClass(c);
    return (cls & CLS_UPPER_SET) !== 0 && (cls & CLS_HAN) === 0;
  };
  const inB = (c: string) => {
    const cls = charClass(c);
    return (cls & CLS_LOWER_SET) !== 0 && (cls & CLS_HAN) === 0;
  };
  // first 类（A）贪婪跑 + 记录最后一个 ∈B 的边界（回溯用）
  let i = pos;
  let lastBEnd = -1;
  while (i < cpsLen) {
    const c = cps[i];
    if (!inA(c)) {
      break;
    }
    i += 1;
    if (inB(c)) {
      lastBEnd = i;
    }
  }
  // B 段直接接在 A 段后（B* 情形：A+ B*）
  let e = i;
  while (e < cpsLen) {
    const c = cps[e];
    if (!inB(c)) {
      break;
    }
    e += 1;
  }
  if (upperFirst) {
    // 分支 3：A+ B*（B* 不强制回溯，两段贪婪即可）
    if (e > pos) {
      return contractionEnd(cps, e);
    }
    return -1;
  }
  // 分支 2：A* B+（B+ 需回溯：先试 B 全程接 A 段尾，再回退到最后一个 ∈B）
  if (e > i) {
    return contractionEnd(cps, e);
  }
  return lastBEnd >= 0 ? contractionEnd(cps, lastBEnd) : -1;
}

/**
 * kimi 8 分支码点扫描器：返回 pos 起始 piece 的结束下标（不含）
 *
 * 语义与官方 pat_str（leftmost-first 交替、贪婪回溯）一致：
 * 1. [\p{Han}]+
 * 2. P? A* B+ C?（A=大写系非汉字，B=小写系非汉字，C=缩写后缀）
 * 3. P? A+ B* C?
 * 4. \p{N}{1,3}
 * 5. ` ?[^\s\p{L}\p{N}]+[\r\n]*`
 * 6. \s*[\r\n]+
 * 7. \s+(?!\S)
 * 8. \s+
 */
function nextPiece(cps: string[], pos: number, cpsLen: number): number {
  const c0 = cps[pos];
  const cls0 = charClass(c0);

  // 分支 1：汉字连续段
  if ((cls0 & CLS_HAN) !== 0) {
    let i = pos + 1;
    while (i < cpsLen && (charClass(cps[i]) & CLS_HAN) !== 0) {
      i += 1;
    }
    return i;
  }

  // 分支 2/3：字母核心（可选前缀 P? 先贪婪尝试，失败回退裸形式）
  const prefixable = c0 !== '\r' && c0 !== '\n' && (cls0 & (CLS_LETTER | CLS_NUMBER)) === 0;
  if (prefixable) {
    const e = letterCore(cps, pos + 1, cpsLen, false);
    if (e >= 0) {
      return e;
    }
  }
  const bareLower = letterCore(cps, pos, cpsLen, false);
  if (bareLower >= 0) {
    return bareLower;
  }
  if (prefixable) {
    const e = letterCore(cps, pos + 1, cpsLen, true);
    if (e >= 0) {
      return e;
    }
  }
  const bareUpper = letterCore(cps, pos, cpsLen, true);
  if (bareUpper >= 0) {
    return bareUpper;
  }

  // 分支 4：数字 1-3 位
  const digits = digitsEnd(cps, pos);
  if (digits >= 0) {
    return digits;
  }

  // 分支 5：可选空格 + 标点段 + 换行尾
  const punct = punctEnd(cps, pos, cpsLen);
  if (punct >= 0) {
    return punct;
  }

  // 分支 6/7/8：空白三连
  const ws = wsEnd(cps, pos, cpsLen);
  if (ws >= 0) {
    return ws;
  }

  // 不可达（已分配码点必有分支命中）；防御性消费一个码点
  return pos + 1;
}

/** 长 piece 阈值（超过走堆合并版，避免线性重扫平方复杂度） */
const LONG_PIECE = 128;

/**
 * tiktoken byte_pair_merge（线性重扫版）：从单字节出发，逐对合并 rank 最小者
 *
 * parts[k] = [起始字节下标, 与后一 parts 合并的 rank]；两个哨兵保证越界访问安全。
 * 合并位置 i 时先重算 i-1 与 i 的新 pair rank（跨新合并段取 piece[start..parts[i+3]]），
 * 再删除被融合的 part 并全量重扫取最小，保证与官方 tiktoken 引擎逐合并步等价。
 *
 * @param piece latin1 串（字节载体）
 * @param table rank 表
 * @param emit 最终相邻段 [start,end) 回调
 */
function mergeLinear(piece: string, table: Map<string, number>, emit: (start: number, end: number) => void): void {
  const len = piece.length;
  const partsStart: number[] = [];
  const partsRank: number[] = [];
  let minRank = Number.MAX_SAFE_INTEGER;
  let minIdx = -1;
  for (let i = 0; i < len - 1; i += 1) {
    const rank = table.get(piece.slice(i, i + 2)) ?? Number.MAX_SAFE_INTEGER;
    if (rank < minRank) {
      minRank = rank;
      minIdx = i;
    }
    partsStart.push(i);
    partsRank.push(rank);
  }
  partsStart.push(len - 1);
  partsRank.push(Number.MAX_SAFE_INTEGER);
  partsStart.push(len);
  partsRank.push(Number.MAX_SAFE_INTEGER);

  /** 取第 k 个 pair 的 rank：跨 parts[k]..parts[k+3] 的字节段查表（末尾哨兵外为 MAX） */
  const pairRankAt = (k: number): number => {
    if (k + 3 < partsStart.length) {
      return table.get(piece.slice(partsStart[k], partsStart[k + 3])) ?? Number.MAX_SAFE_INTEGER;
    }
    return Number.MAX_SAFE_INTEGER;
  };

  while (minRank !== Number.MAX_SAFE_INTEGER) {
    const i = minIdx;
    if (i > 0) {
      // info 合并前重算：前驱 pair 跨新合并段（此刻 parts[i]/parts[i+1] 尚未删除）
      partsRank[i - 1] = pairRankAt(i - 1);
    }
    partsRank[i] = pairRankAt(i);
    partsStart.splice(i + 1, 1);
    partsRank.splice(i + 1, 1);
    minRank = Number.MAX_SAFE_INTEGER;
    minIdx = -1;
    for (let k = 0; k < partsStart.length - 1; k += 1) {
      if (partsRank[k] < minRank) {
        minRank = partsRank[k];
        minIdx = k;
      }
    }
  }
  for (let k = 0; k < partsStart.length - 1; k += 1) {
    emit(partsStart[k], partsStart[k + 1]);
  }
}

/**
 * 超长 piece 的堆合并版：pending pair 放最小堆（rank, start），
 * rank 相同时取最左（与线性重扫的取序一致）；被合并段留下的过期堆项
 * 在弹出时按 rank[s] !== pair 丢弃，保证与线性重扫逐合并步等价。
 */
function mergeLong(piece: string, table: Map<string, number>, emit: (start: number, end: number) => void): void {
  const len = piece.length;
  const NONE = -1;
  // next[s]：s 的后继 part 起始（末尾为 len）；prev[s]：s 的前驱（无则 NONE）
  const next: number[] = new Array(len + 1);
  const prev: number[] = new Array(len + 1);
  const rank: number[] = new Array(len).fill(Number.MAX_SAFE_INTEGER);
  const heap: Array<[number, number]> = [];
  /** 堆序：[rank, start] 元组升序（rank 相同时 start 小者先出，与 Rust Reverse<(rank, start)> 一致） */
  const heapLess = (a: [number, number], b: [number, number]): boolean =>
    a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
  const heapPush = (item: [number, number]): void => {
    heap.push(item);
    let i = heap.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!heapLess(heap[i], heap[parent])) {
        break;
      }
      [heap[parent], heap[i]] = [heap[i], heap[parent]];
      i = parent;
    }
  };
  const heapPop = (): [number, number] | undefined => {
    if (heap.length === 0) {
      return undefined;
    }
    const top = heap[0];
    const last = heap.pop();
    if (heap.length > 0 && last) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const left = i * 2 + 1;
        const right = left + 1;
        let smallest = i;
        if (left < heap.length && heapLess(heap[left], heap[smallest])) {
          smallest = left;
        }
        if (right < heap.length && heapLess(heap[right], heap[smallest])) {
          smallest = right;
        }
        if (smallest === i) {
          break;
        }
        [heap[smallest], heap[i]] = [heap[i], heap[smallest]];
        i = smallest;
      }
    }
    return top;
  };
  for (let s = 0; s < len; s += 1) {
    next[s] = s + 1;
    prev[s] = s === 0 ? NONE : s - 1;
    rank[s] = table.get(piece.slice(s, s + 2)) ?? Number.MAX_SAFE_INTEGER;
    if (rank[s] !== Number.MAX_SAFE_INTEGER) {
      heapPush([rank[s], s]);
    }
  }
  next[len] = len;
  prev[len] = len - 1;

  /** part s 与后继合并的 rank（后继到末尾时为 MAX） */
  const pairRank = (s: number): number => {
    const successor = next[s];
    if (successor >= len) {
      return Number.MAX_SAFE_INTEGER;
    }
    return table.get(piece.slice(s, next[successor])) ?? Number.MAX_SAFE_INTEGER;
  };

  for (;;) {
    const top = heapPop();
    if (!top) {
      break;
    }
    const [pair, s] = top;
    if (rank[s] !== pair) {
      continue;
    }
    const absorbed = next[s];
    next[s] = next[absorbed];
    if (next[s] < len) {
      prev[next[s]] = s;
    }
    rank[absorbed] = Number.MAX_SAFE_INTEGER;
    rank[s] = pairRank(s);
    if (rank[s] !== Number.MAX_SAFE_INTEGER) {
      heapPush([rank[s], s]);
    }
    const before = prev[s];
    if (before !== NONE) {
      rank[before] = pairRank(before);
      if (rank[before] !== Number.MAX_SAFE_INTEGER) {
        heapPush([rank[before], before]);
      }
    }
  }
  let s = 0;
  while (s < len) {
    emit(s, next[s]);
    s = next[s];
  }
}

/**
 * 单 piece 计数：整 piece 命中直接计 1；否则合并循环计数（带 memo）
 */
function countPiece(piece: string, table: Map<string, number>): number {
  if (piece.length === 0) {
    return 0;
  }
  if (table.has(piece)) {
    return 1;
  }
  const cached = pieceMemo.get(piece);
  if (cached !== undefined) {
    return cached;
  }
  let count = 0;
  const counter = (): void => {
    count += 1;
  };
  if (piece.length > LONG_PIECE) {
    mergeLong(piece, table, counter);
  } else {
    mergeLinear(piece, table, counter);
  }
  if (pieceMemo.size >= PIECE_MEMO_LIMIT) {
    pieceMemo.clear();
  }
  pieceMemo.set(piece, count);
  return count;
}

/**
 * kimi 字节域 BPE 计数：文本 → pre-tokenize → 逐 piece BPE 计数求和
 *
 * @param texts 待计数文本片段
 * @returns token 总数
 */
export function countKimiTokens(texts: readonly string[]): number {
  const table = loadRankTable();
  let total = 0;
  for (const text of texts) {
    if (text.length === 0) {
      continue;
    }
    // 整段一次转 UTF-8 字节串（latin1 载体，与 rank 表同域）；
    // 码点数组仅用于 pre-tokenize 扫描，piece 直接按字节偏移切片，避免逐码点编码
    const bytes = Buffer.from(text, 'utf8').toString('latin1');
    const cps = toCodePoints(text);
    const cpsLen = cps.length;
    // 码点下标 → 字节串偏移映射（piece 边界转换用）
    const byteOffsets = new Array<number>(cpsLen + 1);
    let byteCursor = 0;
    for (let i = 0; i < cpsLen; i += 1) {
      byteOffsets[i] = byteCursor;
      byteCursor += Buffer.byteLength(cps[i], 'utf8');
    }
    byteOffsets[cpsLen] = byteCursor;
    let pos = 0;
    while (pos < cpsLen) {
      const end = nextPiece(cps, pos, cpsLen);
      total += countPiece(bytes.slice(byteOffsets[pos], byteOffsets[end]), table);
      pos = end;
    }
  }
  return total;
}
