/**
 * issue:// 与 pr:// 协议 handler 及 forge 共用模块（解析/CLI/diff 家族渲染/缓存）。
 *
 * URL 形态（issue 与 pr 共用解析）：
 * - scheme:// / scheme://<owner>/<repo> — 列表（?state=&limit=&author=&label=）
 * - scheme://<N> / scheme://<owner>/<repo>/<N> — 单条（?comments=0 抑制评论）
 * - pr://<N>/diff、/diff/all、/diff/<i> — diff 家族（unified diff 分文件）
 * - pr://…/diff?at=<fetchedAt> — 钉住缓存代次快照（不读实时行）
 * - 任意形态可带点分 <host>/ 前缀（GitHub Enterprise）
 * 短形（无 owner/repo）默认仓库由会话 cwd 的 git origin 解析。
 * 单条/diff 读取经 SQLite 缓存（软 TTL 直读、视图同步刷新、diff 后台刷新、
 * 刷新失败降级 stale 并附新鲜度注记）；列表恒实时。
 */
import { execFile, execFileSync } from 'node:child_process';

import { resolvePromptText } from '../prompts/builtinPromptCatalog';
import {
	defaultForgeCache,
	formatFreshnessNote,
	type ForgeCacheApi,
} from './ideForgeCacheCore';
import type {
	InternalResource,
	InternalUrl,
	ProtocolHandler,
	ResolveContext,
	SchemeSpec,
	UrlCompletion,
} from './ideUrlRouterTypes';

/** 列表条数缺省/上限 */
const LIST_LIMIT_DEFAULT = 30;
const LIST_LIMIT_MAX = 100;

/** CLI 超时（毫秒） */
const CLI_TIMEOUT_MS = 30_000;

/** CLI 输出截断上限（字节） */
const CLI_MAX_BYTES = 8 * 1024 * 1024;

/** forge CLI 抽象（gh/glab 共用；测试注入替身） */
export interface ForgeCli {
	/** PATH 可用性（缓存探测） */
	available(): boolean;
	/** 执行子命令返回 stdout；失败抛出含 stderr 摘要的错误 */
	run(args: readonly string[], options?: { cwd?: string; signal?: AbortSignal }): Promise<string>;
}

/** 创建 execFile 形态 CLI（gh/glab 共用工厂） */
export function createExecFileCli(bin: string): ForgeCli {
	/** 可用性缓存（探测一次；安装变更需重启会话） */
	let probe: boolean | undefined;
	return {
		available(): boolean {
			if (probe !== undefined) return probe;
			try {
				execFileSync(process.platform === 'win32' ? 'where' : 'which', [bin], { stdio: 'ignore' });
				probe = true;
			} catch {
				probe = false;
			}
			return probe;
		},
		async run(args, options): Promise<string> {
			return await new Promise((resolve, reject) => {
				execFile(
					bin,
					[...args],
					{
						timeout: CLI_TIMEOUT_MS,
						windowsHide: true,
						maxBuffer: CLI_MAX_BYTES,
						...(options?.cwd ? { cwd: options.cwd } : {}),
						...(options?.signal ? { signal: options.signal } : {}),
					},
					(error, stdout, stderr) => {
						if (error) {
							const detail = String(stderr || stdout || error.message).trim().slice(0, 400);
							reject(new Error(`${bin} failed: ${detail || error.message}`));
							return;
						}
						resolve(String(stdout ?? ''));
					},
				);
			});
		},
	};
}

/** gh CLI 实例（issue:// 与 pr:// 数据源） */
export const ghCli: ForgeCli = createExecFileCli('gh');

/** 会话 cwd 解析（会话上下文优先，缺省进程目录） */
export function resolveCwd(context?: ResolveContext): string {
	return context?.cwd ?? process.cwd();
}

/**
 * 拆分 URL 路径为原始段（拒绝空段与 . / .. 遍历形态）。
 * @param url 已解析 URL
 * @param scheme scheme 名（错误消息用）
 * @returns 原始路径段
 */
export function splitInternalUrlSegments(url: InternalUrl, scheme: string): string[] {
	const rawPath = url.rawPathname ?? url.pathname;
	const stripped = rawPath.startsWith('/') ? rawPath.slice(1) : rawPath;
	if (stripped === '') return [];
	const parts: string[] = [];
	for (const segment of stripped.split('/')) {
		let decoded: string;
		try {
			decoded = decodeURIComponent(segment);
		} catch {
			throw new Error(`Invalid ${scheme}:// URL: empty or unsafe path segment`);
		}
		if (decoded === '' || decoded === '.' || decoded === '..') {
			throw new Error(`Invalid ${scheme}:// URL: empty or unsafe path segment`);
		}
		parts.push(segment);
	}
	return parts;
}

/** 正整数解析（十进制；失败 undefined） */
export function parsePositiveDecimalInt(raw: string | undefined): number | undefined {
	if (raw === undefined || !/^\d+$/.test(raw)) return undefined;
	const value = Number.parseInt(raw, 10);
	return value > 0 ? value : undefined;
}

/** git remote URL → forge 仓库引用（github.com 去 host 前缀；其余保留 host） */
export function parseGitRemoteRepoRef(remoteUrl: string): string | undefined {
	const raw = remoteUrl.trim();
	if (!raw) return undefined;
	let host = '';
	let tail = '';
	const sshShort = /^[^@\s]+@([^:\s]+):(.+)$/.exec(raw);
	if (sshShort) {
		host = sshShort[1] ?? '';
		tail = sshShort[2] ?? '';
	} else {
		let parsed: URL;
		try {
			parsed = new URL(raw);
		} catch {
			return undefined;
		}
		host = parsed.host;
		tail = parsed.pathname.replace(/^\/+/, '');
	}
	const segments = tail.replace(/\.git\/?$/i, '').replace(/\/+$/, '').split('/').filter(Boolean);
	if (!host || segments.length < 2) return undefined;
	const repoRef = segments.join('/');
	return host.toLowerCase() === 'github.com' ? repoRef : `${host.toLowerCase()}/${repoRef}`;
}

/** cwd 默认仓库解析缓存（进程级；键=cwd） */
const defaultRepoCache = new Map<string, Promise<string>>();

/**
 * 由 cwd 解析默认 forge 仓库引用（git origin）。
 * @param cwd 会话工作区根
 * @param signal 中止信号
 * @returns 仓库引用；无 git origin 时抛错
 */
export async function resolveDefaultRepo(cwd: string, signal?: AbortSignal): Promise<string> {
	const cached = defaultRepoCache.get(cwd);
	if (cached) return await cached;
	const pending = new Promise<string>((resolve, reject) => {
		execFile(
			'git',
			['-C', cwd, 'remote', 'get-url', 'origin'],
			{ timeout: 10_000, windowsHide: true, signal },
			(error, stdout) => {
				if (error) {
					reject(new Error(`could not resolve a git origin remote in ${cwd}`));
					return;
				}
				const ref = parseGitRemoteRepoRef(String(stdout ?? ''));
				if (!ref) {
					reject(new Error(`git origin remote in ${cwd} is not a recognisable repository URL`));
					return;
				}
				resolve(ref);
			},
		);
	});
	pending.catch(() => defaultRepoCache.delete(cwd));
	defaultRepoCache.set(cwd, pending);
	return await pending;
}

/** diff 家族文件条目（unified diff 的单文件切片） */
export interface ForgeDiffFile {
	/** 新路径 */
	path: string;
	/** 旧路径（重命名时） */
	oldPath?: string;
	/** 新增行数 */
	additions: number;
	/** 删除行数 */
	deletions: number;
	/** 变更类型（modified/new/deleted/renamed/binary） */
	changeType: string;
	/** 切片起始行下标（含） */
	startLine: number;
	/** 切片结束行下标（不含） */
	endLine: number;
}

/** diff 载荷（文件清单 + 原文行数组） */
export interface ForgeDiffPayload {
	/** 文件切片清单 */
	files: ForgeDiffFile[];
	/** unified diff 原文行 */
	lines: string[];
}

/**
 * 解析 unified diff 为按文件切片的载荷（diff --git 头分隔）。
 * @param unified unified diff 文本
 * @returns 载荷（无文件头时 files 为空）
 */
export function parseUnifiedDiff(unified: string): ForgeDiffPayload {
	const lines = unified.length > 0 ? unified.split('\n') : [];
	const files: ForgeDiffFile[] = [];
	let current: ForgeDiffFile | undefined;
	let additions = 0;
	let deletions = 0;
	const finish = (endLine: number): void => {
		if (current) {
			current.endLine = endLine;
			current.additions = additions;
			current.deletions = deletions;
			files.push(current);
		}
	};
	for (let index = 0; index < lines.length; index += 1) {
		const line = lines[index] ?? '';
		const header = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
		if (header) {
			finish(index);
			const oldPath = header[1] ?? '';
			const path = header[2] ?? '';
			current = {
				path,
				additions: 0,
				deletions: 0,
				changeType: 'modified',
				startLine: index,
				endLine: index,
			};
			if (oldPath !== path) current.oldPath = oldPath;
			additions = 0;
			deletions = 0;
			continue;
		}
		if (current) {
			if (/^new file mode /.test(line)) current.changeType = 'new';
			else if (/^deleted file mode /.test(line)) current.changeType = 'deleted';
			else if (/^rename from /.test(line)) current.changeType = 'renamed';
			else if (/^Binary files /.test(line) || /^GIT binary patch/.test(line)) current.changeType = 'binary';
			else if (line.startsWith('+') && !line.startsWith('+++')) additions += 1;
			else if (line.startsWith('-') && !line.startsWith('---')) deletions += 1;
		}
	}
	finish(lines.length);
	return { files, lines };
}

/** diff 家族渲染标签 */
export interface DiffFamilyLabels {
	/** URL 前缀（不含 /diff），如 pr://owner/repo/7 */
	baseUrl: string;
	/** 列表标题，如 Pull Request Diff: owner/repo#7 */
	heading: string;
	/** 范围错误短称（PR/MR） */
	noun: string;
	/** 钉住代次查询串（?at=<fetchedAt>；缺省实时） */
	snapshotQuery?: string;
}

/**
 * 渲染 diff 家族资源（list / all / slice 三态）。
 * @param url 已解析 URL
 * @param mode 列表 / 全量 / 单文件
 * @param index 单文件序号（1 起；slice 模式）
 * @param payload diff 载荷
 * @param labels 渲染标签
 * @returns 资源
 */
export function renderDiffFamilyResource(
	url: InternalUrl,
	mode: 'list' | 'all' | 'slice',
	index: number | undefined,
	payload: ForgeDiffPayload,
	labels: DiffFamilyLabels,
): InternalResource {
	const { baseUrl } = labels;
	const query = labels.snapshotQuery ?? '';
	const fileCount = `${payload.files.length} file${payload.files.length === 1 ? '' : 's'}`;
	if (mode === 'all') {
		const content = payload.lines.join('\n');
		return {
			url: url.href,
			content,
			contentType: 'text/plain',
			size: Buffer.byteLength(content, 'utf-8'),
			notes: [`Full diff for ${baseUrl} (${fileCount})`],
		};
	}
	if (mode === 'slice') {
		const idx = index ?? 0;
		const file = payload.files[idx - 1];
		if (idx < 1 || !file) {
			throw new Error(
				`${baseUrl}/diff/${idx} is out of range; ${labels.noun} has ${fileCount}. Use ${baseUrl}/diff to list available indices.`,
			);
		}
		const content = payload.lines.slice(file.startLine, file.endLine).join('\n');
		return {
			url: url.href,
			content,
			contentType: 'text/plain',
			size: Buffer.byteLength(content, 'utf-8'),
			notes: [
				`Showing file ${idx}/${payload.files.length}: ${file.path}`,
				`Read all: ${baseUrl}/diff/all${query}`,
			],
		};
	}
	const fileLines = payload.files.map(
		(file, idx) => {
			const stats = file.changeType === 'binary' ? '(binary)' : `+${file.additions} -${file.deletions}`;
			const rename = file.oldPath ? `  (renamed from ${file.oldPath})` : '';
			return `${idx + 1}. ${file.path}  ${stats}  [${file.changeType}]${rename}\n   ${baseUrl}/diff/${idx + 1}${query}`;
		},
	);
	const body = fileLines.length > 0 ? fileLines.join('\n\n') : '_No file changes._';
	const content = `# ${labels.heading} (${fileCount})\n\n${body}\n\n---\nRead all: \`${baseUrl}/diff/all${query}\`. Each file is also available as \`${baseUrl}/diff/<i>${query}\`.\n`;
	return {
		url: url.href,
		content,
		contentType: 'text/markdown',
		size: Buffer.byteLength(content, 'utf-8'),
		notes: [`File listing for ${baseUrl}`],
	};
}

/** issue/pr 解析形态 */
type ForgeParsed =
	| { kind: 'list'; repo?: string; state: string; limit: number; author?: string; label?: string }
	| { kind: 'single'; repo?: string; number: number; comments: boolean }
	| { kind: 'pr-diff'; repo?: string; number: number; mode: 'list' | 'all' | 'slice'; index?: number; fetchedAt?: number };

/** 解析列表查询参数（state 校验 + limit 封顶） */
function parseListOptions(url: InternalUrl, scheme: 'issue' | 'pr', repo?: string): ForgeParsed {
	const allowedStates = scheme === 'pr' ? ['open', 'closed', 'merged', 'all'] : ['open', 'closed', 'all'];
	const stateRaw = url.searchParams.get('state');
	if (stateRaw !== null && !allowedStates.includes(stateRaw)) {
		throw new Error(`Invalid ${scheme}:// list state '${stateRaw}'. Expected one of: ${allowedStates.join(', ')}.`);
	}
	const limitRaw = url.searchParams.get('limit');
	let limit = LIST_LIMIT_DEFAULT;
	if (limitRaw !== null) {
		const parsed = parsePositiveDecimalInt(limitRaw);
		if (parsed === undefined) {
			throw new Error(
				`Invalid ${scheme}:// list limit '${limitRaw}'. Expected a positive integer (max ${LIST_LIMIT_MAX}).`,
			);
		}
		limit = Math.min(parsed, LIST_LIMIT_MAX);
	}
	return {
		kind: 'list',
		...(repo ? { repo } : {}),
		state: stateRaw ?? 'open',
		limit,
		...(url.searchParams.get('author') ? { author: url.searchParams.get('author') as string } : {}),
		...(url.searchParams.get('label') ? { label: url.searchParams.get('label') as string } : {}),
	};
}

/**
 * 解析 issue/pr URL 四形态（含 enterprise host 前缀与 pr diff 家族）。
 * @param url 已解析 URL
 * @param scheme issue 或 pr
 * @returns 解析形态
 */
export function parseForgeItemUrl(url: InternalUrl, scheme: 'issue' | 'pr'): ForgeParsed {
	let host = url.rawHost || url.hostname;
	let parts = splitInternalUrlSegments(url, scheme);
	// info 点分首段只可能是 enterprise host（owner 名不含点）；单标签 host 仅编号形态可辨识
	const dottedHost = host.includes('.');
	if (dottedHost && parts.length < 2) {
		throw new Error(
			`Invalid ${scheme}:// URL. Expected ${scheme}://<host>/<owner>/<repo> or ${scheme}://<host>/<owner>/<repo>/<number>`,
		);
	}
	const hostPrefixed = dottedHost ? parts.length >= 2 : parts.length >= 3 && parsePositiveDecimalInt(parts[2]) !== undefined;
	let repoHost: string | undefined;
	if (hostPrefixed) {
		repoHost = host;
		host = parts[0] ?? '';
		parts = parts.slice(1);
	}
	const formatRepoRef = (ref: string): string => (repoHost ? `${repoHost.toLowerCase()}/${ref}` : ref);
	let repo: string | undefined;
	let numberPart: string | undefined;
	let diffParts: string[] = [];
	if (!host && parts.length === 0) {
		return parseListOptions(url, scheme);
	}
	if (host && parts.length === 0) {
		numberPart = host;
	} else if (parts[0] === 'diff' && parsePositiveDecimalInt(host) !== undefined) {
		numberPart = host;
		diffParts = parts;
	} else if (host && parts.length === 1) {
		return parseListOptions(url, scheme, formatRepoRef(`${host}/${parts[0]}`));
	} else if (host && parts.length >= 2) {
		repo = formatRepoRef(`${host}/${parts[0]}`);
		numberPart = parts[1];
		diffParts = parts.slice(2);
	} else {
		throw new Error(
			`Invalid ${scheme}:// URL. Expected ${scheme}://, ${scheme}://<number>, ${scheme}://<owner>/<repo>, or ${scheme}://<owner>/<repo>/<number>`,
		);
	}
	if (diffParts.length > 0) {
		if (scheme === 'issue') {
			throw new Error(
				'Invalid issue:// URL. Issue views do not have a diff; use pr://<owner>/<repo>/<n>/diff for pull requests.',
			);
		}
		if (diffParts[0] !== 'diff' || diffParts.length > 2) {
			throw new Error('Invalid pr:// URL. Expected pr://<n>, pr://<n>/diff, pr://<n>/diff/all, or pr://<n>/diff/<i>');
		}
	}
	const num = parsePositiveDecimalInt(numberPart);
	if (num === undefined) {
		throw new Error(`Invalid ${scheme}:// number: ${numberPart ?? '(missing)'}`);
	}
	if (diffParts.length === 0) {
		const commentsParam = url.searchParams.get('comments');
		const comments = commentsParam === null ? true : !(commentsParam === '0' || commentsParam.toLowerCase() === 'false');
		return { kind: 'single', ...(repo ? { repo } : {}), number: num, comments };
	}
	// info diff 家族可带 ?at=<fetchedAt> 钉住缓存代次快照（正整数校验）
	const fetchedAt = parsePinnedDiffGeneration(url);
	const sub = diffParts[1];
	if (sub === undefined) {
		return { kind: 'pr-diff', ...(repo ? { repo } : {}), number: num, mode: 'list', ...(fetchedAt !== undefined ? { fetchedAt } : {}) };
	}
	if (sub === 'all') {
		return { kind: 'pr-diff', ...(repo ? { repo } : {}), number: num, mode: 'all', ...(fetchedAt !== undefined ? { fetchedAt } : {}) };
	}
	const idx = parsePositiveDecimalInt(sub);
	if (idx === undefined) {
		throw new Error(`Invalid pr:// diff sub-path '${sub}'. Use 'all' or a 1-indexed file number.`);
	}
	return { kind: 'pr-diff', ...(repo ? { repo } : {}), number: num, mode: 'slice', index: idx, ...(fetchedAt !== undefined ? { fetchedAt } : {}) };
}

/** 解析 ?at= 钉住代次（缺省 undefined；非正整数显式报错） */
function parsePinnedDiffGeneration(url: InternalUrl): number | undefined {
	const raw = url.searchParams.get('at');
	if (raw === null) return undefined;
	const parsed = parsePositiveDecimalInt(raw);
	if (parsed === undefined) {
		throw new Error(`Invalid pr:// diff snapshot '${raw}'. Expected a positive integer cache generation.`);
	}
	return parsed;
}

/** gh issue/pr 列表 JSON 条目最小形状 */
interface ForgeListItem {
	number?: number;
	title?: string;
	state?: string;
	isDraft?: boolean;
	author?: { login?: string } | null;
	labels?: Array<{ name?: string }>;
	createdAt?: string;
	updatedAt?: string;
}

/** 渲染列表条目（状态 + 编号 + 作者 + 时间 + 标题 + URL） */
function formatListItem(scheme: 'issue' | 'pr', repo: string, item: ForgeListItem): string {
	const number = item.number ?? '?';
	const title = item.title ?? '(no title)';
	const state = item.state?.toLowerCase() ?? '?';
	const draft = scheme === 'pr' && item.isDraft ? ' [draft]' : '';
	const author = item.author?.login ?? '?';
	const updated = item.updatedAt ?? item.createdAt ?? '';
	const labels = (item.labels ?? []).map((label) => label.name).filter(Boolean).join(', ');
	const labelSuffix = labels ? `  labels: ${labels}` : '';
	return `- [${state}${draft}] #${number}  @${author}  ${updated}\n    ${title}${labelSuffix}\n    ${scheme}://${repo}/${number}`;
}

/** 会话中止校验（快速失败） */
function throwIfAborted(context?: ResolveContext): void {
	if (context?.signal?.aborted) throw new Error('aborted');
}

/** 解析默认仓库（短形 URL）；失败给出带引导的错误 */
async function resolveRepoOrThrow(scheme: 'issue' | 'pr', repo: string | undefined, context: ResolveContext | undefined): Promise<string> {
	if (repo) return repo;
	try {
		return await resolveDefaultRepo(resolveCwd(context), context?.signal);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw new Error(
			`${scheme}:// could not resolve a default repo from the current session: ${message}\nUse ${scheme}://<owner>/<repo> instead.`,
		);
	}
}

/** issue:// 内置 fallback 文案（目录缺失时的兜底；正文与 urlscheme/url-issue.md 一致） */
const FALLBACK_ISSUE_PROMPT_DOC = [
	'issue://<N> / issue://<owner>/<repo>/<N> — 读取 GitHub issue（含评论）；issue:// 列当前仓库近期 issue。',
	'列表参数 ?state=&limit=&author=&label=；?comments=0 抑制评论。单条经本地缓存（注记新鲜度；刷新失败降级缓存并警示）。需 gh CLI 在 PATH 且会话可解析 git origin。',
].join('\n');

/** pr:// 内置 fallback 文案（目录缺失时的兜底；正文与 urlscheme/url-pr.md 一致） */
const FALLBACK_PR_PROMPT_DOC = [
	'pr://<N> / pr://<owner>/<repo>/<N> — 读取 GitHub PR（含评论与 diff 指引）；pr:// 列近期 PR。',
	'PR diff 三态：pr://<N>/diff（文件清单）、/diff/all（全量 unified diff）、/diff/<i>（单文件，1 起）；追加 ?at=<fetchedAt> 可钉住缓存代次快照。',
	'列表参数 ?state=&limit=&author=&label=；?comments=0 抑制评论。单条/diff 经本地缓存（注记新鲜度）。需 gh CLI 在 PATH。',
].join('\n');

/** 文档面解析（内置提示词目录优先，缺条目回退内置文本） */
function resolveSchemePromptDoc(key: string, fallback: string): string {
	try {
		return resolvePromptText(key)?.text ?? fallback;
	} catch {
		return fallback;
	}
}

/** issue:// 文档面（数据源=urlscheme/url-issue.md） */
const ISSUE_PROMPT_DOC = resolveSchemePromptDoc('url.issue', FALLBACK_ISSUE_PROMPT_DOC);

/** pr:// 文档面（数据源=urlscheme/url-pr.md） */
const PR_PROMPT_DOC = resolveSchemePromptDoc('url.pr', FALLBACK_PR_PROMPT_DOC);

/** issue/pr 共用解析器（CLI 缝注入 + 缓存门面） */
async function resolveForgeUrl(
	scheme: 'issue' | 'pr',
	url: InternalUrl,
	context: ResolveContext | undefined,
	cli: ForgeCli,
	cache: ForgeCacheApi,
): Promise<InternalResource> {
	throwIfAborted(context);
	if (!cli.available()) {
		throw new Error(
			`gh CLI not found on PATH; ${scheme}:// requires the GitHub CLI (https://cli.github.com). Install it or add it to PATH.`,
		);
	}
	const parsed = parseForgeItemUrl(url, scheme);
	const cwd = resolveCwd(context);
	if (parsed.kind === 'list') {
		const repo = await resolveRepoOrThrow(scheme, parsed.repo, context);
		const fields =
			scheme === 'issue'
				? ['number', 'title', 'state', 'author', 'labels', 'createdAt', 'updatedAt']
				: ['number', 'title', 'state', 'isDraft', 'author', 'labels', 'createdAt', 'updatedAt'];
		const args = [scheme, 'list', '--repo', repo, '--state', parsed.state, '--limit', String(parsed.limit), '--json', fields.join(',')];
		if (parsed.author) args.push('--author', parsed.author);
		if (parsed.label) args.push('--label', parsed.label);
		const items = JSON.parse(await cli.run(args, { cwd, ...(context?.signal ? { signal: context.signal } : {}) })) as ForgeListItem[];
		const header =
			scheme === 'issue'
				? `# Issues in ${repo} (${parsed.state}, up to ${parsed.limit})`
				: `# Pull Requests in ${repo} (${parsed.state}, up to ${parsed.limit})`;
		const body = items.length === 0 ? '_No matches._' : items.map((item) => formatListItem(scheme, repo, item)).join('\n\n');
		const footer = `\n\n---\nRead a specific item: \`${scheme}://${repo}/<N>\` (or \`${scheme}://<N>\` for the current repo).`;
		return buildResource(url, `${header}\n\n${body}${footer}`, 'text/markdown', [`Live listing for ${repo}`]);
	}
	if (parsed.kind === 'pr-diff') {
		return await resolvePrDiffResource(scheme, url, parsed, context, cli, cache, cwd);
	}
	const repo = await resolveRepoOrThrow(scheme, parsed.repo, context);
	const jsonFields =
		scheme === 'issue'
			? ['number', 'title', 'state', 'stateReason', 'author', 'labels', 'createdAt', 'updatedAt', 'body', 'comments']
			: ['number', 'title', 'state', 'isDraft', 'author', 'baseRefName', 'headRefName', 'labels', 'createdAt', 'updatedAt', 'body', 'comments'];
	const lookup = await cache.getOrFetchView<Record<string, unknown>>({
		repo,
		kind: scheme,
		number: parsed.number,
		includeComments: parsed.comments,
		fetchFresh: async () => {
			let item: Record<string, unknown>;
			try {
				item = JSON.parse(
					await cli.run([scheme, 'view', String(parsed.number), '--repo', repo, '--json', jsonFields.join(',')], {
						cwd,
						...(context?.signal ? { signal: context.signal } : {}),
					}),
				) as Record<string, unknown>;
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				throw new Error(`${scheme}:// resolution failed: ${message}`);
			}
			return { rendered: renderSingleItem(scheme, repo, item, parsed.comments), payload: item };
		},
	});
	const notes: string[] = [formatFreshnessNote(lookup.status, lookup.fetchedAt)];
	if (!parsed.comments) notes.push('Comments disabled');
	if (scheme === 'pr') notes.push(`Diff: pr://${repo}/${parsed.number}/diff`);
	const content =
		lookup.status === 'stale'
			? `> WARNING: Live GitHub refresh failed; this ${scheme} content is cached and may be stale.\n\n${lookup.rendered}`
			: lookup.rendered;
	return buildResource(url, content, 'text/markdown', notes);
}

/** pr diff 家族：实时行经缓存（后台刷新），?at= 钉住代次快照 */
async function resolvePrDiffResource(
	scheme: 'issue' | 'pr',
	url: InternalUrl,
	parsed: Extract<ForgeParsed, { kind: 'pr-diff' }>,
	context: ResolveContext | undefined,
	cli: ForgeCli,
	cache: ForgeCacheApi,
	cwd: string,
): Promise<InternalResource> {
	const repo = await resolveRepoOrThrow(scheme, parsed.repo, context);
	const baseUrl = `pr://${repo}/${parsed.number}`;
	const labels = {
		baseUrl,
		heading: `Pull Request Diff: ${repo}#${parsed.number}`,
		noun: 'PR',
	};
	// info ?at= 钉住：只读代次快照，不触实时行
	if (parsed.fetchedAt !== undefined) {
		const pinned = cache.getRetainedGeneration<ForgeDiffPayload['files']>(repo, 'pr-diff', parsed.number, parsed.fetchedAt);
		if (!pinned) {
			throw new Error(
				`pr://${repo}/${parsed.number}/diff?at=${parsed.fetchedAt} is not available: the pinned snapshot expired, the cache is disabled, or it was never retained. Read ${baseUrl}/diff for the live view.`,
			);
		}
		const query = `?at=${parsed.fetchedAt}`;
		return renderDiffFamilyResource(url, parsed.mode, parsed.index, { files: pinned.payload, lines: pinned.rendered.split('\n') }, {
			...labels,
			snapshotQuery: query,
		});
	}
	const lookup = await cache.getOrFetchView<ForgeDiffPayload['files']>({
		repo,
		kind: 'pr-diff',
		number: parsed.number,
		includeComments: false,
		fetchFresh: async () => {
			const unified = await cli.run(['pr', 'diff', String(parsed.number), '--repo', repo], {
				cwd,
				...(context?.signal ? { signal: context.signal } : {}),
			});
			const payload = parseUnifiedDiff(unified);
			return { rendered: unified, payload: payload.files };
		},
	});
	// info miss/refreshed 代次可钉住：保留快照供后续 ?at= 引用
	let snapshotQuery: string | undefined;
	if (lookup.status === 'miss' || lookup.status === 'refreshed') {
		const retained = cache.retainGeneration({
			repo,
			kind: 'pr-diff',
			number: parsed.number,
			rendered: lookup.rendered,
			payload: lookup.payload,
			fetchedAt: lookup.fetchedAt,
		});
		if (retained !== null) snapshotQuery = `?at=${retained}`;
	}
	const resource = renderDiffFamilyResource(
		url,
		parsed.mode,
		parsed.index,
		{ files: lookup.payload, lines: lookup.rendered.split('\n') },
		{ ...labels, ...(snapshotQuery ? { snapshotQuery } : {}) },
	);
	const freshness = formatFreshnessNote(lookup.status, lookup.fetchedAt);
	return { ...resource, notes: [...(resource.notes ?? []), freshness, ...(snapshotQuery ? [`Pin snapshot: ${baseUrl}/diff${snapshotQuery}`] : [])] };
}

/** 渲染单条视图（标题 + 字段 + 正文 + 评论） */
function renderSingleItem(scheme: 'issue' | 'pr', repo: string, item: Record<string, unknown>, comments: boolean): string {
	const number = item.number ?? '?';
	const title = item.title ?? '(no title)';
	const state = String(item.state ?? '?').toLowerCase();
	const author = (item.author as { login?: string } | undefined)?.login ?? '?';
	const draft = scheme === 'pr' && item.isDraft === true ? ' [draft]' : '';
	const labels = ((item.labels ?? []) as Array<{ name?: string }>).map((label) => label.name).filter(Boolean).join(', ');
	const created = item.createdAt ?? '';
	const updated = item.updatedAt ?? '';
	const body = typeof item.body === 'string' && item.body.trim() ? item.body : '_(no description)_';
	const sections = [
		`# ${scheme}://${repo}/${number}: ${title}`,
		'',
		`- State: **${state}${draft}**`,
		`- Author: @${author}`,
		labels ? `- Labels: ${labels}` : '',
		created ? `- Created: ${created}` : '',
		updated ? `- Updated: ${updated}` : '',
		scheme === 'pr' && typeof item.baseRefName === 'string' ? `- Branch: \`${item.headRefName ?? '?'}\` → \`${item.baseRefName}\`` : '',
		'',
		'## Description',
		'',
		body,
	];
	if (comments) {
		const list = (item.comments ?? []) as Array<{ author?: { login?: string }; body?: string; createdAt?: string }>;
		sections.push('', '## Comments', '');
		if (list.length === 0) {
			sections.push('_(no comments)_');
		} else {
			for (const comment of list) {
				sections.push(`### @${comment.author?.login ?? '?'} (${comment.createdAt ?? ''})`, '', comment.body ?? '', '');
			}
		}
	}
	return `${sections.filter((line, index) => line !== '' || sections[index - 1] !== '').join('\n')}\n`;
}

/** 构建资源（补 size） */
function buildResource(url: InternalUrl, content: string, contentType: InternalResource['contentType'], notes?: string[]): InternalResource {
	return {
		url: url.href,
		content,
		contentType,
		size: Buffer.byteLength(content, 'utf-8'),
		...(notes && notes.length > 0 ? { notes } : {}),
	};
}

/** issue:// 协议 handler */
export class IdeIssueUrlHandler implements ProtocolHandler {
	readonly scheme = 'issue';
	readonly spec: SchemeSpec = { backing: 'remote', selectors: 'lines', immutable: true };

	/** CLI 数据源（gh；测试注入替身） */
	readonly #cli: ForgeCli;

	/** 缓存门面（测试注入替身；默认进程级 SQLite 缓存） */
	readonly #cache: ForgeCacheApi;

	/**
	 * @param cli CLI 注入（缺省 gh）
	 * @param cache 缓存门面注入（缺省进程级）
	 */
	constructor(cli: ForgeCli = ghCli, cache: ForgeCacheApi = defaultForgeCache) {
		this.#cli = cli;
		this.#cache = cache;
	}

	/** 文档面：gh 在 PATH 时广告 */
	promptDoc(): string | undefined {
		return this.#cli.available() ? ISSUE_PROMPT_DOC : undefined;
	}

	/**
	 * 解析 issue 资源（列表 / 单条）。
	 * @param url 已解析 URL
	 * @param context 调用上下文
	 * @returns 资源
	 */
	async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
		try {
			return await resolveForgeUrl('issue', url, context, this.#cli, this.#cache);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			if (message.startsWith('issue://')) throw error;
			throw new Error(`issue:// resolution failed: ${message}`);
		}
	}

	/**
	 * 补全候选：默认仓库引用。
	 * @param _query 未用查询
	 * @param context 调用上下文
	 * @returns 候选列表
	 */
	async complete(_query?: string, context?: ResolveContext): Promise<UrlCompletion[]> {
		if (!this.#cli.available()) return [];
		try {
			const repo = await resolveDefaultRepo(resolveCwd(context), context?.signal);
			return [{ value: repo, label: repo, description: 'Default repository (git origin)' }];
		} catch {
			return [];
		}
	}
}

/** pr:// 协议 handler */
export class IdePrUrlHandler implements ProtocolHandler {
	readonly scheme = 'pr';
	readonly spec: SchemeSpec = { backing: 'remote', selectors: 'lines', immutable: true };

	/** CLI 数据源（gh；测试注入替身） */
	readonly #cli: ForgeCli;

	/** 缓存门面（测试注入替身；默认进程级 SQLite 缓存） */
	readonly #cache: ForgeCacheApi;

	/**
	 * @param cli CLI 注入（缺省 gh）
	 * @param cache 缓存门面注入（缺省进程级）
	 */
	constructor(cli: ForgeCli = ghCli, cache: ForgeCacheApi = defaultForgeCache) {
		this.#cli = cli;
		this.#cache = cache;
	}

	/** 文档面：gh 在 PATH 时广告 */
	promptDoc(): string | undefined {
		return this.#cli.available() ? PR_PROMPT_DOC : undefined;
	}

	/**
	 * 解析 PR 资源（列表 / 单条 / diff 家族）。
	 * @param url 已解析 URL
	 * @param context 调用上下文
	 * @returns 资源
	 */
	async resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource> {
		try {
			return await resolveForgeUrl('pr', url, context, this.#cli, this.#cache);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			if (message.startsWith('pr://')) throw error;
			throw new Error(`pr:// resolution failed: ${message}`);
		}
	}

	/**
	 * 补全候选：默认仓库引用。
	 * @param _query 未用查询
	 * @param context 调用上下文
	 * @returns 候选列表
	 */
	async complete(_query?: string, context?: ResolveContext): Promise<UrlCompletion[]> {
		if (!this.#cli.available()) return [];
		try {
			const repo = await resolveDefaultRepo(resolveCwd(context), context?.signal);
			return [{ value: repo, label: repo, description: 'Default repository (git origin)' }];
		} catch {
			return [];
		}
	}
}
