// info GitHub CLI 内置 MCP Server 工具层
// info 职责：各 gh 工具的参数 → gh 命令参数映射 与 输出文本组装（纯函数，便于单测）

import type { GhRunResult } from './cli';

// info gh 工具输入（repo 可选；pr/runId/query 必填按工具而定）
export interface GhToolInput {
  // info 仓库（owner/repo 或 [HOST/]OWNER/REPO），缺省由 gh 依当前目录解析
  repo?: string;
  // info PR 编号
  pr?: number;
  // info diff 最大行数（超出行数截断）
  maxLines?: number;
  // info Actions 运行 id
  runId?: number;
  // info 搜索关键词
  query?: string;
  // info 搜索类型
  type?: 'pr' | 'issue' | 'repo';
}

// info 工具返回结构（MCP content 协议形态）
export interface GhToolPayload {
  // info 文本内容
  text: string;
  // info 是否错误（gh 非零退出等）
  isError: boolean;
}

// info pr view 默认抽取的 JSON 字段
const PR_VIEW_FIELDS = [
  'number',
  'title',
  'state',
  'isDraft',
  'author',
  'baseRefName',
  'headRefName',
  'body',
  'url',
  'createdAt',
  'updatedAt',
];

// info repo view 默认抽取的 JSON 字段
const REPO_VIEW_FIELDS = [
  'nameWithOwner',
  'description',
  'url',
  'defaultBranchRef',
  'stargazerCount',
  'forkCount',
  'primaryLanguage',
  'isArchived',
  'updatedAt',
];

// info 搜索结果条目形态（宽松视图，仅取展示字段）
interface SearchItemView {
  number?: number;
  title?: string;
  state?: string;
  url?: string;
  fullName?: string;
  description?: string;
  repository?: { nameWithOwner?: string };
}

/**
 * 拼装 --repo 参数（repo 缺省时依赖 gh 当前目录解析）
 * @param args 目标参数数组（原位追加）
 * @param repo 仓库标识
 */
export function appendRepoFlag(args: string[], repo?: string): void {
  const trimmed = repo?.trim();
  if (trimmed) {
    args.push('--repo', trimmed);
  }
}

/**
 * 构造 gh pr view 参数
 */
export function buildPrViewArgs(input: GhToolInput): string[] {
  const args = ['pr', 'view', String(input.pr ?? 0)];
  appendRepoFlag(args, input.repo);
  args.push('--json', PR_VIEW_FIELDS.join(','));
  return args;
}

/**
 * 构造 gh pr diff 参数
 */
export function buildPrDiffArgs(input: GhToolInput): string[] {
  const args = ['pr', 'diff', String(input.pr ?? 0)];
  appendRepoFlag(args, input.repo);
  args.push('--color', 'never');
  return args;
}

/**
 * 构造 gh pr checks 参数
 */
export function buildPrCheckArgs(input: GhToolInput): string[] {
  const args = ['pr', 'checks', String(input.pr ?? 0)];
  appendRepoFlag(args, input.repo);
  return args;
}

/**
 * 构造 gh run view 参数
 */
export function buildRunWatchArgs(input: GhToolInput): string[] {
  const args = ['run', 'view', String(input.runId ?? 0)];
  appendRepoFlag(args, input.repo);
  return args;
}

/**
 * 构造 gh search 参数（按 type 分发到 prs/issues/repos 子命令）
 */
export function buildSearchArgs(input: GhToolInput): string[] {
  // info 类型枚举到 gh 子命令的映射
  const subMap: Record<'pr' | 'issue' | 'repo', string> = {
    pr: 'prs',
    issue: 'issues',
    repo: 'repos',
  };
  const sub = subMap[input.type ?? 'pr'];
  const args = ['search', sub, input.query ?? ''];
  appendRepoFlag(args, input.repo);
  args.push('--limit', '20');
  args.push('--json', sub === 'repos' ? 'fullName,description,url' : 'number,title,state,url');
  return args;
}

/**
 * 构造 gh repo view 参数
 */
export function buildRepoViewArgs(input: GhToolInput): string[] {
  const args = ['repo', 'view', input.repo ?? ''];
  args.push('--json', REPO_VIEW_FIELDS.join(','));
  return args;
}

/**
 * 按最大行数截断文本
 * @param text 原始文本
 * @param maxLines 最大行数（undefined/非法值不截断）
 */
export function truncateByLines(text: string, maxLines?: number): string {
  if (!maxLines || !Number.isFinite(maxLines) || maxLines <= 0) {
    return text;
  }
  const lines = text.split('\n');
  if (lines.length <= maxLines) {
    return text;
  }
  return `${lines.slice(0, maxLines).join('\n')}\n…（已截断，共 ${lines.length} 行）`;
}

/**
 * 把 gh 执行结果转为工具返回（成功透出 stdout；失败透出 stderr 引导信息）
 */
export function toToolPayload(result: GhRunResult, successHint?: string): GhToolPayload {
  if (result.code === 0) {
    return { text: result.stdout.trim() || successHint || '（无输出）', isError: false };
  }
  const detail = result.stderr.trim() || `gh 退出码 ${result.code}`;
  return { text: `gh 命令执行失败：${detail}`, isError: true };
}

/**
 * 把搜索 JSON 输出格式化为紧凑文本列表
 * @param stdout gh search --json 的输出
 */
export function formatSearchOutput(stdout: string): string {
  // info 空输出直接返回无结果提示
  if (!stdout.trim()) {
    return '未找到匹配结果';
  }
  let items: SearchItemView[];
  try {
    items = JSON.parse(stdout) as SearchItemView[];
  } catch {
    // info 非法 JSON 时原样透出，避免吞掉 gh 报错信息
    return stdout;
  }
  if (!Array.isArray(items) || items.length === 0) {
    return '未找到匹配结果';
  }
  return items
    .map((item) => {
      // info 仓库结果展示 fullName/描述，PR/Issue 结果展示编号/标题/状态
      if (item.fullName !== undefined) {
        return `${item.fullName}${item.description ? ` — ${item.description}` : ''}${item.url ? `\n  ${item.url}` : ''}`;
      }
      const repoPrefix = item.repository?.nameWithOwner ? `${item.repository.nameWithOwner}#` : '#';
      return `${repoPrefix}${item.number ?? '?'} ${item.title ?? ''}${item.state ? ` [${item.state}]` : ''}${item.url ? `\n  ${item.url}` : ''}`;
    })
    .join('\n\n');
}

/**
 * gh 未安装时的引导错误文案
 */
export function ghMissingMessage(version: string): string {
  return `GitHub CLI（gh）未安装或不可用${version ? `（探测输出：${version}）` : ''}。请前往 https://cli.github.com/ 安装 gh CLI 并完成 gh auth login 后重启应用再试。`;
}
