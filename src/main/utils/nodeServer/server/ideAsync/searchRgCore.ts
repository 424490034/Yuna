/**
 * searchRgCore — ripgrep 搜索引擎共享层（agent searchInFilesRg 工具与渲染层
 * contentSearch RPC 共用）：rg 路径解析、参数构建、spawn 与 --json 事件解析。
 * 无 nodeServer 路由依赖，纯引擎能力。
 */

import { spawn } from 'child_process';
import * as readline from 'readline';
import path from 'node:path';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { getBinaryPath } from '../../../binary/binaryResolver';
import { buildRgGlobArgs } from './searchRgGlob';

/** 单文件大小上限（字节）；超限文件不参与搜索，避免大文件拖垮扫描 */
export const DEFAULT_MAX_FILE_SIZE = 20 * 1024 * 1024;

/** rg 子匹配范围 */
export interface RgMatchRange {
	start: number;
	end: number;
}

/** 单条搜索匹配（文件路径为绝对路径） */
export interface RgSearchMatch {
	/** 匹配文件绝对路径 */
	filePath: string;
	/** 1-based 起始行号 */
	line: number;
	/** 1-based 结束行号（多行匹配时 > line；单行匹配与 line 相同） */
	endLine: number;
	/** 匹配行内容（去尾换行；多行匹配含中间换行） */
	preview: string;
	/** 行内匹配区间列表（相对 preview 起点为 0；上下文行无区间） */
	ranges: RgMatchRange[];
	/** 是否上下文行（--context 模式的命中前后文；不参与命中计数与替换） */
	isContext?: boolean;
}

/** 一次 rg 搜索的运行参数（与 agent 工具入参同形状） */
export interface RgSearchParams {
	/** 搜索目录（绝对路径） */
	directory: string;
	/** 查询内容（文本或正则） */
	query: string;
	isRegex?: boolean;
	matchCase?: boolean;
	wholeWord?: boolean;
	/** 包含 glob 规则 */
	include?: string[];
	/** 精确位置 glob（path 目录/文件目标；仅锚定到搜索根，不做搜索框前缀展开） */
	pathGlobs?: string[];
	/** 排除 glob 规则 */
	exclude?: string[];
	/** 包含隐藏文件（.github/.vscode/.env 等） */
	includeHidden?: boolean;
	/** 遵循工作区 .gitignore/.ignore（关闭则完全忽略忽略文件） */
	respectGitIgnore?: boolean;
	/** 遵循 git 全局忽略文件（core.excludesFile；缺省不遵循） */
	respectGlobalIgnore?: boolean;
	/** 遵循父目录忽略文件（缺省不遵循） */
	respectParentIgnore?: boolean;
	/** 跟随符号链接目录（缺省跟随） */
	followSymlinks?: boolean;
	/** 匹配行上下文行数 */
	contextLines?: number;
	/** 单文件大小上限（字节；缺省 20MB） */
	maxFileSize?: number;
	/** 智能大小写：查询含大写字母时自动区分大小写（缺省开启） */
	smartCase?: boolean;
	/** 多行模式（正则跨行 / 查询含换行） */
	multiline?: boolean;
	/**
	 * 文件编码（规范名，如 gbk / big5 / shift-jis / utf-16le）。
	 * utf8 与空值不传 --encoding（用 rg 默认）；其余显式指定，
	 * 否则非 UTF-8 文件会被 rg 当二进制直接跳过（表现为搜不到）。
	 */
	encoding?: string;
	/** 最大命中条数（按行内命中区间计数；超过截断，缺省不限） */
	maxResults?: number;
}

/** rg 运行结果 */
export interface RgSearchResult {
	matches: RgSearchMatch[];
	truncated: boolean;
	/** 进程级错误（退出码异常/rg 缺失；code 1 = 无匹配属正常） */
	error?: string;
}

/** 流式搜索事件：一条命中（含上下文行） */
export interface RgStreamMatchEvent {
	match: RgSearchMatch;
}

/** 流式搜索事件：搜索完成（终态） */
export interface RgStreamDoneEvent {
	truncated: boolean;
	/** 命中区间总数（上下文行不计入；与 maxResults 计数口径一致） */
	total: number;
}

/** 流式搜索事件：搜索失败（终态；进程级错误） */
export interface RgStreamErrorEvent {
	message: string;
}

/** 流式搜索事件（逐条推给消费方的增量载荷） */
export type RgStreamEvent =
	| ({ type: 'match' } & RgStreamMatchEvent)
	| ({ type: 'done' } & RgStreamDoneEvent)
	| ({ type: 'error' } & RgStreamErrorEvent);

/** 流式搜索消费回调（每条事件同步调用；抛错会中断消费循环） */
export type RgStreamOnEvent = (event: RgStreamEvent) => void;

/** rg 可执行路径进程级 memo（仅成功缓存；失败不缓存——rg 后置安装后无需重启即可恢复） */
let rgPathMemo: string | null = null;

/** 解析 rg 可执行文件路径：优先 BinaryManager 管理的打包 rg，回退系统 rg（成功结果进程内缓存） */
export async function resolveRgPath(): Promise<string> {
	if (rgPathMemo) {
		return rgPathMemo;
	}
	const rgPath = getBinaryPath('rg');
	if (rgPath) {
		rgPathMemo = rgPath;
		return rgPath;
	}
	return 'rg';
}

/** 查询是否含大写字母（智能大小写判定用；正则需排除转义序列干扰） */
function containsUppercase(pattern: string, isRegex: boolean): boolean {
	// info 正则模式下 `\S`/`\W`/`\B`/`\A`/`\Z` 等含字母的转义需排除，避免误判为大写
	const source = isRegex ? pattern.replace(/\\[A-Za-z]/g, '') : pattern;
	return /[A-Z]/.test(source);
}

/** 正则换行兼容：把字面换行改为 `\r?\n`（Windows CRLF 文件同样命中） */
function fixNewline(pattern: string): string {
	return pattern.replace(/\n/g, '\\r?\\n');
}

/** 转义正则元字符（多行字面量查询转正则时用） */
function escapeRegExpCharacters(pattern: string): string {
	return pattern.replace(/[\\{}*+?^$|[\]()`]/g, (ch) => `\\${ch}`);
}

/** 构建 rg 命令行参数（数组式 spawn，不经 shell；保证全量文件可被命中） */
export function buildRgArgs(input: RgSearchParams): string[] {
	const args: string[] = [];

	// info 隐藏文件与 git 依赖：默认全量搜索隐藏文件，且不要求目录是 git 仓库
	if (input.includeHidden !== false) {
		args.push('--hidden');
	}
	args.push('--no-require-git');

	// info 大小写：显式开关优先；否则按智能大小写（含大写字母 → 区分大小写）
	const caseSensitive = input.matchCase === true || (input.smartCase !== false && containsUppercase(input.query, input.isRegex === true));
	args.push(caseSensitive ? '--case-sensitive' : '--ignore-case');

	// info glob 匹配：非 Linux 下忽略大小写（Windows 路径不区分大小写）
	if (process.platform !== 'linux') {
		args.push('--glob-case-insensitive');
		args.push('--ignore-file-case-insensitive');
	}

	// info path 精确位置 glob（锚定，不展开）+ include/exclude 归一展开（补 **/ 前缀、锚定、花括号展开）
	args.push(...buildRgGlobArgs({ pathGlobs: input.pathGlobs, include: input.include, exclude: input.exclude }));

	// info 大文件跳过（默认 20MB）
	args.push('--max-filesize', String(input.maxFileSize && input.maxFileSize > 0 ? input.maxFileSize : DEFAULT_MAX_FILE_SIZE));

	// info 忽略文件：工作区 .gitignore/.ignore 跟随开关；父目录与全局忽略默认关闭
	// info （全局 core.excludesFile 常含 *.log/dist，父目录忽略会静默丢文件）
	if (input.respectGitIgnore !== false) {
		if (input.respectParentIgnore === true) {
			// 无需额外参数：ripgrep 默认即读取父目录忽略文件
		} else {
			args.push('--no-ignore-parent');
		}
	} else {
		args.push('--no-ignore');
		args.push('--no-ignore-vcs');
		args.push('--no-ignore-parent');
	}
	if (input.respectGlobalIgnore !== true) {
		args.push('--no-ignore-global');
	}

	// info 符号链接目录跟随（缺省开启）
	if (input.followSymlinks !== false) {
		args.push('--follow');
	}

	// info 文件编码：utf8/空值不传（用 rg 默认），其余显式指定
	// info （不指定时非 UTF-8 文件被 rg 判为二进制跳过，直接搜不到）
	const encoding = (input.encoding ?? '').trim().toLowerCase();
	if (encoding && encoding !== 'utf8' && encoding !== 'utf-8') {
		args.push('--encoding', encoding);
	}

	// info 允许 $ 匹配 CRLF 行尾
	args.push('--crlf');

	// info 上下文行
	if ((input.contextLines ?? 0) > 0) {
		args.push('--before-context', String(input.contextLines));
		args.push('--after-context', String(input.contextLines));
	}

	// info 查询为 `--` 时 rg 会当作参数分隔符，转义为正则
	let pattern = input.query;
	let isRegex = input.isRegex === true;
	if (pattern === '--') {
		pattern = '\\-\\-';
		isRegex = true;
	}
	/*
	 * info 跨行意图判定（编辑器语义）：
	 * - 模式含真换行（粘贴多行文本时可能发生）；
	 * - 模式含转义换行序列（`\n` / `\r` / `\N`），单行输入框只能表达这一种跨行意图，
	 *   若只判真换行则界面永远无法启用跨行正则。
	 */
	const multiline = input.multiline === true || pattern.indexOf('\n') >= 0 || /\\[rRnN]/.test(pattern);
	if (multiline && !isRegex) {
		pattern = escapeRegExpCharacters(pattern);
		isRegex = true;
	}

	// info 查询位置：以 `--` 分隔置于路径之前，避免以 `-` 开头的查询被当作参数
	let patternAfterDoubleDashes: string | null = null;
	if (input.wholeWord) {
		// info 全字匹配统一走正则（\b(?:...)\b），字面量与正则两种模式语义一致
		const body = isRegex ? `(?:${pattern})` : escapeRegExpCharacters(pattern);
		args.push('--regexp', `\\b${body}\\b`);
	} else if (isRegex) {
		args.push('--regexp', fixNewline(pattern));
		args.push('--engine', 'auto');
	} else {
		patternAfterDoubleDashes = pattern;
		args.push('--fixed-strings');
	}

	// info 忽略 RIPGREP_CONFIG_PATH 环境配置文件，保证参数完全由本层控制
	args.push('--no-config');
	args.push('--json');

	if (multiline) {
		args.push('--multiline');
	}

	args.push('--');
	if (patternAfterDoubleDashes !== null) {
		args.push(patternAfterDoubleDashes);
	}
	args.push(input.directory);
	return args;
}

/**
 * rg --json 的文本字段归一为字符串。
 * 非 UTF-8（或路径含非法字节）时 rg 只给 bytes（base64）不给 text，
 * 只读 text 会让这类命中被整体丢弃——必须走 bytes 解码兜底。
 */
function bytesOrTextToString(obj: { text?: string; bytes?: string } | undefined): string {
	if (!obj) {
		return '';
	}
	if (typeof obj.text === 'string') {
		return obj.text;
	}
	if (typeof obj.bytes === 'string') {
		return Buffer.from(obj.bytes, 'base64').toString('utf8');
	}
	return '';
}

/** 安全解析 JSON 行（非法返回 null） */
function safeJsonParse(line: string): unknown | null {
	try {
		return JSON.parse(line) as unknown;
	} catch {
		return null;
	}
}

/** 判定 rg --json 事件是否为 match/context（--context 模式下两者同形，仅 type 不同） */
function isMatchEvent(
	value: unknown,
): value is {
	type: 'match' | 'context';
	data: {
		path: { text?: string; bytes?: string };
		line_number: number;
		lines: { text?: string; bytes?: string };
		submatches: { match: { text?: string }; start: number; end: number }[];
	};
} {
	if (!value || typeof value !== 'object') {
		return false;
	}
	const v = value as { type?: unknown; data?: unknown };
	return (v.type === 'match' || v.type === 'context') && !!v.data && typeof v.data === 'object';
}

/** 绝对路径归一（rg 输出相对目录时补全） */
function toAbsoluteFromDirectory(directory: string, p: string): string {
	if (path.isAbsolute(p)) {
		return p;
	}
	return path.join(directory, p);
}

/**
 * 运行一次 rg 内容搜索并把 --json 事件流式回调给 onEvent。
 *
 * maxResults 语义（与主流编辑器一致）：
 * - 按**行内命中区间数**计数（同一行 N 次命中算 N），上下文行不计入；
 * - 达到上限时先把当前行**裁剪到剩余额度并输出**，再停止并结束进程，
 *   因此已命中的行不会因截断而丢失内容；
 * - rg 退出码 1 = 无匹配（正常），2+ 视为错误并以 error 事件收尾。
 *
 * abortSignal 触发时 kill rg 进程并以 done 事件收尾（不视为错误）。
 * 返回值 aggregated：进程级错误时为 error 结果，否则为聚合 matches。
 */
export async function runRgSearchStreaming(input: RgSearchParams, onEvent: RgStreamOnEvent, abortSignal?: AbortSignal): Promise<{ error?: string }> {
	const rg = await resolveRgPath();
	const args = buildRgArgs(input);
	// info abort 后子进程脱离 spawn 生命周期，cwd 目录可能已被删除：错误静默为取消路径
	let proc: ChildProcessWithoutNullStreams;
	try {
		proc = spawn(rg, args, {
			cwd: input.directory,
			windowsHide: true,
			stdio: ['pipe', 'pipe', 'pipe'],
		});
	} catch {
		return { error: `rg failed to spawn: ${rg}` };
	}
	proc.stdin.end();

	let stderrText = '';
	proc.stderr.setEncoding('utf-8');
	proc.stderr.on('data', (chunk: string) => {
		stderrText += chunk;
		if (stderrText.length > 4000) {
			stderrText = stderrText.slice(-4000);
		}
	});

	// info 先挂退出监听再消费输出：stdout 读空时进程可能已 close，事后监听会永久挂起
	const exitPromise = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
		proc.on('close', (code, signal) => resolve({ code, signal }));
	});
	// info abort 竞态：信号可能在监听挂上前后触发，退出后检查一次保证进程必然回收
	let aborted = abortSignal?.aborted === true;
	abortSignal?.addEventListener('abort', () => {
		aborted = true;
		proc.kill();
	}, { once: true });

	// info maxResults 缺省不限（调用方按场景显式给上限）
	const effectiveMax = input.maxResults && input.maxResults > 0 ? input.maxResults : Number.POSITIVE_INFINITY;
	// 命中区间累计数（上下文行不计入）
	let hitCount = 0;
	let truncated = false;

	const rl = readline.createInterface({ input: proc.stdout, crlfDelay: Infinity });
	try {
		for await (const line of rl) {
			if (aborted) {
				break;
			}
			const parsed = safeJsonParse(line);
			if (!parsed || !isMatchEvent(parsed)) {
				continue;
			}
			const isContext = parsed.type === 'context';
			// info 上下文行整体输出，不参与额度计算
			const ranges = isContext ? [] : parsed.data.submatches.map((s) => ({ start: s.start, end: s.end }));
			let lineRanges = ranges;
			if (!isContext) {
				const remaining = effectiveMax - hitCount;
				if (remaining <= 0) {
					truncated = true;
					break;
				}
				// info 当前行超出剩余额度时裁剪区间（而非整行丢弃），保证已命中内容可见
				if (ranges.length > remaining) {
					lineRanges = ranges.slice(0, remaining);
					truncated = true;
				}
				hitCount += lineRanges.length;
			}
			// info 多行匹配（--multiline 正则跨行）：rg 的 lines.text 含多行，
			// info 结束行 = 起始行 + 换行符个数（结果列表据此显示 +N 标记）
			const rawLines = bytesOrTextToString(parsed.data.lines);
			const preview = rawLines.replace(/\r?\n$/, '');
			const spanLines = isContext ? 0 : (preview.match(/\n/g)?.length ?? 0);
			onEvent({
				type: 'match',
				match: {
					filePath: toAbsoluteFromDirectory(input.directory, bytesOrTextToString(parsed.data.path)),
					line: parsed.data.line_number,
					endLine: parsed.data.line_number + spanLines,
					preview,
					// info rg --json 的区间在 submatch 顶层（match 内仅 text）；上下文行无区间
					ranges: lineRanges,
					isContext: isContext || undefined,
				},
			});
			if (truncated) {
				break;
			}
		}
	} finally {
		rl.close();
		if (truncated || aborted) {
			// info 超限/取消后不再需要剩余输出，直接结束进程释放句柄
			proc.kill();
		}
	}

	const exit = await exitPromise;
	// info 取消路径：进程被 kill 属预期，以正常完成收尾（不作为错误上报）
	if (aborted) {
		onEvent({ type: 'done', truncated, total: hitCount });
		return {};
	}
	// info 被主动 kill（截断）时退出码非 0 属预期，不作为错误上报
	if (!truncated && exit.code !== null && exit.code !== 0 && exit.code !== 1) {
		const message = stderrText.trim() || `rg exited with code ${exit.code}`;
		onEvent({ type: 'error', message });
		return { error: message };
	}
	onEvent({ type: 'done', truncated, total: hitCount });
	return {};
}

/**
 * 运行一次 rg 内容搜索：spawn + readline 逐行解析 --json 事件（聚合版，基于流式实现）。
 */
export async function runRgSearch(input: RgSearchParams): Promise<RgSearchResult> {
	const matches: RgSearchMatch[] = [];
	const r = await runRgSearchStreaming(input, (event) => {
		if (event.type === 'match') {
			matches.push(event.match);
		}
	});
	if (r.error) {
		return { matches, truncated: false, error: r.error };
	}
	// info 截断标记从 done 事件回取：聚合循环内重建（流式回调只推 match）
	let truncated = false;
	const effectiveMax = input.maxResults && input.maxResults > 0 ? input.maxResults : Number.POSITIVE_INFINITY;
	if (matches.length > 0) {
		let count = 0;
		for (const m of matches) {
			if (m.isContext) {
				continue;
			}
			count += Math.max(1, m.ranges.length);
		}
		truncated = count >= effectiveMax;
	}
	return { matches, truncated };
}
