/**
 * minimizerFilters — 内建命令过滤策略分派表
 * 覆盖 30+ 常用命令：按「程序 × 子命令」解析出过滤策略，
 * 针对输出语义（列表 / 测试 / 静态检查 / git / 包管理 / 构建 / 容器 / 云 / 二进制）
 * 做去噪与封顶，保持错误与摘要可见。
 */

import type { CapClass } from './primitives';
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

/** 过滤策略 */
export type FilterStrategy =
  | 'listing'
  | 'tests'
  | 'lint'
  | 'git'
  | 'pkg'
  | 'build'
  | 'docker'
  | 'cloud'
  | 'jsTools'
  | 'binary'
  | 'generic';

/** 程序 → 默认策略表（键为剥离路径与后缀后的程序名） */
const PROGRAM_STRATEGY: Record<string, FilterStrategy> = {
  // info 列表类（文件/目录/行计数/文本抽取）
  ls: 'listing',
  tree: 'listing',
  find: 'listing',
  grep: 'listing',
  rg: 'listing',
  wc: 'listing',
  cat: 'listing',
  read: 'listing',
  stat: 'listing',
  du: 'listing',
  df: 'listing',
  jq: 'listing',
  // info 测试运行器
  jest: 'tests',
  vitest: 'tests',
  playwright: 'tests',
  pytest: 'tests',
  rspec: 'tests',
  rake: 'tests',
  // info 静态检查与类型检查
  tsc: 'lint',
  eslint: 'lint',
  biome: 'lint',
  oxlint: 'lint',
  shellcheck: 'lint',
  markdownlint: 'lint',
  yamllint: 'lint',
  hadolint: 'lint',
  pyright: 'lint',
  basedpyright: 'lint',
  mypy: 'lint',
  ruff: 'lint',
  rubocop: 'lint',
  rustfmt: 'lint',
  // info 版本控制
  git: 'git',
  yadm: 'git',
  // info 包管理与安装器
  npm: 'pkg',
  pnpm: 'pkg',
  yarn: 'pkg',
  pip: 'pkg',
  pip3: 'pkg',
  brew: 'pkg',
  composer: 'pkg',
  poetry: 'pkg',
  bundle: 'pkg',
  uv: 'pkg',
  bun: 'pkg',
  bunx: 'pkg',
  // info 构建与编译
  cargo: 'build',
  make: 'build',
  cmake: 'build',
  ctest: 'build',
  ninja: 'build',
  gtest: 'build',
  gradle: 'build',
  gradlew: 'build',
  mvn: 'build',
  mvnw: 'build',
  dotnet: 'build',
  go: 'build',
  'golangci-lint': 'build',
  // info 容器与编排
  docker: 'docker',
  kubectl: 'docker',
  helm: 'docker',
  // info 云端与网络
  aws: 'cloud',
  curl: 'cloud',
  wget: 'cloud',
  psql: 'cloud',
  gh: 'cloud',
  glab: 'cloud',
  // info JS 工具链
  next: 'jsTools',
  prettier: 'jsTools',
  prisma: 'jsTools',
  // info 二进制与十六进制查看
  xxd: 'binary',
  strings: 'binary',
  od: 'binary',
  // info 其他
  env: 'generic',
  ps: 'generic',
  ping: 'generic',
  ssh: 'generic',
  sops: 'generic',
  summary: 'generic',
  python: 'generic',
  python3: 'generic',
  py: 'generic',
  rails: 'generic',
};

/** JS 包装器可再分派的被包裹工具 */
const WRAPPED_TOOLS = new Set([
  'tsc',
  'eslint',
  'biome',
  'jest',
  'vitest',
  'playwright',
  'ruff',
  'mypy',
  'pytest',
  'prettier',
]);

/** 从 `run <script>` / `-m <tool>` 形态取被调用的词 */
function runInvokedWord(command: string): string | null {
  const tokens = command
    .split(/[\s;|&]+/)
    .map((token) => token.trim())
    .filter(Boolean);
  const at = tokens.findIndex((token) => token === 'run' || token === '-m' || token === '--module');
  if (at < 0) {
    return null;
  }
  return tokens.slice(at + 1).find((token) => !token.startsWith('-')) ?? null;
}

/** 解析（程序，子命令，命令原文）对应的过滤策略 */
export function resolveStrategy(
  program: string,
  subcommand: string | undefined,
  command: string,
): FilterStrategy | null {
  const base = (PROGRAM_STRATEGY[program] ?? null) as FilterStrategy | null;
  if (program === 'npx' || program === 'bunx' || subcommand === 'dlx') {
    // info 包装器：紧随程序名的子命令词优先，其次命令原文中的 run/-m 被调用词
    const invoked =
      subcommand && WRAPPED_TOOLS.has(subcommand) ? subcommand : runInvokedWord(command);
    return invoked && WRAPPED_TOOLS.has(invoked)
      ? (PROGRAM_STRATEGY[invoked] ?? 'jsTools')
      : 'jsTools';
  }
  if (program === 'npm' || program === 'pnpm' || program === 'yarn') {
    const invoked = runInvokedWord(command);
    if (subcommand === 'test' || subcommand === 't') return 'tests';
    if (invoked && WRAPPED_TOOLS.has(invoked)) return PROGRAM_STRATEGY[invoked] ?? base;
    if (invoked && /^(lint|typecheck|type-check)(:|$)/.test(invoked)) return 'lint';
    if (invoked && /^(test|spec|vitest|jest)(:|$)/.test(invoked)) return 'tests';
  }
  if (program === 'go' || program === 'cargo') {
    if (subcommand === 'test') return 'tests';
  }
  if (program === 'bundle' && subcommand === 'exec') {
    const invoked = runInvokedWord(command);
    return invoked ? PROGRAM_STRATEGY[invoked] ?? base : base;
  }
  return base;
}

/** 程序（含子命令）是否内建过滤支持 */
export function supportsFilter(program: string, subcommand?: string): boolean {
  // info 包装器形态：被包裹工具在命令原文中二次解析，恒接受
  if (subcommand !== undefined && (program === 'pnpm' || program === 'uv')) {
    return true;
  }
  if (program === 'npx' || program === 'bunx') {
    return true;
  }
  return Object.prototype.hasOwnProperty.call(PROGRAM_STRATEGY, program);
}

/** 某段落程序是否属常见链工具（自身无过滤但在链中触发分段执行） */
const COMMON_CHAIN_UTILITIES = new Set([
  'echo',
  'printf',
  'head',
  'tail',
  'file',
  'which',
  'type',
  'sed',
  'awk',
  'sleep',
  'seq',
  'cp',
  'mv',
  'rm',
  'mkdir',
  'rmdir',
  'touch',
  'basename',
  'dirname',
  'realpath',
  'readlink',
  'true',
  'false',
  'test',
  'cd',
  'pwd',
  'env',
  'export',
  'set',
  'unset',
  'exit',
  'source',
]);

/** 是否为常见链工具 */
export function isCommonChainUtility(program: string): boolean {
  return COMMON_CHAIN_UTILITIES.has(program);
}

/** 过滤器输入上下文 */
export interface FilterContext {
  program: string;
  subcommand?: string;
  command: string;
}

/** 过滤器输出 */
export interface FilterOutcome {
  text: string;
  changed: boolean;
  filter: string;
}

/** 错误/失败特征行 */
const ERROR_LINE_RE =
  /(\b(?:error|Error|ERROR|fail|FAIL|failed|FAILED|panic|FAILING|exception|Exception)\b|✕|✗|×|✖|AssertionError|Traceback|not ok)/;

/** 保留匹配行并封顶（无匹配行时返回 null 交由调用方决策） */
function keepMatched(input: string, capClass: CapClass): string | null {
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

/** git 类：状态/差异/日志分别压缩 */
function applyGit(input: string, command: string): string {
  const condense = (): string => {
    const kept = keepLines(input, [
      (line) => /^(?:\s*[MADRCU?!]{1,2}\s|\?\?|##|[+-]{3}\s|@@|\+\+\+|---)/.test(line),
      (line) => /(\bcommit\b|\bAuthor:|\bDate:|\bmodified:|\bdeleted:|\brenamed:)/.test(line),
    ]);
    return splitLines(kept).length === 0 ? headTailCap(input, 'list') : headTailCap(kept, 'list');
  };
  if (/\bstatus\b/.test(command) || /\bdiff\b/.test(command) || /\bshow\b/.test(command)) {
    return condense();
  }
  return headTailCap(stripAnsi(input), 'list');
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

/** JS 工具链类：去 ANSI + 首尾保留 */
function applyJsTools(input: string): string {
  return headTailLines(dedupConsecutiveLines(stripAnsi(input)), 120, 80);
}

/** 二进制查看类：保留头部并按行截断 */
function applyBinary(input: string): string {
  const truncated = splitLines(input)
    .slice(0, 60)
    .map((line) => truncateLine(line, 200));
  return `${truncated.join('\n')}\n`;
}

/** 通用类：折叠重复行 + 首尾保留 */
function applyGeneric(input: string): string {
  return headTailLines(dedupConsecutiveLines(stripAnsi(input)), 120, 80);
}

/** 依策略执行过滤 */
function runStrategy(strategy: FilterStrategy, input: string, exitCode: number, command: string): string {
  switch (strategy) {
    case 'listing':
      return applyListing(input);
    case 'tests':
      return applyTests(input, exitCode);
    case 'lint':
      return applyLint(input);
    case 'git':
      return applyGit(input, command);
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
  const text = runStrategy(strategy, input, exitCode, ctx.command);
  return { text, changed: text !== input, filter: strategy };
}
