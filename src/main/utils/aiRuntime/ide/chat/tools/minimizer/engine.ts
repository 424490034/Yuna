/**
 * minimizerEngine — shell 输出最小化的分派引擎
 * 三态模式：none（原样流式）/ wholeCommand（整段捕获后单次过滤）/
 * segmentedChain（安全 `&&`/`;` 链逐段执行）。任意 guard 失败即回退透传，
 * 保证最小化永远不会成为命令丢失输出的原因。
 * 过滤真正改写文本时，输出携带原文（originalText），由会话层落 artifact 并回填指针。
 */

import { applyFilter, isCommonChainUtility, supportsFilter } from './filters';
import { analyzeCommand, type ChainSegment } from './plan';

/** 捕获输出短于此字符数时原样返回，不做任何过滤 */
export const MIN_MINIMIZE_CHARS = 1000;

/** 可永久改写 shell 自身 fd/解析环境的程序（分段执行无法保持语义） */
const FD_MUTATING_PROGRAMS = new Set(['exec', 'eval', 'source', '.', 'alias', 'unalias']);

/** 最小化器配置 */
export interface MinimizerConfig {
  /** 主开关（关闭时任何命令都不做分段，回退单次执行） */
  enabled: boolean;
  /** 单次捕获字节上限，超限原样透传 */
  maxCaptureBytes: number;
  /** 配置级 kill-switch：被禁用过滤的程序名 */
  disabledPrograms: readonly string[];
}

/** 生产默认配置（默认关闭，与原实现保持一致的 opt-in 语义） */
export const DEFAULT_MINIMIZER_CONFIG: MinimizerConfig = {
  enabled: false,
  maxCaptureBytes: 4 * 1024 * 1024,
  disabledPrograms: [],
};

/** 命令的最小化模式 */
export type MinimizerMode = 'none' | 'wholeCommand' | 'segmentedChain';

/** 最小化输出 */
export interface MinimizerOutput {
  /** 面向模型的可见文本 */
  text: string;
  /** 是否被过滤改写 */
  changed: boolean;
  /** 命中的策略名，或透传原因标签（too-large/piped/compound/unknown/…） */
  filter: string;
  /** 改写时的原始捕获（artifact 回填指针的数据源） */
  originalText?: string;
  /** 原文落 artifact 后的引用 id */
  artifactId?: string;
}

/** 归一化程序名（去路径、去可执行后缀） */
export function normalizeProgram(word: string): string {
  const base = word.split(/[\\/]/).pop() ?? word;
  return base.replace(/\.(exe|cmd|bat)$/i, '');
}

/** 从命令文本解析程序名与其后的首个子命令词（跳过环境赋值与选项） */
export function detectProgram(
  command: string,
  fallbackProgram: string,
): { program: string; subcommand?: string } {
  const tokens = command
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  let at = 0;
  while (at < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[at])) {
    at += 1;
  }
  const program = normalizeProgram(tokens[at] ?? fallbackProgram);
  for (let i = at + 1; i < tokens.length; i += 1) {
    if (!tokens[i].startsWith('-')) {
      return { program, subcommand: tokens[i] };
    }
  }
  return { program };
}

/** 该段程序是否具备可用过滤（或属常见链工具） */
function segmentEligible(segment: ChainSegment, config: MinimizerConfig): boolean {
  const program = normalizeProgram(segment.program);
  if (config.disabledPrograms.includes(program)) {
    return isCommonChainUtility(program);
  }
  return supportsFilter(program) || isCommonChainUtility(program);
}

/** 链中是否存在可处理段 */
function chainHasEligibleSegment(segments: ChainSegment[], config: MinimizerConfig): boolean {
  return segments.some((segment) => segmentEligible(segment, config));
}

/** 链中是否存在可永久改写 shell fd/别名环境的段 */
function chainMutatesShellFds(segments: ChainSegment[]): boolean {
  return segments.some((segment) => FD_MUTATING_PROGRAMS.has(normalizeProgram(segment.program)));
}

/** 返回命令的最小化模式 */
export function modeFor(command: string, config: MinimizerConfig): MinimizerMode {
  const plan = analyzeCommand(command);
  if (plan.kind === 'single') {
    const { program, subcommand } = detectProgram(command, plan.program);
    if (config.disabledPrograms.includes(program)) {
      return 'none';
    }
    return supportsFilter(program, subcommand) ? 'wholeCommand' : 'none';
  }
  if (plan.kind === 'chain') {
    if (
      config.enabled &&
      chainHasEligibleSegment(plan.segments, config) &&
      !chainMutatesShellFds(plan.segments)
    ) {
      return 'segmentedChain';
    }
    return 'none';
  }
  return 'none';
}

/** 命令是否应被捕获以做最小化 */
export function shouldMinimize(command: string, config: MinimizerConfig): boolean {
  return modeFor(command, config) !== 'none';
}

/** 捕获是否低于最小化阈值 */
export function isBelowMinimizeThreshold(captured: string): boolean {
  return captured.length < MIN_MINIMIZE_CHARS;
}

/** 构造 artifact 引用（id 由会话层 artifact store 分配，非内容寻址） */
export function buildArtifactRef(artifactId: string): string {
  return `artifact://${artifactId}`;
}

/** 回填指针文案 */
export function formatArtifactPointer(artifactId: string): string {
  return `\n[full output preserved at ${buildArtifactRef(artifactId)}]`;
}

/** 应用一次性过滤（整段路径） */
function applyWhole(input: {
  command: string;
  captured: string;
  exitCode: number;
  config: MinimizerConfig;
  fallbackProgram: string;
}): MinimizerOutput {
  const passthrough = (label: string): MinimizerOutput => ({
    text: input.captured,
    changed: false,
    filter: label,
  });
  const { program, subcommand } = detectProgram(input.command, input.fallbackProgram);
  if (input.config.disabledPrograms.includes(program) || !supportsFilter(program, subcommand)) {
    return passthrough('unknown');
  }
  const outcome = applyFilter(
    { program, subcommand, command: input.command },
    input.captured,
    input.exitCode,
  );
  if (!outcome.changed) {
    return passthrough(outcome.filter);
  }
  return {
    text: outcome.text,
    changed: true,
    filter: outcome.filter,
    originalText: input.captured,
  };
}

/**
 * 对捕获输出应用最小化。结构性 guard（管道/复合/解析失败/链）与体积 guard
 * 失败时一律原样透传并打上原因标签。
 */
export function applyMinimizer(
  command: string,
  captured: string,
  exitCode: number,
  config: MinimizerConfig = DEFAULT_MINIMIZER_CONFIG,
): MinimizerOutput {
  // info 体积 guard：过短或过大都不值得/不允许过滤
  if (isBelowMinimizeThreshold(captured)) {
    return { text: captured, changed: false, filter: 'below-threshold' };
  }
  if (Buffer.byteLength(captured, 'utf8') > config.maxCaptureBytes) {
    return { text: captured, changed: false, filter: 'too-large' };
  }
  const plan = analyzeCommand(command);
  if (plan.kind === 'piped') {
    return { text: captured, changed: false, filter: 'piped' };
  }
  if (plan.kind === 'chain') {
    // info 整段路径对链保持不透明：无法把交织输出归属回各段
    return { text: captured, changed: false, filter: 'compound' };
  }
  if (plan.kind === 'compound') {
    return { text: captured, changed: false, filter: 'compound' };
  }
  if (plan.kind === 'unsupported') {
    return { text: captured, changed: false, filter: 'parse-error' };
  }
  return applyWhole({
    command,
    captured,
    exitCode,
    config,
    fallbackProgram: plan.program,
  });
}

/** artifact 持久化回调（返回分配的引用 id） */
export type ArtifactPersist = (original: string) => string;

/**
 * 过滤改写时把原文落 artifact 并回填指针；未改写时原样返回。
 * 会话层把该指针拼在可见文本后，模型可据此取回完整输出。
 */
export function minimizeWithArtifact(
  command: string,
  captured: string,
  exitCode: number,
  config: MinimizerConfig,
  persist: ArtifactPersist,
): MinimizerOutput {
  const outcome = applyMinimizer(command, captured, exitCode, config);
  if (!outcome.changed || outcome.originalText === undefined) {
    return outcome;
  }
  const artifactId = persist(outcome.originalText);
  return {
    ...outcome,
    text: `${outcome.text}${formatArtifactPointer(artifactId)}`,
    artifactId,
  };
}
