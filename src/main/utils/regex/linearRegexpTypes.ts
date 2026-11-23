/**
 * 线性时间正则 · 类型定义
 *
 * 用 Thompson NFA 描述模式：字符集由码点区间表示，指令只含拆分/跳转/字符/断言，
 * 执行按输入位置同步推进，因此匹配代价与文本长度成线性关系，不存在回溯爆炸。
 */

/** 单段码点区间（闭区间） */
export interface CharRange {
  /** 区间起点（含） */
  from: number;
  /** 区间终点（含） */
  to: number;
}

/** 字符集合（可为反集） */
export interface CharSet {
  /** 正向区间清单 */
  ranges: readonly CharRange[];
  /** 是否取反 */
  negated: boolean;
}

/** 单码元字面量 */
export interface LiteralNode {
  type: 'literal';
  /** UTF-16 码元 */
  code: number;
}

/** 字符集合节点（点号、字符类、转义类共用） */
export interface SetNode {
  type: 'set';
  set: CharSet;
}

/** 行首/行尾断言 */
export interface AnchorNode {
  type: 'anchor';
  kind: 'start' | 'end';
}

/** 单词边界断言 */
export interface WordBoundaryNode {
  type: 'wordBoundary';
  negate: boolean;
}

/** 分组节点（捕获组带编号） */
export interface GroupNode {
  type: 'group';
  capturing: boolean;
  /** 捕获组编号；非捕获组为 0 */
  index: number;
  body: RegexNode;
}

/** 顺序连接 */
export interface SequenceNode {
  type: 'sequence';
  items: RegexNode[];
}

/** 择一分支（靠前者优先） */
export interface AlternationNode {
  type: 'alternation';
  options: RegexNode[];
}

/** 重复节点 */
export interface RepeatNode {
  type: 'repeat';
  /** 最少次数 */
  min: number;
  /** 最多次数（Infinity 表示无上限） */
  max: number;
  /** 是否惰性 */
  lazy: boolean;
  body: RegexNode;
}

/** 正则语法树节点 */
export type RegexNode =
  | LiteralNode
  | SetNode
  | AnchorNode
  | WordBoundaryNode
  | GroupNode
  | SequenceNode
  | AlternationNode
  | RepeatNode;

/** 解析结果 */
export interface ParsedPattern {
  /** 语法树 */
  root: RegexNode;
  /** 捕获组数量（不含整段匹配） */
  groupCount: number;
  /** 命名组映射（名称 → 组编号） */
  names: ReadonlyMap<string, number>;
}

/** 断言类型 */
export type InstructionKind = 'start' | 'end' | 'word' | 'notWord';

/** NFA 指令 */
export type Instruction =
  | { op: 'char'; set: CharSet }
  | { op: 'split'; first: number; second: number }
  | { op: 'jmp'; target: number }
  | { op: 'save'; slot: number }
  | { op: 'assert'; kind: InstructionKind }
  | { op: 'match' };

/** 编译后的程序 */
export interface CompiledProgram {
  /** 指令序列 */
  instructions: Instruction[];
  /** 捕获组数量 */
  groupCount: number;
  /** 命名组映射 */
  names: ReadonlyMap<string, number>;
}

/** 不支持的语法（避免静默退化为回溯实现） */
export class UnsupportedPatternError extends Error {
  constructor(message: string) {
    super(`Unsupported pattern: ${message}`);
    this.name = 'UnsupportedPatternError';
  }
}
