/**
 * bash 写操作后的 forge 缓存失效检测：
 * 在命令执行前解析命令串，识别 `gh issue|pr <写子命令>` 并按编号/仓库失效
 * forge_view_cache 行，使写后的 issue:// / pr:// 读取立即反映新状态而不是
 * 最长软 TTL 陈旧快照。过度失效优于陈旧（一次多余 miss 代价远小于陈旧展示）。
 *
 * 接线点：bash 工具执行入口（执行前调用 invalidateForgeCacheForBashCommand；
 * 执行成功后调用 invalidateForgeCacheForBashResult 处理 git push 目标）。
 */
import { execFile } from 'node:child_process';
import * as path from 'node:path';

import {
	invalidateForgeCacheForNumber,
	invalidateForgeCacheForRepo,
	invalidateForgePullRequestsForRepo,
} from './ideForgeCacheCore';
import { parseGitRemoteRepoRef } from './ideIssuePrUrlCore';

/** issue 写子命令（变更可见状态或渲染正文） */
const MUTATING_ISSUE_SUBCMDS: ReadonlySet<string> = new Set([
	'close',
	'reopen',
	'delete',
	'edit',
	'comment',
	'lock',
	'unlock',
	'pin',
	'unpin',
	'transfer',
	'develop',
]);

/** PR 写子命令（变更可见状态或渲染正文） */
const MUTATING_PR_SUBCMDS: ReadonlySet<string> = new Set([
	'close',
	'reopen',
	'merge',
	'ready',
	'edit',
	'comment',
	'review',
	'lock',
	'unlock',
]);

/** 值占位 flag（下一 token 为其值，跳过避免误认编号） */
const VALUE_TAKING_FLAGS: ReadonlySet<string> = new Set([
	'-m',
	'--milestone',
	'-t',
	'--title',
	'-b',
	'--body',
	'-F',
	'--body-file',
	'-a',
	'--assignee',
	'--add-assignee',
	'--remove-assignee',
	'-l',
	'--label',
	'--add-label',
	'--remove-label',
	'-p',
	'--project',
	'--add-project',
	'--remove-project',
	'--add-reviewer',
	'--remove-reviewer',
	'-B',
	'--base',
	'-c',
	'--comment',
	'-r',
	'--reason',
	'--branch',
	'--subject',
	'--match-head-commit',
	'--author-email',
]);

/** PR URL 形态（https://host/owner/repo/pull/N） */
const PR_URL_PATTERN = /^https:\/\/([^/\s]+)\/([^/\s]+\/[^/\s]+)\/pull\/(\d+)(?:[/?#].*)?$/i;

/** issue URL 形态（https://host/owner/repo/issues/N） */
const ISSUE_URL_PATTERN = /^https:\/\/([^/\s]+)\/([^/\s]+\/[^/\s]+)\/issues\/(\d+)(?:[/?#].*)?$/i;

/** 检测命中：编号优先；无编号按仓库；两者皆无 = 全量失效 */
export interface GhMutationHit {
	/** issue/PR 编号 */
	number?: number;
	/** 命令显式携带的仓库 */
	repo?: string;
}

/** shell 分段切分（管道/逻辑连接/分号/重定向处断开；引号内保留） */
export function tokenizeShellSegments(command: string): string[][] {
	const segments: string[][] = [];
	let current: string[] = [];
	let token = '';
	let quote: '"' | "'" | undefined;
	let hasToken = false;
	const flush = (): void => {
		if (hasToken) {
			current.push(token);
			token = '';
			hasToken = false;
		}
	};
	for (let index = 0; index < command.length; index += 1) {
		const ch = command[index] ?? '';
		if (quote) {
			if (ch === quote) quote = undefined;
			else token += ch;
			continue;
		}
		if (ch === '"' || ch === "'") {
			quote = ch;
			hasToken = true;
			continue;
		}
		if (/\s/.test(ch)) {
			flush();
			continue;
		}
		if (ch === ';' || ch === '|' || ch === '&' || ch === '<' || ch === '>') {
			flush();
			if (current.length > 0) segments.push(current);
			current = [];
			// info && / || / 2>&1 类序列：吃掉紧随的同类连接符
			if ((ch === '|' || ch === '&') && command[index + 1] === ch) index += 1;
			continue;
		}
		token += ch;
		hasToken = true;
	}
	flush();
	if (current.length > 0) segments.push(current);
	return segments;
}

/**
 * 在单段 argv 中寻找顶层 `gh (issue|pr) <写子命令>` 及失效键。
 * @param tokens 单段 shell argv
 * @returns 命中；非 gh 写命令返回 null
 */
export function detectGhMutation(tokens: readonly string[]): GhMutationHit | null {
	const ghIdx = tokens.indexOf('gh');
	if (ghIdx === -1) return null;
	const subject = tokens[ghIdx + 1];
	if (subject !== 'issue' && subject !== 'pr') return null;
	const subcmd = tokens[ghIdx + 2];
	if (!subcmd) return null;
	const expected = subject === 'issue' ? MUTATING_ISSUE_SUBCMDS : MUTATING_PR_SUBCMDS;
	if (!expected.has(subcmd)) return null;
	let repo: string | undefined;
	// info 第一遍扫 --repo（可出现在位置参数前后）
	for (let index = ghIdx + 3; index < tokens.length; index += 1) {
		const token = tokens[index] ?? '';
		if (token === '-R' || token === '--repo') {
			const next = tokens[index + 1];
			if (next) repo = next;
			index += 1;
			continue;
		}
		if (token.startsWith('--repo=')) repo = token.slice('--repo='.length);
	}
	// info 第二遍找编号/URL 位置参数（跳过值占位 flag 的值）
	for (let index = ghIdx + 3; index < tokens.length; index += 1) {
		const token = tokens[index] ?? '';
		if (token === '-R' || token === '--repo' || VALUE_TAKING_FLAGS.has(token)) {
			index += 1;
			continue;
		}
		if (token.startsWith('-')) continue;
		if (/^\d+$/.test(token)) {
			const direct = Number(token);
			if (Number.isSafeInteger(direct) && direct > 0) {
				return repo !== undefined ? { number: direct, repo } : { number: direct };
			}
		}
		const urlMatch = (subject === 'pr' ? PR_URL_PATTERN : ISSUE_URL_PATTERN).exec(token);
		if (urlMatch) {
			const num = Number(urlMatch[3]);
			if (Number.isSafeInteger(num) && num > 0) return { number: num, repo: `${(urlMatch[1] ?? '').toLowerCase()}/${urlMatch[2] ?? ''}` };
		}
	}
	return repo !== undefined ? { repo } : {};
}

/**
 * 命令写操作后失效 forge 缓存（无 gh 写命令时零副作用；可无条件调用）。
 * @param command 即将执行/已执行的 bash 命令串
 */
export function invalidateForgeCacheForBashCommand(command: string): void {
	if (!command?.includes('gh')) return;
	for (const segment of tokenizeShellSegments(command)) {
		const hit = detectGhMutation(segment);
		if (!hit) continue;
		if (hit.number !== undefined) invalidateForgeCacheForNumber(hit.number);
		else invalidateForgeCacheForRepo(hit.repo);
	}
}

/** git push 取值 flag（下一 token 为其值，需跳过避免误认远端名） */
const PUSH_VALUE_FLAGS: ReadonlySet<string> = new Set(['--receive-pack', '--exec', '-o', '--push-option']);

/** 重定向词（2>&1 词法化为 2>，>/dev/null 同理） */
const REDIRECT_PATTERN = /^\d*[<>]/;

/** push 目标解析的 git 注入（测试替身） */
export interface PushTargetDeps {
	/** git 子命令执行（返回 stdout 去空白；失败/空输出 undefined） */
	runGit?: (args: readonly string[], cwd: string) => Promise<string | undefined>;
}

/** 单段 push 解析结果 */
export interface PushSegment {
	/** -C 叠加后的 git 工作目录 */
	cwd: string;
	/** 显式远端名（位置参数或 --repo；未给出 undefined） */
	remote?: string;
	/** dry-run：不产生真实推送 */
	dryRun: boolean;
}

/**
 * 执行 git 子命令（默认实现）。
 * @param args git 参数
 * @param cwd 工作目录
 * @returns stdout 去空白；失败或空输出 undefined
 */
async function runGit(args: readonly string[], cwd: string): Promise<string | undefined> {
	return await new Promise((resolve) => {
		execFile('git', [...args], { timeout: 10_000, windowsHide: true, cwd }, (error, stdout) => {
			const text = String(stdout ?? '').trim();
			resolve(error || !text ? undefined : text);
		});
	});
}

/** 空白结果归一为 undefined（注入替身可能返回空串） */
function nonEmpty(value: string | undefined): string | undefined {
	return value && value.trim() ? value.trim() : undefined;
}

/**
 * 解析单段 shell argv 是否为 git push，并提取工作目录/远端/dry-run。
 * @param tokens 单段 shell argv
 * @param initialCwd 调用方工作目录
 * @returns 解析结果；非 git push 返回 null
 */
export function parsePushSegment(tokens: readonly string[], initialCwd: string): PushSegment | null {
	const first = path.basename(tokens[0] ?? '');
	if (first.replace(/\.exe$/i, '').toLowerCase() !== 'git') return null;
	let cwd = initialCwd;
	let index = 1;
	// info 吃掉 push 之前的全局参数（-C 目录 / 分页器开关）
	for (; index < tokens.length; index += 1) {
		const token = tokens[index] ?? '';
		if (token === '-C') {
			cwd = path.resolve(cwd, tokens[index + 1] ?? '');
			index += 1;
		} else if (token.startsWith('-C') && token.length > 2) {
			cwd = path.resolve(cwd, token.slice(2));
		} else if (token === '--no-pager' || token === '--paginate') {
			continue;
		} else {
			break;
		}
	}
	if (tokens[index] !== 'push') return null;
	let positional: string | undefined;
	let repoFlag: string | undefined;
	let dryRun = false;
	for (index += 1; index < tokens.length; index += 1) {
		const token = tokens[index] ?? '';
		// info 重定向词到此为止（2>&1 / >/dev/null 不属于 push 参数）
		if (REDIRECT_PATTERN.test(token)) break;
		if (token === '--dry-run' || /^-[^-]*n/.test(token)) {
			dryRun = true;
			break;
		}
		if (token === '--repo') {
			repoFlag = tokens[index + 1];
			index += 1;
			continue;
		}
		if (token.startsWith('--repo=')) {
			repoFlag = token.slice('--repo='.length);
			continue;
		}
		if (PUSH_VALUE_FLAGS.has(token)) {
			index += 1;
			continue;
		}
		if (token === '--') {
			positional ??= tokens[index + 1];
			break;
		}
		if (!token.startsWith('-')) positional ??= token;
	}
	const remote = positional ?? repoFlag;
	return dryRun ? { cwd, dryRun: true } : { cwd, dryRun: false, ...(remote ? { remote } : {}) };
}

/**
 * 解析 git push 实际推送的仓库引用。
 * 远端名优先级：位置参数 > --repo > branch.<b>.pushRemote > remote.pushDefault >
 * branch.<b>.remote > 单个 remote > origin；URL 取 remote.<name>.pushurl > url。
 * dry-run 与非 push 调用返回 undefined（不产生真实推送）。
 * @param tokens 单段 shell argv
 * @param cwd 调用方工作目录
 * @param deps git 执行注入（测试替身）
 * @returns 被推送仓库引用；不可解析 undefined
 */
export async function resolvePushedRepo(
	tokens: readonly string[],
	cwd: string,
	deps?: PushTargetDeps,
): Promise<string | undefined> {
	const segment = parsePushSegment(tokens, cwd);
	if (!segment || segment.dryRun) return undefined;
	const git = deps?.runGit ?? runGit;
	const workdir = segment.cwd;
	let remote = segment.remote;
	if (!remote) {
		const branch = nonEmpty(await git(['rev-parse', '--abbrev-ref', 'HEAD'], workdir));
		// info 按 git 的取值优先级逐级回退（命中即停，少跑一次 git）
		const branchConfig = async (key: string): Promise<string | undefined> =>
			branch ? nonEmpty(await git(['config', '--get', `branch.${branch}.${key}`], workdir)) : undefined;
		remote =
			(await branchConfig('pushRemote')) ??
			(nonEmpty(await git(['config', '--get', 'remote.pushDefault'], workdir)) ??
				(await branchConfig('remote')));
		if (!remote) {
			const listing = nonEmpty(await git(['remote'], workdir));
			const remotes = listing ? listing.split('\n').map((name) => name.trim()).filter(Boolean) : [];
			remote = remotes.length === 1 ? remotes[0] : 'origin';
		}
	}
	const pushUrl = nonEmpty(await git(['config', '--get', `remote.${remote}.pushurl`], workdir));
	const url = pushUrl ?? (nonEmpty(await git(['config', '--get', `remote.${remote}.url`], workdir)) ?? remote);
	const ref = parseGitRemoteRepoRef(url);
	return ref ?? undefined;
}

/**
 * bash 执行成功后：解析命令中的 git push 目标仓库并失效其 PR 行。
 * 与编号/仓库检测同理，目标解析失败按不过度失效处理（一次陈旧优于误清他仓）。
 * @param command 已执行的 bash 命令串
 * @param cwd 会话工作区根
 * @param result 执行结果（仅 exitCode 0 生效）
 * @param deps git 执行注入（测试替身）
 */
export async function invalidateForgeCacheForBashResult(
	command: string,
	cwd: string,
	result: { exitCode?: number },
	deps?: PushTargetDeps,
): Promise<void> {
	if (result.exitCode !== 0 || !command.includes('push')) return;
	for (const tokens of tokenizeShellSegments(command)) {
		try {
			const repo = await resolvePushedRepo(tokens, cwd, deps);
			if (repo) invalidateForgePullRequestsForRepo(repo);
		} catch {
			// info 目标解析失败跳过该段（不影响其余段失效）
		}
	}
}
