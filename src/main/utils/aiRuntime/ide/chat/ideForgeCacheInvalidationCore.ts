/**
 * bash 写操作后的 forge 缓存失效检测：
 * 在命令执行前解析命令串，识别 `gh issue|pr <写子命令>` 并按编号/仓库失效
 * forge_view_cache 行，使写后的 issue:// / pr:// 读取立即反映新状态而不是
 * 最长软 TTL 陈旧快照。过度失效优于陈旧（一次多余 miss 代价远小于陈旧展示）。
 *
 * 接线点：bash 工具执行入口（执行前调用 invalidateForgeCacheForBashCommand）。
 */
import { invalidateForgeCacheForNumber, invalidateForgeCacheForRepo } from './ideForgeCacheCore';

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
