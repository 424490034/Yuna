/**
 * minimizerPlan — 命令结构安全判定（引号感知的轻量 shell 结构扫描）
 * 判定哪些命令形态可被安全地整体改写、哪些必须原样透传：
 * - 含管道 `|` 的管线整体不透明（下游 awk/jq/rg 可能在解析输出）；
 * - 含 `||`、后台 `&`、子 shell、命令替换、进程替换、here-doc、复合块者不放行；
 * - 仅由 `&&` / `;` 连接的单命令链可逐段处理，但整段缓冲仍不透明；
 * - 其余为单一简单命令，可走整段过滤路径。
 */

/** 安全 `&&` / `;` 链的一段 */
export interface ChainSegment {
  /** 该段命令原文 */
  command: string;
  /** 段首程序名（剥离环境赋值前缀与路径） */
  program: string;
  /** 是否仅在前一段成功后执行（紧随 `&&`） */
  runIfPreviousSucceeded: boolean;
  /** 后随 `&&` 时应抑制 errexit 的标记 */
  suppressErrexit: boolean;
}

/** 命令结构分析结果 */
export type CommandPlan =
  | { kind: 'single'; program: string }
  | { kind: 'chain'; segments: ChainSegment[] }
  | { kind: 'piped' }
  | { kind: 'compound' }
  | { kind: 'unsupported' };

/** 结构性不安全标记的扫描结果 */
interface StructureScan {
  /** 顶层 `|` 管道 */
  sawPipe: boolean;
  /** 顶层 `||` */
  sawOr: boolean;
  /** 顶层后台 `&` */
  sawBackground: boolean;
  /** 命令替换 `$(` 或反引号 */
  sawCommandSub: boolean;
  /** 进程替换 `<(` / `>(` */
  sawProcessSub: boolean;
  /** 子 shell / 分组括号 或 花括号块 */
  sawSubshell: boolean;
  /** here-doc `<<` */
  sawHeredoc: boolean;
  /** 复合关键字（if/for/while/case/function/…）或 `[[` */
  sawKeyword: boolean;
  /** 取反前缀 `!` */
  sawBang: boolean;
  /** 引号在扫描结束时未闭合 */
  unbalanced: boolean;
  /** 顶层 `&&` 与 `;` 的切分点 */
  splits: Array<{ index: number; length: number; op: '&&' | ';' }>;
}

/** 复合关键字词表（作为段首词出现即视为复合结构） */
const COMPOUND_KEYWORDS = new Set([
  'if',
  'then',
  'elif',
  'else',
  'fi',
  'for',
  'while',
  'until',
  'do',
  'done',
  'case',
  'esac',
  'function',
  'select',
  'time',
]);

/** 扫描顶层结构标记（引号内内容不参与判定） */
function scanStructure(command: string): StructureScan {
  const scan: StructureScan = {
    sawPipe: false,
    sawOr: false,
    sawBackground: false,
    sawCommandSub: false,
    sawProcessSub: false,
    sawSubshell: false,
    sawHeredoc: false,
    sawKeyword: false,
    sawBang: false,
    unbalanced: false,
    splits: [],
  };
  let single = false;
  let double = false;
  let escaped = false;
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && !single) {
      escaped = true;
      continue;
    }
    if (single) {
      if (ch === "'") single = false;
      continue;
    }
    if (double) {
      if (ch === '"') {
        double = false;
      } else if (ch === '$' && command[i + 1] === '(') {
        scan.sawCommandSub = true;
      } else if (ch === '`') {
        scan.sawCommandSub = true;
      }
      continue;
    }
    if (ch === "'") {
      single = true;
      continue;
    }
    if (ch === '"') {
      double = true;
      continue;
    }
    const two = command.slice(i, i + 2);
    if (two === '&&') {
      scan.splits.push({ index: i, length: 2, op: '&&' });
      i += 1;
      continue;
    }
    if (two === '||') {
      scan.sawOr = true;
      i += 1;
      continue;
    }
    if (two === '<<') {
      scan.sawHeredoc = true;
      i += 1;
      continue;
    }
    if ((two === '<(' || two === '>(') || (ch === '$' && command[i + 1] === '(')) {
      scan.sawProcessSub = true;
      if (ch === '$') i += 1;
      continue;
    }
    if (ch === '`') {
      scan.sawCommandSub = true;
      continue;
    }
    if (ch === '|') {
      scan.sawPipe = true;
      continue;
    }
    if (ch === ';') {
      scan.splits.push({ index: i, length: 1, op: ';' });
      continue;
    }
    if (ch === '&') {
      scan.sawBackground = true;
      continue;
    }
    if (ch === '(' || ch === ')' || ch === '{' || ch === '}') {
      scan.sawSubshell = true;
      continue;
    }
    if (two === '[[' || two === ']]') {
      scan.sawKeyword = true;
      i += 1;
      continue;
    }
    if (ch === '!' && (i === 0 || /\s/.test(command[i - 1]))) {
      scan.sawBang = true;
    }
  }
  scan.unbalanced = single || double;
  return scan;
}

/** 段首程序名：跳过 `KEY=value` 环境赋值前缀，取路径 basename 并剥离常见可执行后缀 */
function programOf(segment: string): string {
  // info 先剥离前置环境赋值（值可为引号包裹、可含空格），再取段首程序名
  let rest = segment.trim();
  for (let guard = 0; guard < 32; guard += 1) {
    const matched = /^[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|[^\s]*)/.exec(rest);
    if (!matched) {
      break;
    }
    rest = rest.slice(matched[0].length).trim();
  }
  const word = rest.split(/\s+/).filter(Boolean)[0] ?? '';
  if (word === '' || COMPOUND_KEYWORDS.has(word)) {
    return '';
  }
  const base = word.split(/[\\/]/).pop() ?? word;
  return base.replace(/\.(exe|cmd|bat)$/i, '');
}

/** 段是否含不安全词（命令替换 / 进程替换 / 复合关键字） */
function segmentIsSafe(segment: string): boolean {
  // info 只校验段首程序名（跳过环境赋值前缀）：复合关键字出现在参数位（如 `printf done`）不应判为不安全
  const words = segment.trim().split(/\s+/).filter(Boolean);
  const head = words.find((word) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(word));
  return head !== undefined && !COMPOUND_KEYWORDS.has(head);
}

/** 按顶层 `&&` / `;` 切分安全链（未含不安全标记时调用） */
function splitChain(command: string, scan: StructureScan): ChainSegment[] | null {
  const points = [...scan.splits].sort((a, b) => a.index - b.index);
  const boundaries: Array<{ start: number; end: number; op: '&&' | ';' | null }> = [];
  let cursor = 0;
  for (const point of points) {
    boundaries.push({ start: cursor, end: point.index, op: point.op });
    cursor = point.index + point.length;
  }
  boundaries.push({ start: cursor, end: command.length, op: null });
  const segments: ChainSegment[] = [];
  for (let i = 0; i < boundaries.length; i += 1) {
    const boundary = boundaries[i];
    const text = command.slice(boundary.start, boundary.end).trim();
    if (text === '') {
      return null;
    }
    if (!segmentIsSafe(text)) {
      return null;
    }
    const program = programOf(text);
    if (program === '') {
      return null;
    }
    segments.push({
      command: text,
      program,
      runIfPreviousSucceeded: i > 0 && boundaries[i - 1].op === '&&',
      suppressErrexit: boundary.op === '&&',
    });
  }
  return segments;
}

/** 分析命令结构 */
export function analyzeCommand(command: string): CommandPlan {
  if (command.trim() === '') {
    return { kind: 'unsupported' };
  }
  const scan = scanStructure(command);
  if (scan.unbalanced) {
    return { kind: 'unsupported' };
  }
  const unsafe =
    scan.sawOr ||
    scan.sawBackground ||
    scan.sawCommandSub ||
    scan.sawProcessSub ||
    scan.sawSubshell ||
    scan.sawHeredoc ||
    scan.sawKeyword ||
    scan.sawBang;
  if (!unsafe) {
    const segments = splitChain(command, scan);
    if (segments && segments.length >= 2) {
      return { kind: 'chain', segments };
    }
    // info 出现分隔符却切出空段（如 `a && && b`、`;`）属语法错误形态
    if (segments === null && scan.splits.length > 0) {
      return { kind: 'unsupported' };
    }
    if (scan.sawPipe) {
      return { kind: 'piped' };
    }
    const program = programOf(command);
    return program === '' ? { kind: 'unsupported' } : { kind: 'single', program };
  }
  // info 不安全形态：单段含管道归为管线（下游消费者在解析），其余为复合结构
  if (scan.sawPipe && !scan.sawOr && !scan.sawBackground && scan.splits.length === 0) {
    return { kind: 'piped' };
  }
  return { kind: 'compound' };
}

/** 仅含 `&&`/`;` 的安全链 */
export function chainSegments(plan: CommandPlan): ChainSegment[] | null {
  return plan.kind === 'chain' ? plan.segments : null;
}
