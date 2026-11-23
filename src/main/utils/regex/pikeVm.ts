/**
 * 线性时间正则 · Pike VM
 *
 * 每个输入位置维护一组同优先级有序线程，字符指令消费一个码元后进入下一位置，
 * 到达 match 时丢弃更低优先级线程并记录结果。整体复杂度 O(文本长度 × 指令数)，
 * 不存在回溯路径，因此可安全处理用户自定义模式。
 */
import { charsetContains, isLineTerminator, isWordCode } from './charClass';
import type { CompiledProgram, InstructionKind } from './linearRegexpTypes';

/** 运行时标志 */
export interface VmFlags {
  /** 忽略大小写 */
  ignoreCase: boolean;
  /** 多行锚点 */
  multiline: boolean;
}

/** 匹配结果（捕获槽 -1 表示未参与） */
export interface VmMatch {
  /** 起点 */
  start: number;
  /** 终点（不含） */
  end: number;
  /** 捕获槽（2 个一组） */
  captures: number[];
}

/** 待处理线程 */
interface Thread {
  /** 当前指令 */
  pc: number;
  /** 捕获槽 */
  captures: number[];
}

/** 同位置线程表（按 pc 去重，保留最高优先级） */
class ThreadList {
  readonly items: Thread[] = [];

  /** 去重标记 */
  private readonly seen: Int32Array;

  /** 当前代际 */
  private generation = -1;

  constructor(size: number) {
    this.seen = new Int32Array(size).fill(-1);
  }

  /** 开启新一代（清空去重状态） */
  begin(): void {
    this.generation += 1;
    this.items.length = 0;
  }

  /** 是否已访问过该指令 */
  has(pc: number): boolean {
    return this.seen[pc] === this.generation;
  }

  /** 标记指令已访问 */
  mark(pc: number): void {
    this.seen[pc] = this.generation;
  }

  /** 追加终端线程 */
  push(thread: Thread): void {
    this.items.push(thread);
  }
}

/** 断言在当前偏移是否成立 */
function assertHolds(kind: InstructionKind, text: string, pos: number, flags: VmFlags): boolean {
  switch (kind) {
    case 'start':
      return pos === 0 || (flags.multiline && isLineTerminator(text.charCodeAt(pos - 1)));
    case 'end':
      return pos === text.length || (flags.multiline && isLineTerminator(text.charCodeAt(pos)));
    case 'word':
      return isWordCode(previousCode(text, pos)) !== isWordCode(nextCode(text, pos));
    case 'notWord':
      return isWordCode(previousCode(text, pos)) === isWordCode(nextCode(text, pos));
    default:
      return false;
  }
}

/** 前一码元（越界返回 -1） */
function previousCode(text: string, pos: number): number {
  return pos > 0 ? text.charCodeAt(pos - 1) : -1;
}

/** 当前码元（越界返回 -1） */
function nextCode(text: string, pos: number): number {
  return pos < text.length ? text.charCodeAt(pos) : -1;
}

/** 沿空转移把线程加入列表（深度优先，先入者优先级高） */
function addThread(
  list: ThreadList,
  program: CompiledProgram,
  pc: number,
  captures: number[],
  pos: number,
  text: string,
  flags: VmFlags,
): void {
  const stack: Thread[] = [{ pc, captures }];
  while (stack.length > 0) {
    const thread = stack.pop() as Thread;
    if (list.has(thread.pc)) {
      continue;
    }
    const instruction = program.instructions[thread.pc];
    if (!instruction) {
      continue;
    }
    list.mark(thread.pc);
    switch (instruction.op) {
      case 'char':
      case 'match':
        list.push(thread);
        break;
      case 'jmp':
        stack.push({ pc: instruction.target, captures: thread.captures });
        break;
      case 'split':
        stack.push({ pc: instruction.second, captures: thread.captures });
        stack.push({ pc: instruction.first, captures: thread.captures });
        break;
      case 'save': {
        const next = thread.captures.slice();
        next[instruction.slot] = pos;
        stack.push({ pc: thread.pc + 1, captures: next });
        break;
      }
      case 'assert':
        if (assertHolds(instruction.kind, text, pos, flags)) {
          stack.push({ pc: thread.pc + 1, captures: thread.captures });
        }
        break;
      default:
        break;
    }
  }
}

/** 创建初始捕获槽 */
function initialCaptures(program: CompiledProgram): number[] {
  return new Array<number>(2 * (program.groupCount + 1)).fill(-1);
}

/**
 * 从 `from` 起查找最左优先匹配
 * @param program 编译程序
 * @param text 输入文本
 * @param from 起始偏移
 * @param options 锚定与标志
 */
export function findMatch(
  program: CompiledProgram,
  text: string,
  from: number,
  options: { anchored: boolean; flags: VmFlags },
): VmMatch | undefined {
  let current = new ThreadList(program.instructions.length);
  let next = new ThreadList(program.instructions.length);
  current.begin();
  let matched: VmMatch | undefined;
  const captures = initialCaptures(program);
  for (let pos = from; pos <= text.length; pos += 1) {
    next.begin();
    if (!matched && (!options.anchored || pos === from)) {
      addThread(current, program, 0, captures, pos, text, options.flags);
    }
    for (const thread of current.items) {
      const instruction = program.instructions[thread.pc];
      if (instruction?.op === 'char') {
        if (pos < text.length) {
          const code = text.charCodeAt(pos);
          if (charsetContains(instruction.set, code, options.flags.ignoreCase)) {
            addThread(next, program, thread.pc + 1, thread.captures, pos + 1, text, options.flags);
          }
        }
      } else if (instruction?.op === 'match') {
        matched = { start: thread.captures[0] ?? pos, end: pos, captures: thread.captures };
        break;
      }
    }
    if (pos === text.length) {
      break;
    }
    const swap = current;
    current = next;
    next = swap;
    if (matched && current.items.length === 0) {
      break;
    }
  }
  return matched;
}
