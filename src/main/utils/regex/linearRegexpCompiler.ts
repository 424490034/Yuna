/**
 * 线性时间正则 · NFA 编译
 *
 * 把语法树编译为带优先级的指令序列：择一与量词用 split 表达择优顺序，
 * 惰性量词交换 split 两个出口，因此无需回溯即可得到与贪婪/惰性一致的匹配结果。
 */
import {
  UnsupportedPatternError,
  type CompiledProgram,
  type Instruction,
  type ParsedPattern,
  type RegexNode,
} from './linearRegexpTypes';

/** 指令数量上限（防止重复展开膨胀） */
const MAX_PROGRAM_SIZE = 50_000;

/** 编译输出 */
interface CompileContext {
  /** 指令序列 */
  instructions: Instruction[];
}

/** 追加指令并返回下标 */
function emit(context: CompileContext, instruction: Instruction): number {
  context.instructions.push(instruction);
  if (context.instructions.length > MAX_PROGRAM_SIZE) {
    throw new UnsupportedPatternError(`program exceeds ${MAX_PROGRAM_SIZE} instructions`);
  }
  return context.instructions.length - 1;
}

/** 追加 split 占位 */
function emitSplit(context: CompileContext): number {
  return emit(context, { op: 'split', first: -1, second: -1 });
}

/** 设置 split 的两个出口 */
function patchSplit(context: CompileContext, at: number, first: number, second: number): void {
  context.instructions[at] = { op: 'split', first, second };
}

/** 设置跳转目标 */
function patchJump(context: CompileContext, at: number, target: number): void {
  context.instructions[at] = { op: 'jmp', target };
}

/** 编译整个模式 */
export function compilePattern(pattern: ParsedPattern): CompiledProgram {
  const context: CompileContext = { instructions: [] };
  emit(context, { op: 'save', slot: 0 });
  compileNode(context, pattern.root);
  emit(context, { op: 'save', slot: 1 });
  emit(context, { op: 'match' });
  return {
    instructions: context.instructions,
    groupCount: pattern.groupCount,
    names: pattern.names,
  };
}

/** 编译单个节点 */
function compileNode(context: CompileContext, node: RegexNode): void {
  switch (node.type) {
    case 'literal':
      emit(context, { op: 'char', set: { ranges: [{ from: node.code, to: node.code }], negated: false } });
      return;
    case 'set':
      emit(context, { op: 'char', set: node.set });
      return;
    case 'anchor':
      emit(context, { op: 'assert', kind: node.kind });
      return;
    case 'wordBoundary':
      emit(context, { op: 'assert', kind: node.negate ? 'notWord' : 'word' });
      return;
    case 'sequence':
      for (const item of node.items) {
        compileNode(context, item);
      }
      return;
    case 'group':
      compileGroup(context, node);
      return;
    case 'alternation':
      compileAlternation(context, node.options);
      return;
    case 'repeat':
      compileRepeat(context, node);
      return;
    default:
      throw new UnsupportedPatternError('unknown syntax node');
  }
}

/** 编译分组（捕获组写入保存槽） */
function compileGroup(context: CompileContext, node: Extract<RegexNode, { type: 'group' }>): void {
  if (!node.capturing) {
    compileNode(context, node.body);
    return;
  }
  emit(context, { op: 'save', slot: node.index * 2 });
  compileNode(context, node.body);
  emit(context, { op: 'save', slot: node.index * 2 + 1 });
}

/** 编译择一分支（靠前分支优先） */
function compileAlternation(context: CompileContext, options: RegexNode[]): void {
  const jumps: number[] = [];
  for (let index = 0; index < options.length - 1; index += 1) {
    const split = emitSplit(context);
    patchSplit(context, split, context.instructions.length, -1);
    compileNode(context, options[index] as RegexNode);
    jumps.push(emit(context, { op: 'jmp', target: -1 }));
    patchSplit(context, split, split + 1, context.instructions.length);
  }
  compileNode(context, options[options.length - 1] as RegexNode);
  const end = context.instructions.length;
  for (const jump of jumps) {
    patchJump(context, jump, end);
  }
}

/** 编译重复节点 */
function compileRepeat(context: CompileContext, node: Extract<RegexNode, { type: 'repeat' }>): void {
  for (let count = 0; count < node.min; count += 1) {
    compileNode(context, node.body);
  }
  if (node.max === Infinity) {
    const split = emitSplit(context);
    const bodyStart = context.instructions.length;
    compileNode(context, node.body);
    emit(context, { op: 'jmp', target: split });
    const after = context.instructions.length;
    if (node.lazy) {
      patchSplit(context, split, after, bodyStart);
    } else {
      patchSplit(context, split, bodyStart, after);
    }
    return;
  }
  const optional = node.max - node.min;
  const splits: number[] = [];
  for (let count = 0; count < optional; count += 1) {
    splits.push(emitSplit(context));
    compileNode(context, node.body);
  }
  const after = context.instructions.length;
  for (const split of splits) {
    if (node.lazy) {
      patchSplit(context, split, after, split + 1);
    } else {
      patchSplit(context, split, split + 1, after);
    }
  }
}
