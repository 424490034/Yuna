/**
 * ideGitUrlParseCore — git:// URL 解析纯核心。
 *
 * 支持四种显式资源加裸概览：
 * - `git://status?untracked=no|normal|all&path=<p>`
 * - `git://log[/<rev>|<a..b>]?limit=<n>&path=<p>&grep=<text>`
 * - `git://diff[/staged|/unstaged|<base>|<a..b>|<a...b>]?stat=1&path=<p>`
 * - `git://show/<rev>:<path>`
 * - `git://` 概览（HEAD + 工作树摘要 + 最近提交）
 */
import type { InternalUrl } from './ideUrlRouterTypes';

/** 工作树未跟踪文件粒度 */
export type GitUntrackedMode = 'no' | 'normal' | 'all';

/** diff 比较模式 */
export type GitDiffMode = 'uncommitted' | 'staged' | 'unstaged' | 'branch' | 'range' | 'merge-base';

/** 提交区间 */
export interface GitRange {
  /** 区间种类（range=a..b / merge-base=a...b） */
  kind: 'range' | 'merge-base';
  /** 左端点 */
  base: string;
  /** 右端点 */
  head: string;
}

/** 解析后的 git:// URL */
export type ParsedGitUrl =
  | { kind: 'overview' }
  | { kind: 'status'; untracked: GitUntrackedMode; paths: string[] }
  | { kind: 'log'; target: string; limit: number; paths: string[]; grep?: string }
  | { kind: 'diff'; mode: GitDiffMode; base?: string; head?: string; statOnly: boolean; paths: string[] }
  | { kind: 'show'; rev: string; path: string };

/** log 条数上限（缺省 30，封顶 200） */
const LOG_LIMIT_DEFAULT = 30;
/** log 条数硬上限 */
const LOG_LIMIT_MAX = 200;

/** URL host（保留原始大小写） */
function readHost(url: InternalUrl): string {
  return url.rawHost || url.hostname;
}

/** 解码 URL 路径（去掉前导斜杠；解码失败按原始串） */
function decodeTargetPath(url: InternalUrl): string {
  const raw = (url.rawPathname ?? url.pathname).replace(/^\/+/, '');
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * 解析 `a..b` / `a...b` 区间。
 * @param spec 区间文本
 * @returns 区间；非区间 undefined
 */
export function parseGitRange(spec: string): GitRange | undefined {
  const merge = spec.indexOf('...');
  if (merge >= 0) {
    const base = spec.slice(0, merge);
    const head = spec.slice(merge + 3);
    return base && head ? { kind: 'merge-base', base, head } : undefined;
  }
  const range = spec.indexOf('..');
  if (range >= 0) {
    const base = spec.slice(0, range);
    const head = spec.slice(range + 2);
    return base && head ? { kind: 'range', base, head } : undefined;
  }
  return undefined;
}

/** 读取单值查询参数（去空白；空串视为缺省） */
function readParam(url: InternalUrl, name: string): string | undefined {
  const value = url.searchParams.get(name);
  if (value === null) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/** 读取 `?path=` 全部取值（多路径） */
function readPaths(url: InternalUrl): string[] {
  return url.searchParams.getAll('path').map((value) => value.trim()).filter(Boolean);
}

/** 解析 log 条数（非法回落缺省，超界封顶） */
function parseLimit(raw: string | undefined): number {
  if (raw === undefined) return LOG_LIMIT_DEFAULT;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return LOG_LIMIT_DEFAULT;
  return Math.min(Math.floor(parsed), LOG_LIMIT_MAX);
}

/** 解析 untracked 粒度（非法回落 normal） */
function parseUntracked(raw: string | undefined): GitUntrackedMode {
  return raw === 'no' || raw === 'all' ? raw : 'normal';
}

/** 解析 `?stat=`（1/true 为仅统计；其余为完整 patch） */
function parseStatOnly(url: InternalUrl): boolean {
  const raw = readParam(url, 'stat');
  if (raw === undefined) return false;
  const normalized = raw.toLowerCase();
  if (normalized === '1' || normalized === 'true') return true;
  if (normalized === '0' || normalized === 'false') return false;
  throw new Error(`Invalid ?stat=${raw}: expected 1, true, 0, or false`);
}

/**
 * 解析 git:// URL。
 * @param url 已解析 URL
 * @returns 结构化资源描述
 */
export function parseGitUrl(url: InternalUrl): ParsedGitUrl {
  const host = readHost(url);
  const target = decodeTargetPath(url);
  if (!host && !target) return { kind: 'overview' };
  const lowered = host.toLowerCase();
  if (lowered === 'status') {
    if (target) throw new Error('Invalid git:// URL: expected git://status');
    return { kind: 'status', untracked: parseUntracked(readParam(url, 'untracked')), paths: readPaths(url) };
  }
  if (lowered === 'log') {
    return {
      kind: 'log',
      target,
      limit: parseLimit(readParam(url, 'limit')),
      paths: readPaths(url),
      ...(readParam(url, 'grep') ? { grep: readParam(url, 'grep') as string } : {}),
    };
  }
  if (lowered === 'diff') {
    const statOnly = parseStatOnly(url);
    const paths = readPaths(url);
    if (!target) return { kind: 'diff', mode: 'uncommitted', statOnly, paths };
    if (target === 'staged' || target === 'unstaged') {
      return { kind: 'diff', mode: target, statOnly, paths };
    }
    const range = parseGitRange(target);
    if (range) {
      return {
        kind: 'diff',
        mode: range.kind,
        base: range.base,
        head: range.head,
        statOnly,
        paths,
      };
    }
    return { kind: 'diff', mode: 'branch', base: target, statOnly, paths };
  }
  if (lowered === 'show') {
    // info 引用名不含冒号：首个冒号结束修订号，与其后路径分隔
    const separator = target.indexOf(':');
    const rev = separator === -1 ? target : target.slice(0, separator);
    if (!rev) throw new Error('Invalid git:// URL: expected git://show/<rev>:<path>');
    return { kind: 'show', rev, path: separator === -1 ? '' : target.slice(separator + 1) };
  }
  throw new Error(
    `Unknown git:// resource: git://${host}${target ? `/${target}` : ''}. ` +
      'Use git://status, git://log, git://diff or git://show/<rev>:<path>.',
  );
}
