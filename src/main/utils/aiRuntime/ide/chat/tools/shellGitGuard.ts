/**
 * shellGitGuard — 共享检出下的 git 危险命令守卫
 * 多个智能体共享同一工作区时，任一方的 stash / reset --hard / 会丢弃改动或移动 HEAD 的
 * checkout/switch/restore 都会毁掉他人的未提交工作。本守卫在执行前判定并拒绝：
 * - `stash`（只读的 `stash list` / `stash show` 放行）；
 * - `reset --hard`，以及指向非 HEAD 版本、无 pathspec 的 `reset`；
 * - `checkout` / `switch` / 工作区 `restore`，除非正处在 merge/rebase/cherry-pick/revert 中；
 * - `--git-dir`/`--work-tree` 或 GIT_DIR 等环境变量把 git 指向他处时，无法核验目标仓库，拒绝。
 * 仅索引操作（`reset <path>`、`restore --staged`）始终放行。
 */

/** 被拒绝命令的退出码（与 git 自身失败一致） */
export const GIT_GUARD_REFUSED_EXIT = 1;

/** 指代「当前提交」的版本写法（reset 到这些不移动 HEAD） */
const HEAD_ALIASES = new Set(['HEAD', '@', 'HEAD~0', 'HEAD^0']);

/** 重定向仓库位置的环境变量（git 会据此改写目标仓库） */
const REPO_LOCATION_ENV = [
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_COMMON_DIR',
  'GIT_OBJECT_DIRECTORY',
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_NAMESPACE',
];

/** 被守卫的 git 子命令 */
type GitSub = 'stash' | 'reset' | 'checkout' | 'switch' | 'restore';

/** 解析 git 全局选项后的调用形态 */
interface GitInvocation {
  sub: GitSub;
  args: string[];
  /** `--git-dir`/`--work-tree` 指向他处 */
  redirected: boolean;
}

/** 判定结果 */
export interface GitGuardVerdict {
  /** 是否允许执行 */
  allowed: boolean;
  /** 拒绝原因（面向模型的话术） */
  reason: string | null;
  /** 命中的子命令 */
  subcommand?: GitSub;
}

/** 守卫上下文（仓库读取能力由调用方注入；缺省时按未知仓库从严拒绝） */
export interface GitGuardContext {
  /** 进程/会话导出的环境变量 */
  env?: Record<string, string | undefined>;
  /** 版本名 → 提交 sha（null 表示不是版本） */
  resolveRef?: (rev: string) => string | null;
  /** 当前 HEAD 提交 sha */
  headSha?: () => string | null;
  /** 是否正处于 merge/rebase/cherry-pick/revert */
  isOperationInProgress?: () => boolean;
}

/** 环境是否把 git 指向别的仓库 */
export function envRetargetsGitRepo(env: Record<string, string | undefined> | undefined): boolean {
  if (!env) {
    return false;
  }
  return REPO_LOCATION_ENV.some((name) => {
    const value = env[name];
    return typeof value === 'string' && value.trim() !== '';
  });
}

/** 该子命令是否为受守卫的写入型子命令 */
function parseSub(name: string): GitSub | null {
  switch (name) {
    case 'stash':
    case 'reset':
    case 'checkout':
    case 'switch':
    case 'restore':
      return name;
    default:
      return null;
  }
}

/** 各子命令的「取值型」选项（其值可能被误当操作数） */
function valuedOptions(sub: GitSub): { long: Set<string>; short: Set<string> } {
  const common = ['pathspec-from-file', 'unified', 'inter-hunk-context'];
  switch (sub) {
    case 'stash':
      return { long: new Set(), short: new Set() };
    case 'reset':
      return { long: new Set([...common]), short: new Set(['U']) };
    case 'checkout':
      return { long: new Set(['orphan', 'conflict', ...common]), short: new Set(['b', 'B', 'U']) };
    case 'switch':
      return { long: new Set(['orphan', 'conflict']), short: new Set(['c', 'C']) };
    case 'restore':
      return { long: new Set(['source', 'conflict', ...common]), short: new Set(['s', 'U']) };
  }
}

/** 拆分子命令参数为选项名与操作数（跳过取值型选项的值） */
function scanArgs(sub: GitSub, args: string[]): { options: Set<string>; operands: string[]; pathspecs: string[] } {
  const valued = valuedOptions(sub);
  const options = new Set<string>();
  const operands: string[] = [];
  const pathspecs: string[] = [];
  let optionsAlive = true;
  let at = 0;
  while (at < args.length) {
    const arg = args[at];
    at += 1;
    if (arg === '--') {
      pathspecs.push(...args.slice(at));
      break;
    }
    if (!optionsAlive) {
      operands.push(arg);
      continue;
    }
    if (arg === '--end-of-options') {
      optionsAlive = false;
      continue;
    }
    if (arg.startsWith('--')) {
      const name = arg.includes('=') ? arg.slice(2, arg.indexOf('=')) : arg.slice(2);
      if (!arg.includes('=') && valued.long.has(name)) {
        at += 1;
      }
      options.add(name);
      continue;
    }
    if (arg.startsWith('-') && arg.length > 1) {
      for (const flag of arg.slice(1)) {
        options.add(flag);
        if (valued.short.has(flag)) {
          break;
        }
      }
      continue;
    }
    operands.push(arg);
  }
  return { options, operands, pathspecs };
}

/** 解析 `git [全局选项] <sub> <args>`；非受守卫子命令返回 null */
export function parseGitInvocation(args: string[]): GitInvocation | null {
  let redirected = false;
  let at = 0;
  while (at < args.length) {
    const arg = args[at];
    at += 1;
    if (arg === '-C') {
      at += 1;
      continue;
    }
    if (arg === '--git-dir' || arg === '--work-tree') {
      redirected = true;
      at += 1;
      continue;
    }
    if (arg.startsWith('--git-dir=') || arg.startsWith('--work-tree=')) {
      redirected = true;
      continue;
    }
    if (['-c', '--config-env', '--namespace', '--super-prefix', '--attr-source'].includes(arg)) {
      at += 1;
      continue;
    }
    if (arg.startsWith('-')) {
      continue;
    }
    const sub = parseSub(arg);
    return sub ? { sub, args: args.slice(at), redirected } : null;
  }
  return null;
}

/** 拒绝话术 */
function refusalMessage(
  kind: 'stash' | 'destructive' | 'commitMove' | 'redirected' | 'outsideConflict',
  sub: GitSub,
): string {
  switch (kind) {
    case 'stash':
      return "git stash is blocked: this checkout is shared, and stashing would set aside another agent's uncommitted work. Use 'git stash list' for inspection.";
    case 'destructive':
      return `git ${sub} is blocked (destructive): it discards uncommitted changes in a shared checkout.`;
    case 'commitMove':
      return 'git reset to another commit is blocked: it moves HEAD and discards work in this shared checkout. Reset to HEAD, or reset with an explicit pathspec to unstage only.';
    case 'redirected':
      return `git ${sub} is blocked: the environment points git elsewhere (--git-dir/--work-tree or a GIT_DIR-style variable), so this guard cannot verify the target repository.`;
    case 'outsideConflict':
      return `git ${sub} is blocked: it rewrites the working tree, and no merge, rebase, cherry-pick, or revert is in progress (not in one). Resolve the conflict explicitly or use targeted paths.`;
  }
}

/** 操作数形态是否像「版本」而非「路径」（无仓库读取能力时的从严判据） */
function looksLikeRevision(token: string): boolean {
  if (HEAD_ALIASES.has(token)) {
    return true;
  }
  return /^(?:HEAD[~^].*|@\{.*\})$/i.test(token) || /[~^]/.test(token) || /^[0-9a-f]{7,40}$/i.test(token);
}

/** reset 判定：--hard 破坏性；带 pathspec 仅改索引；到非 HEAD 版本移动 HEAD */
function judgeReset(args: string[], ctx: GitGuardContext): GitGuardVerdict {
  const { options, operands, pathspecs } = scanArgs('reset', args);
  if (options.has('hard')) {
    return { allowed: false, reason: refusalMessage('destructive', 'reset'), subcommand: 'reset' };
  }
  // info 带 pathspec（`--` 之后）的 reset 只改索引，始终放行
  if (pathspecs.length > 0) {
    return { allowed: true, reason: null, subcommand: 'reset' };
  }
  const rev = operands[0];
  if (rev === undefined || HEAD_ALIASES.has(rev)) {
    return { allowed: true, reason: null, subcommand: 'reset' };
  }
  if (ctx.resolveRef) {
    const target = ctx.resolveRef(rev);
    // info 不是版本名：git 按路径处理，只改写索引
    if (target === null) {
      return { allowed: true, reason: null, subcommand: 'reset' };
    }
    const head = ctx.headSha?.() ?? null;
    return target === head
      ? { allowed: true, reason: null, subcommand: 'reset' }
      : { allowed: false, reason: refusalMessage('commitMove', 'reset'), subcommand: 'reset' };
  }
  // info 无仓库读取能力：仅当操作数形态像版本时从严拒绝
  return looksLikeRevision(rev)
    ? { allowed: false, reason: refusalMessage('commitMove', 'reset'), subcommand: 'reset' }
    : { allowed: true, reason: null, subcommand: 'reset' };
}

/** checkout/switch/restore 判定 */
function judgeTreeWrite(sub: GitSub, args: string[], ctx: GitGuardContext): GitGuardVerdict {
  const { options, operands, pathspecs } = scanArgs(sub, args);
  // info 仅索引操作：restore --staged 只 unstage
  if (sub === 'restore' && options.has('staged') && pathspecs.length === 0 && operands.length <= 1) {
    return { allowed: true, reason: null, subcommand: sub };
  }
  const forced = options.has('f') || options.has('force') || options.has('discard-changes');
  const targets = [...operands, ...pathspecs];
  const wholeTree = targets.some((target) => target === '.' || target === ':/' || target === '*');
  if (forced || wholeTree) {
    return { allowed: false, reason: refusalMessage('destructive', sub), subcommand: sub };
  }
  if (ctx.isOperationInProgress?.() === true) {
    return { allowed: true, reason: null, subcommand: sub };
  }
  return { allowed: false, reason: refusalMessage('outsideConflict', sub), subcommand: sub };
}

/**
 * 判定一条 git 调用（args 为去掉 `git` 后的参数）是否可执行
 */
export function judgeGitArgs(args: string[], ctx: GitGuardContext = {}): GitGuardVerdict {
  const invocation = parseGitInvocation(args);
  if (!invocation) {
    return { allowed: true, reason: null };
  }
  const { sub, args: subArgs, redirected } = invocation;
  if (redirected || envRetargetsGitRepo(ctx.env)) {
    return { allowed: false, reason: refusalMessage('redirected', sub), subcommand: sub };
  }
  if (sub === 'stash') {
    const first = subArgs.find((arg) => !arg.startsWith('-'));
    if (first === 'list' || first === 'show') {
      return { allowed: true, reason: null, subcommand: sub };
    }
    return { allowed: false, reason: refusalMessage('stash', sub), subcommand: sub };
  }
  if (sub === 'reset') {
    return judgeReset(subArgs, ctx);
  }
  return judgeTreeWrite(sub, subArgs, ctx);
}

/** 把 `git ...` 参数串切成 argv（引号感知的轻量切分） */
export function tokenize(text: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current !== '') {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (current !== '') {
    tokens.push(current);
  }
  return tokens;
}

/**
 * 判定整条 shell 命令行：按 `;`/`&&`/`||`/`|` 分段，取首个 `git` 调用判定。
 * 非 git 命令或未命中守卫时返回 allowed=true。
 */
export function judgeShellCommand(command: string, ctx: GitGuardContext = {}): GitGuardVerdict {
  for (const segment of command.split(/;|&&|\|\||\|/)) {
    const tokens = tokenize(segment.trim());
    if (tokens.length === 0) {
      continue;
    }
    const program = (tokens[0].split(/[\\/]/).pop() ?? tokens[0]).replace(/\.exe$/i, '');
    if (program !== 'git') {
      continue;
    }
    const verdict = judgeGitArgs(tokens.slice(1), ctx);
    if (!verdict.allowed) {
      return verdict;
    }
  }
  return { allowed: true, reason: null };
}
