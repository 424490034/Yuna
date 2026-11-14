/**
 * minimizerFilterRegistry — 内建命令过滤策略登记与解析
 *
 * 维护「程序 × 子命令」到过滤策略的映射，并处理包装器
 * （`npx` / `npm run` / `bundle exec` / `python -m`）的二次分派。
 */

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
  const base = PROGRAM_STRATEGY[program] ?? null;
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
