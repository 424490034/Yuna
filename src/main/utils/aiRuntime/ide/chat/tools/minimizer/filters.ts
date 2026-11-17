/**
 * minimizerFilters — 内建命令过滤策略执行
 * 覆盖列表 / 测试 / 静态检查 / git / 包管理 / 构建 / 容器 / 云 / 二进制等输出语义，
 * 做去噪与封顶，保持错误与摘要可见；策略登记见 filterRegistry。
 */

import { condenseGitDiff, condenseDiffStat } from './gitDiff';
import { condenseGitStatus } from './gitStatus';
import {
  isCommonChainUtility,
  resolveStrategy,
  supportsFilter,
  type FilterContext,
  type FilterOutcome,
  type FilterStrategy,
} from './filterRegistry';
import {
  dedupConsecutiveLines,
  groupByFile,
  headTailCap,
  headTailLines,
  keepLines,
  splitLines,
  stripAnsi,
  stripLines,
  tailLinesOnly,
  truncateLine,
} from './primitives';
import { compressSafely, isParseableJson } from './safeCompress';

export { isCommonChainUtility, resolveStrategy, supportsFilter };
export type { FilterContext, FilterOutcome, FilterStrategy };

/** 错误/失败特征行 */
const ERROR_LINE_RE =
  /(\b(?:error|Error|ERROR|fail|FAIL|failed|FAILED|panic|FAILING|exception|Exception)\b|✕|✗|×|✖|AssertionError|Traceback|not ok)/;

/** 保留匹配行并封顶（无匹配行时返回 null 交由调用方决策） */
function keepMatched(input: string, capClass: 'errors' | 'warnings'): string | null {
  const kept = keepLines(input, [(line) => ERROR_LINE_RE.test(line)]);
  return splitLines(kept).length === 0 ? null : headTailCap(kept, capClass);
}

/** 列表类：折叠重复行后按 list 封顶 */
function applyListing(input: string): string {
  return headTailCap(dedupConsecutiveLines(input), 'list');
}

/** 测试类：保留失败行与尾部摘要，全绿时仅留尾部摘要 */
function applyTests(input: string, exitCode: number): string {
  const matched = keepMatched(input, 'errors');
  if (matched !== null) {
    return matched;
  }
  if (exitCode !== 0) {
    return headTailLines(input, 40, 120);
  }
  return tailLinesOnly(input, 40);
}

/** 静态检查类：按文件归组后封顶 */
function applyLint(input: string): string {
  const grouped = groupByFile(input, 5);
  return headTailCap(grouped, 'errors');
}

/** git 类：状态 / 差异 / 日志分别压缩 */
function applyGit(input: string, command: string, subcommand?: string): string {
  const cleaned = stripAnsi(input);
  // info status：短/长格式统一汇总；机器可读格式原样透传
  if (subcommand === 'status' || /\bstatus\b/.test(command)) {
    if (/(?:--porcelain|-z|--null)\b/.test(command)) {
      return cleaned;
    }
    return condenseGitStatus(cleaned);
  }
  // info diff --stat：按文件统计，覆盖 Bin/纯重命名/模式变更
  if (subcommand === 'diff' && /--stat(?:=|\b)/.test(command)) {
    return condenseDiffStat(cleaned);
  }
  // info diff/show：有实际增删/二进制/重命名/模式变更时压缩，否则透传
  if (subcommand === 'diff' || subcommand === 'show') {
    return condenseGitDiff(cleaned);
  }
  const kept = keepLines(cleaned, [
    (line) => /^(?:\s*[MADRCU?!]{1,2}\s|\?\?|##|[+-]{3}\s|@@|\+\+\+|---)/.test(line),
    (line) => /(\bcommit\b|\bAuthor:|\bDate:|\bmodified:|\bdeleted:|\brenamed:)/.test(line),
  ]);
  return splitLines(kept).length === 0 ? headTailCap(cleaned, 'list') : headTailCap(kept, 'list');
}

/** 包管理类：剥离进度噪声后封顶 */
function applyPkg(input: string): string {
  const cleaned = stripLines(input, [
    (line) => line.trim() === '',
    (line) => /^[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]\s/.test(line),
    (line) => /^(Downloading|Installing|Progress:|Resolving|Fetching|Building)\b/.test(line),
    (line) => /^\s*\[[=#.]+\]/.test(line),
  ]);
  return headTailCap(cleaned, 'warnings');
}

/** 构建类：优先保留编译错误，无错误行则保留尾部 */
function applyBuild(input: string, exitCode: number): string {
  const cleaned = stripLines(input, [
    (line) => line.trim() === '',
    (line) => /^\s*Compiling\b/.test(line),
    (line) => /^\s*(Finished|Running)\b/.test(line),
  ]);
  const matched = keepMatched(cleaned, 'errors');
  if (matched !== null) {
    return matched;
  }
  return exitCode !== 0 ? headTailCap(cleaned, 'warnings') : tailLinesOnly(cleaned, 40);
}

/** 容器类：保留错误行后封顶 */
function applyDocker(input: string): string {
  const matched = keepMatched(input, 'warnings');
  return matched ?? headTailCap(input, 'warnings');
}

/** 云端/网络类：逐行截断后按 inventory 封顶 */
function applyCloud(input: string): string {
  const truncated = splitLines(input)
    .map((line) => truncateLine(line, 400))
    .join('\n');
  return headTailCap(`${truncated}\n`, 'inventory');
}

/** JS 工具链类：去 ANSI 后做安全压缩（重复行/空白），失败回退首尾保留 */
function applyJsTools(input: string): string {
  const compressed = compressSafely(stripAnsi(input));
  return compressed.changed
    ? compressed.text
    : headTailLines(dedupConsecutiveLines(stripAnsi(input)), 120, 80);
}

/** 二进制查看类：保留头部并按行截断 */
function applyBinary(input: string): string {
  const truncated = splitLines(input)
    .slice(0, 60)
    .map((line) => truncateLine(line, 200));
  return `${truncated.join('\n')}\n`;
}

/** 通用类：优先安全压缩，未达收益时回退首尾保留 */
function applyGeneric(input: string): string {
  const compressed = compressSafely(stripAnsi(input));
  return compressed.changed
    ? compressed.text
    : headTailLines(dedupConsecutiveLines(stripAnsi(input)), 120, 80);
}

/** 整体保留上限（字节）：短补丁与结构化输出原样交给下游 */
const WHOLE_OUTPUT_BYTES = 16 * 1024;

/**
 * 该命令的短输出是否应整体保留。
 * @param ctx 过滤上下文
 * @param input 原始输出
 * @returns 是否整体保留
 */
function keepsWholeOutput(ctx: FilterContext, input: string): boolean {
  if (Buffer.byteLength(input, 'utf8') > WHOLE_OUTPUT_BYTES) {
    return false;
  }
  if (ctx.program === 'jq' || ctx.program === 'ssh') {
    return true;
  }
  if (ctx.program !== 'git') {
    return false;
  }
  if (!/\b(?:diff|show)\b/.test(ctx.command)) {
    return false;
  }
  // info 统计/清单/自定义格式输出不是完整补丁，仍需压缩
  return !/(?:--stat|--name-only|--name-status|--numstat|--shortstat|--summary|--dirstat|--format|--pretty)\b/.test(
    ctx.command,
  );
}

/** 依策略执行过滤 */
function runStrategy(params: {
  strategy: FilterStrategy;
  text: string;
  exitCode: number;
  ctx: FilterContext;
}): string {
  const { strategy, text: input, exitCode, ctx } = params;
  switch (strategy) {
    case 'listing':
      return applyListing(input);
    case 'tests':
      return applyTests(input, exitCode);
    case 'lint':
      return applyLint(input);
    case 'git':
      return applyGit(input, ctx.command, ctx.subcommand);
    case 'pkg':
      return applyPkg(input);
    case 'build':
      return applyBuild(input, exitCode);
    case 'docker':
      return applyDocker(input);
    case 'cloud':
      return applyCloud(input);
    case 'jsTools':
      return applyJsTools(input);
    case 'binary':
      return applyBinary(input);
    default:
      return applyGeneric(input);
  }
}

/**
 * 应用匹配的过滤策略；无匹配策略或过滤未改变文本时 changed=false
 */
export function applyFilter(ctx: FilterContext, input: string, exitCode: number): FilterOutcome {
  const strategy = resolveStrategy(ctx.program, ctx.subcommand, ctx.command);
  if (strategy === null) {
    return { text: input, changed: false, filter: 'none' };
  }
  // info 可整体解析的 JSON 不改写：下游消费者仍能按原结构解析
  if (isParseableJson(input)) {
    return { text: input, changed: false, filter: `${strategy}:json` };
  }
  // info 短补丁 / jq / ssh 输出整体保留，避免截断比节省更重要
  if (keepsWholeOutput(ctx, input)) {
    return { text: input, changed: false, filter: `${strategy}:whole` };
  }
  const text = runStrategy({ strategy, text: input, exitCode, ctx });
  return { text, changed: text !== input, filter: strategy };
}
