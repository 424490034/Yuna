/**
 * ideGitUrlRenderCore — git:// 资源渲染核心。
 *
 * 以只读 Git 命令产出模型可读文本：status/log/diff/show 与裸概览；
 * diff patch 超过 64 KiB 时经注入的溢出写入器落 `local://<N>.log`，
 * 未提供写入器时降级为仅统计并提示按 `?path=` 收窄。
 */
import type { ParsedGitUrl } from './ideGitUrlParseCore';
import type { GitRunner } from './ideGitRunnerCore';

/** patch 内联上限（字节） */
export const INLINE_PATCH_BYTES = 64 * 1024;

/** 修订文件读取上限（字节） */
const MAX_SHOW_BLOB_BYTES = 32 * 1024 * 1024;

/** 渲染选项 */
export interface GitRenderOptions {
  /** 调用方中止信号 */
  signal?: AbortSignal;
  /** 大结果溢出写入器：返回可回读的 local:// 地址 */
  spill?: (content: string) => Promise<string>;
}

/** 字节数转可读文本 */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

/** 行数统计 */
function countLines(text: string): number {
  if (text.length === 0) return 0;
  let lines = 1;
  for (let index = 0; index < text.length; index += 1) {
    if (text.charCodeAt(index) === 10) lines += 1;
  }
  return lines;
}

/**
 * 执行只读 Git 命令；非零退出转可读错误。
 * @param runner 执行器
 * @param cwd 工作目录
 * @param args 参数
 * @param signal 中止信号
 * @returns 标准输出
 */
async function runGit(
  runner: GitRunner,
  cwd: string,
  args: string[],
  signal?: AbortSignal,
): Promise<string> {
  const result = await runner(args, { cwd, ...(signal ? { signal } : {}) });
  if (result.exitCode !== 0) {
    const detail = result.stderr.trim() || result.stdout.trim() || `git ${args.join(' ')} failed`;
    throw new Error(detail);
  }
  return result.stdout;
}

/** 追加 `--` 与路径过滤（无路径时不追加） */
function withPaths(args: string[], paths: string[]): string[] {
  return paths.length > 0 ? [...args, '--', ...paths] : args;
}

/** 渲染 status（分支 + 逐条状态） */
async function renderStatus(
  runner: GitRunner,
  cwd: string,
  parsed: Extract<ParsedGitUrl, { kind: 'status' }>,
  signal?: AbortSignal,
): Promise<string> {
  const status = await runGit(
    runner,
    cwd,
    withPaths(['status', '--porcelain=v1', `--untracked-files=${parsed.untracked}`], parsed.paths),
    signal,
  );
  const branch = await runGit(runner, cwd, ['rev-parse', '--abbrev-ref', 'HEAD'], signal).catch(() => '');
  const rows = status.split('\n').filter(Boolean).map((line) => `- \`${line.slice(0, 2)}\` ${line.slice(3)}`);
  return [
    `# Git status${branch.trim() ? ` (${branch.trim()})` : ''}`,
    '',
    rows.length > 0 ? rows.join('\n') : 'Working tree clean.',
    '',
  ].join('\n');
}

/** 渲染 log（逐条 SHA/作者/日期/标题） */
async function renderLog(
  runner: GitRunner,
  cwd: string,
  parsed: Extract<ParsedGitUrl, { kind: 'log' }>,
  signal?: AbortSignal,
): Promise<string> {
  const args = [
    'log',
    '-n',
    String(parsed.limit),
    '--date=short',
    '--format=%H%x09%an%x09%ad%x09%s',
    ...(parsed.grep ? [`--grep=${parsed.grep}`] : []),
    ...(parsed.target ? [parsed.target] : []),
  ];
  const output = await runGit(runner, cwd, withPaths(args, parsed.paths), signal);
  const rows = output
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [sha, author, date, subject] = line.split('\t');
      return `- \`${(sha ?? '').slice(0, 10)}\` ${date ?? ''} ${author ?? ''} — ${subject ?? ''}`;
    });
  return `# Git log\n\n${rows.length > 0 ? rows.join('\n') : 'No commits matched.'}\n`;
}

/** 构建 diff 基础参数（模式 + 区间 + 路径） */
function diffArgs(parsed: Extract<ParsedGitUrl, { kind: 'diff' }>): string[] {
  const base =
    parsed.mode === 'staged'
      ? ['diff', '--staged']
      : parsed.mode === 'range'
        ? ['diff', `${parsed.base}..${parsed.head}`]
        : parsed.mode === 'merge-base'
          ? ['diff', `${parsed.base}...${parsed.head}`]
          : parsed.mode === 'branch'
            ? ['diff', parsed.base as string]
            : ['diff'];
  return withPaths(base, parsed.paths);
}

/** 渲染 diff（统计 + patch；大 patch 溢出） */
async function renderDiff(
  runner: GitRunner,
  cwd: string,
  parsed: Extract<ParsedGitUrl, { kind: 'diff' }>,
  options: GitRenderOptions,
): Promise<string> {
  const baseArgs = diffArgs(parsed);
  const stats = await runGit(runner, cwd, [...baseArgs, '--stat'], options.signal);
  const sections = ['# Git diff', '', '## Stats', '', '```text', stats.trim() || '(no changes)', '```'];
  if (parsed.statOnly) return `${sections.join('\n')}\n`;
  const rawPatch = await runGit(runner, cwd, baseArgs, options.signal);
  const patch = rawPatch.trimEnd();
  sections.push('', '## Patch');
  if (patch.length === 0) {
    sections.push('', '(empty)');
    return `${sections.join('\n')}\n`;
  }
  const patchBytes = Buffer.byteLength(patch, 'utf8');
  if (patchBytes <= INLINE_PATCH_BYTES) {
    sections.push('', '```diff', patch, '```');
    return `${sections.join('\n')}\n`;
  }
  if (options.spill) {
    // info 溢出保留原始 patch（含尾部换行），回读与 git 输出逐字一致
    const url = await options.spill(rawPatch);
    sections.push(
      '',
      `Full patch (${formatBytes(patchBytes)}, ${countLines(patch)} lines) saved to \`${url}\`.`,
      '- Scope to a file/dir: append `?path=<path>` to this `git://` URL',
    );
    return `${sections.join('\n')}\n`;
  }
  sections.push(
    '',
    `[Patch (${formatBytes(patchBytes)}) exceeds the 64 KiB inline limit; stats only. Append ?path=<path> to scope.]`,
  );
  return `${sections.join('\n')}\n`;
}

/** 渲染 show（修订处文件内容或目录列表） */
async function renderShow(
  runner: GitRunner,
  cwd: string,
  parsed: Extract<ParsedGitUrl, { kind: 'show' }>,
  signal?: AbortSignal,
): Promise<string> {
  const target = parsed.path ? `${parsed.rev}:${parsed.path}` : parsed.rev;
  const type = (await runGit(runner, cwd, ['cat-file', '-t', target], signal)).trim();
  const header = `# ${parsed.path || parsed.rev} @ ${parsed.rev}\n`;
  if (type === 'tree' || (type === 'commit' && parsed.path === '')) {
    const listing = await runGit(runner, cwd, ['ls-tree', type === 'commit' ? parsed.rev : target], signal);
    const rows = listing
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const space = line.indexOf(' ');
        const tab = line.indexOf('\t');
        return `- \`${line.slice(tab + 1)}\` ${line.slice(space + 1, tab)}`;
      });
    return `${header}\n${rows.length > 0 ? rows.join('\n') : '(empty directory)'}\n`;
  }
  // info blob 读取上限：超出即拒绝，避免二进制/超大文件撑爆结果
  const rawSize = (await runGit(runner, cwd, ['cat-file', '-s', target], signal)).trim();
  const size = Number(rawSize);
  if (Number.isFinite(size) && size > MAX_SHOW_BLOB_BYTES) {
    throw new Error(
      `${parsed.path || parsed.rev} @ ${parsed.rev} is ${formatBytes(size)}; ` +
        `larger than the ${formatBytes(MAX_SHOW_BLOB_BYTES)} show limit.`,
    );
  }
  const content = await runGit(runner, cwd, ['show', target], signal);
  return `${header}\n\`\`\`text\n${content.trimEnd()}\n\`\`\`\n`;
}

/** 渲染裸概览（HEAD + 工作树摘要 + 最近提交） */
async function renderOverview(runner: GitRunner, cwd: string, signal?: AbortSignal): Promise<string> {
  const branch = await runGit(runner, cwd, ['rev-parse', '--abbrev-ref', 'HEAD'], signal).catch(() => '(unborn)');
  const status = await runGit(runner, cwd, ['status', '--porcelain=v1'], signal).catch(() => '');
  const log = await runGit(runner, cwd, ['log', '-n', '10', '--oneline'], signal).catch(() => '');
  const dirty = status.split('\n').filter(Boolean);
  return [
    '# Git',
    '',
    `- HEAD: \`${branch.trim() || '(unborn)'}\``,
    `- Working tree: ${dirty.length > 0 ? `${dirty.length} change(s)` : 'clean'}`,
    '',
    '## Recent commits',
    '',
    log.trim() ? log.trim().split('\n').map((line) => `- \`${line}\``).join('\n') : 'No commits yet.',
    '',
    'Resources: `git://status`, `git://log[/<rev>]`, `git://diff[/staged|/unstaged|<a..b>]`, `git://show/<rev>:<path>`.',
    '',
  ].join('\n');
}

/**
 * 渲染任意 git:// 资源为文本。
 * @param runner 执行器
 * @param cwd 工作目录
 * @param parsed 解析结果
 * @param options 渲染选项（中止/溢出）
 * @returns 可读文本
 */
export async function renderGitResource(
  runner: GitRunner,
  cwd: string,
  parsed: ParsedGitUrl,
  options: GitRenderOptions = {},
): Promise<string> {
  switch (parsed.kind) {
    case 'status':
      return renderStatus(runner, cwd, parsed, options.signal);
    case 'log':
      return renderLog(runner, cwd, parsed, options.signal);
    case 'diff':
      return renderDiff(runner, cwd, parsed, options);
    case 'show':
      return renderShow(runner, cwd, parsed, options.signal);
    case 'overview':
      return renderOverview(runner, cwd, options.signal);
  }
}
