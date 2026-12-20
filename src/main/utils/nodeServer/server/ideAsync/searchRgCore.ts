/**
 * searchRgCore — ripgrep 搜索引擎共享层（agent searchInFilesRg 工具与渲染层
 * contentSearch RPC 共用）：rg 路径解析、参数构建、spawn 与 --json 事件解析。
 * 无 nodeServer 路由依赖，纯引擎能力。
 */

import { spawn } from 'child_process';
import * as readline from 'readline';
import path from 'node:path';
import { open as openFile } from 'node:fs/promises';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { resolveRgPath as resolvePackagedRgPath } from '@deepseek-ai/dsh-util-ripgrep';
import { aiLogger } from '../../../logger';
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
	/** 跟随符号链接目录（缺省不跟随；失效链接会导致 rg 以退出码 2 结束） */
	followSymlinks?: boolean;
	/** 匹配行上下文行数 */
	contextLines?: number;
	/** 命中前上下文行数（优先于 contextLines） */
	contextBefore?: number;
	/** 命中后上下文行数（优先于 contextLines） */
	contextAfter?: number;
	/** 单文件大小上限（字节，缺省 20MB） */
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
	/** 按文本搜索二进制文件（rg --text；显式命名二进制路径时启用） */
	textMode?: boolean;
	/** 最大命中条数（按行内命中区间计数；超过截断，缺省不限） */
	maxResults?: number;
	/** 每文件命中条数上限（按命中行计数，上下文行不计入；缺省不限） */
	maxCountPerFile?: number;
	/** 参与搜索的文件数硬上限（超过即截断并结束进程；缺省不限） */
	maxFilesScanned?: number;
}

/** rg 运行结果 */
export interface RgSearchResult {
	matches: RgSearchMatch[];
	truncated: boolean;
	/** 进程级错误（退出码异常/rg 缺失；code 1 = 无匹配属正常） */
	error?: string;
}

/** 单次 rg 调用的运行遥测（排查「搜索无返回/极慢」用；不含命中内容） */
export interface RgSearchRunStats {
	/** 实际使用的 rg 可执行文件路径 */
	rgPath: string;
	/** 实际 spawn 的参数（不含 query 明文之外的敏感信息） */
	args: string[];
	/** 进程退出码（未退出为 null） */
	exitCode: number | null;
	/** 终止信号（被 kill 时非空） */
	signal: NodeJS.Signals | null;
	/** spawn 到首个输出行的毫秒数（未收到输出为 -1） */
	firstLineMs: number;
	/** spawn 到进程结束的毫秒数（进程未结束为 -1） */
	elapsedMs: number;
	/** 已解析的 --json 事件行数 */
	linesRead: number;
	/** 已扫描文件数（rg --json 的 begin 事件计数） */
	filesScanned: number;
	/** 是否因文件数上限中止 */
	filesCapped: boolean;
	/** 已投递命中条数（含上下文行） */
	emitted: number;
	/** 命中区间总数（上下文行不计入） */
	hitCount: number;
	/** 是否因命中额度截断 */
	truncated: boolean;
	/** 是否被取消（含超时中止） */
	aborted: boolean;
	/** 进程级错误信息 */
	error?: string;
	/** 非致命告警（如跟随到失效链接/无权限路径）：不影响命中语义 */
	warnings?: string;
	/** stderr 尾部（仅错误时携带，最多 1000 字符） */
	stderrTail?: string;
}

/** 流式搜索返回：进程级错误 + 运行遥测 */
export interface RgStreamRunResult {
	/** 进程级错误（无错误时缺省） */
	error?: string;
	/** 本次运行遥测 */
	stats: RgSearchRunStats;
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

/** rg 可执行路径进程级 memo（成功解析后复用） */
let rgPathMemo: string | null = null;

/** 解析打包版 rg；解析失败时回退系统 PATH，保证单文件运行环境仍可搜索 */
export async function resolveRgPath(): Promise<string> {
	if (rgPathMemo) {
		return rgPathMemo;
	}
	try {
		// info 统一复用 DSH 的 Electron/asar 解包路径规则，避免维护第二份 rg.exe
		rgPathMemo = await resolvePackagedRgPath();
		return rgPathMemo;
	} catch {
		// info 打包资源异常时保留系统 rg 兜底，调用方仍可得到明确缺失错误
		return 'rg';
	}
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

	// info 符号链接目录跟随（缺省不跟随）：
	// info 跟随会走进失效链接（整次搜索退出码 2、误导上层把「无命中」当「搜索失败」），
	// info 也会跟随指向 node_modules 的 junction 造成重复全量扫描；确需检索软链目录须显式开启
	if (input.followSymlinks === true) {
		args.push('--follow');
	}

	// info 文件编码：utf8/空值不传（用 rg 默认），其余显式指定
	// info （不指定时非 UTF-8 文件被 rg 判为二进制跳过，直接搜不到）
	const encoding = (input.encoding ?? '').trim().toLowerCase();
	if (encoding && encoding !== 'utf8' && encoding !== 'utf-8') {
		args.push('--encoding', encoding);
	}

	// info 显式命名二进制文件时按文本搜索，避免「点名了却搜不到」的假阴性
	if (input.textMode === true) {
		args.push('--text');
	}

	// info 允许 $ 匹配 CRLF 行尾
	args.push('--crlf');

	// info 上下文行：前后可分别指定，未指定时回退到 contextLines
	const contextBefore = input.contextBefore ?? input.contextLines ?? 0;
	const contextAfter = input.contextAfter ?? input.contextLines ?? 0;
	if (contextBefore > 0) {
		args.push('--before-context', String(contextBefore));
	}
	if (contextAfter > 0) {
		args.push('--after-context', String(contextAfter));
	}

	// info 每文件命中上限：rg 在每个文件达到上限后停止该文件、继续扫描其它文件，
	// info 避免单个热点文件耗尽全局命中预算（上下文行不计入该上限）
	if (input.maxCountPerFile !== undefined && input.maxCountPerFile > 0) {
		args.push('--max-count', String(input.maxCountPerFile));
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

/** 判定 rg --json 事件是否为 begin（每开始检索一个文件产出一条，用于统计已扫描文件数） */
function isBeginEvent(value: unknown): value is { type: 'begin' } {
	if (!value || typeof value !== 'object') {
		return false;
	}
	return (value as { type?: unknown }).type === 'begin';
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
 * 返回值携带运行遥测（exitCode / 分阶段耗时 / 行数 / 命中数），供排查「无返回、极慢」。
 */
export async function runRgSearchStreaming(input: RgSearchParams, onEvent: RgStreamOnEvent, abortSignal?: AbortSignal): Promise<RgStreamRunResult> {
	const startedAt = Date.now();
	const rg = await resolveRgPath();
	const args = buildRgArgs(input);
	// 遥测累计器：失败路径同样回传，用于定位「搜索无返回/极慢」
	const stats: RgSearchRunStats = {
		rgPath: rg,
		args,
		exitCode: null,
		signal: null,
		firstLineMs: -1,
		elapsedMs: -1,
		linesRead: 0,
		filesScanned: 0,
		filesCapped: false,
		emitted: 0,
		hitCount: 0,
		truncated: false,
		aborted: false,
	};
	// info abort 后子进程脱离 spawn 生命周期，cwd 目录可能已被删除：错误静默为取消路径
	let proc: ChildProcessWithoutNullStreams;
	try {
		proc = spawn(rg, args, {
			cwd: input.directory,
			windowsHide: true,
			stdio: ['pipe', 'pipe', 'pipe'],
		});
	} catch (err) {
		const error = `rg failed to spawn: ${rg} (${describeSpawnFailure(err)})`;
		stats.error = error;
		logRgRunStats(stats);
		return { error, stats };
	}
	// info 进程未起时写 stdin 会触发 EPIPE：吞掉流错误，避免主进程未捕获异常中断工具调用
	proc.stdin.on('error', () => {
		// info stdin 写失败不影响结果，仅表示子进程已提前退出
	});
	try {
		proc.stdin.end();
	} catch {
		// info 子进程未就绪时 stdin 可能已销毁
	}

	let stderrText = '';
	proc.stderr.setEncoding('utf-8');
	proc.stderr.on('data', (chunk: string) => {
		stderrText += chunk;
		if (stderrText.length > 4000) {
			stderrText = stderrText.slice(-4000);
		}
	});

	// info 先挂退出监听再消费输出：stdout 读空时进程可能已 close，事后监听会永久挂起
	let spawnFailure: Error | null = null;
	let exitSettled = false;
	let settleExit: ((value: RgExitInfo) => void) | null = null;
	const exitPromise = new Promise<RgExitInfo>((resolve) => {
		settleExit = (value) => {
			if (exitSettled) {
				return;
			}
			exitSettled = true;
			resolve(value);
		};
	});
	proc.on('close', (code, signal) => settleExit?.({ code, signal }));
	// info spawn 级失败（ENOENT/EACCES 等）不保证触发 close：显式收敛，防工具调用永久挂起
	proc.on('error', (err) => {
		spawnFailure = err;
		settleExit?.({ code: null, signal: null });
	});
	// info abort 竞态：信号可能在监听挂上前后触发，退出后检查一次保证进程必然回收
	let aborted = abortSignal?.aborted === true;
	const onAbort = (): void => {
		aborted = true;
		proc.kill();
	};
	abortSignal?.addEventListener('abort', onAbort, { once: true });

	// info maxResults 缺省不限（调用方按场景显式给上限）
	const effectiveMax = input.maxResults && input.maxResults > 0 ? input.maxResults : Number.POSITIVE_INFINITY;
	// info 文件扫描上限缺省不限（0 表示不限）
	const effectiveMaxFiles = input.maxFilesScanned && input.maxFilesScanned > 0 ? input.maxFilesScanned : 0;
	// 命中区间累计数（上下文行不计入）
	let hitCount = 0;
	let truncated = false;

	const rl = readline.createInterface({ input: proc.stdout, crlfDelay: Infinity });
	// 消费循环异常标记：抛错时同样需要 kill 子进程，否则残留 rg 会阻塞在写管道上
	let loopFailed = false;
	try {
		for await (const line of rl) {
			// info 首个输出行耗时：区分「rg 未产出」与「rg 在扫但慢」
			if (stats.firstLineMs < 0) {
				stats.firstLineMs = Date.now() - startedAt;
			}
			stats.linesRead += 1;
			if (aborted) {
				break;
			}
			const parsed = safeJsonParse(line);
			if (!parsed) {
				continue;
			}
			// info rg --json 每检索一个文件产出一条 begin 事件：据此统计已扫描文件数并施加硬上限
			if (isBeginEvent(parsed)) {
				stats.filesScanned += 1;
				if (effectiveMaxFiles > 0 && stats.filesScanned > effectiveMaxFiles) {
					stats.filesCapped = true;
					truncated = true;
					break;
				}
				continue;
			}
			if (!isMatchEvent(parsed)) {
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
			stats.emitted += 1;
			if (truncated) {
				break;
			}
		}
	} catch (err) {
		loopFailed = true;
		throw err;
	} finally {
		rl.close();
		if (truncated || aborted || loopFailed) {
			// info 超限/取消/异常后不再需要剩余输出，直接结束进程释放句柄
			proc.kill();
		}
	}

	const exit = await exitPromise;
	// info abort 监听及时摘除：controller 可能跨根复用，避免监听累积
	abortSignal?.removeEventListener('abort', onAbort);
	// info 遥测收口：退出码与总耗时是判断「rg 未启动 / 被 kill / 扫完」的关键证据
	stats.exitCode = exit.code;
	stats.signal = exit.signal;
	stats.elapsedMs = Date.now() - startedAt;
	stats.aborted = aborted;
	stats.truncated = truncated;
	stats.hitCount = hitCount;
	// info 取消路径：进程被 kill 属预期，以正常完成收尾（不作为错误上报）
	if (aborted) {
		logRgRunStats(stats);
		onEvent({ type: 'done', truncated, total: hitCount });
		return { stats };
	}
	// info spawn 失败（rg 缺失/无执行权限）：显式回错，绝不静默空结果
	if (spawnFailure || (exit.code === null && exit.signal === null)) {
		const message = `rg failed to run: ${rg} (${spawnFailure ? describeSpawnFailure(spawnFailure) : 'process ended without exit code'})`;
		stats.error = message;
		stats.stderrTail = stderrText.trim().slice(-1000) || undefined;
		logRgRunStats(stats);
		onEvent({ type: 'error', message });
		return { error: message, stats };
	}
	// info 被主动 kill（截断）时退出码非 0 属预期，不作为错误上报
	if (!truncated && exit.code !== null && exit.code !== 0 && exit.code !== 1) {
		const message = stderrText.trim() || `rg exited with code ${exit.code}`;
		// info 路径级告警（失效链接/无权限）会让 rg 以 2 退出但不影响命中语义：
		// info 若当作错误上报，零命中会被误报为「搜索失败」，诱发模型反复换模式重试
		if (hasOnlyPathWarnings(stderrText)) {
			stats.warnings = message.slice(-1000);
			logRgRunStats(stats);
			onEvent({ type: 'done', truncated, total: hitCount });
			return { stats };
		}
		stats.error = message;
		stats.stderrTail = stderrText.trim().slice(-1000) || undefined;
		logRgRunStats(stats);
		onEvent({ type: 'error', message });
		return { error: message, stats };
	}
	logRgRunStats(stats);
	onEvent({ type: 'done', truncated, total: hitCount });
	return { stats };
}

/**
 * 二进制命中探测：以 `--binary --files-with-matches` 复跑同参数检索，
 * 只返回内容命中的二进制文件路径（最多 maxFiles 条）。
 * 目录扫描默认跳过二进制；该探测仅在主扫描零命中时用于给出提示。
 */
export async function probeBinaryMatches(
	input: RgSearchParams,
	abortSignal?: AbortSignal,
	maxFiles = 5,
): Promise<string[]> {
	const rg = await resolveRgPath();
	// info 复用主参数，剔除 JSON/上下文选项后改为仅列文件名
	const baseArgs = buildRgArgs(input);
	const contextFlags = new Set(['--before-context', '--after-context']);
	const probeArgs: string[] = [];
	for (let index = 0; index < baseArgs.length; index += 1) {
		const arg = baseArgs[index];
		if (arg === undefined) {
			continue;
		}
		if (arg === '--json') {
			continue;
		}
		if (contextFlags.has(arg)) {
			index += 1;
			continue;
		}
		if (arg === '--') {
			probeArgs.push('--binary', '--files-with-matches', '--no-messages', '--');
			continue;
		}
		probeArgs.push(arg);
	}
	return new Promise<string[]>((resolve) => {
		const matches: string[] = [];
		// info rg 对绝对搜索根输出绝对路径；统一投影为相对路径供提示展示
		const toRelative = (value: string): string => {
			const normalized = path.isAbsolute(value)
				? path.relative(input.directory, value)
				: value;
			return normalized.replace(/\\/g, '/');
		};
		let proc: ChildProcessWithoutNullStreams;
		try {
			proc = spawn(rg, probeArgs, { cwd: input.directory, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
		} catch {
			resolve(matches);
			return;
		}
		let buffer = '';
		// 前 8KB 含 NUL 才归入二进制命中，排除同名查询命中的文本文件
		const isBinaryFile = async (relative: string): Promise<boolean> => {
			let handle: Awaited<ReturnType<typeof openFile>> | undefined;
			try {
				handle = await openFile(path.resolve(input.directory, relative), 'r');
				const sample = Buffer.alloc(8 * 1024);
				const { bytesRead } = await handle.read(sample, 0, sample.byteLength, 0);
				return sample.subarray(0, bytesRead).includes(0);
			} catch {
				return false;
			} finally {
				await handle?.close().catch(() => undefined);
			}
		};
		const onAbort = (): void => {
			proc.kill();
			resolve([]);
		};
		if (abortSignal?.aborted) {
			onAbort();
			return;
		}
		abortSignal?.addEventListener('abort', onAbort, { once: true });
		proc.stdout.setEncoding('utf-8');
		proc.stdout.on('data', (chunk: string) => {
			buffer += chunk;
			const lines = buffer.split(/\r?\n/);
			buffer = lines.pop() ?? '';
			for (const line of lines) {
				const trimmed = line.trim();
				if (trimmed) {
					const rel = toRelative(trimmed);
					if (!matches.includes(rel)) {
						matches.push(rel);
					}
				}
			}
			if (matches.length >= maxFiles) {
				proc.kill();
			}
		});
		const settle = async (): Promise<void> => {
			abortSignal?.removeEventListener('abort', onAbort);
			const last = buffer.trim();
			if (last) {
				const rel = toRelative(last);
				if (!matches.includes(rel)) {
					matches.push(rel);
				}
			}
			const binary: string[] = [];
			for (const candidate of matches.slice(0, maxFiles)) {
				if (await isBinaryFile(candidate)) {
					binary.push(candidate);
				}
			}
			resolve(binary);
		};
		proc.on('close', () => void settle());
		proc.on('error', () => resolve([]));
	});
}

/** rg 进程退出信息 */
interface RgExitInfo {
	/** 退出码（未正常退出为 null） */
	code: number | null;
	/** 终止信号（被 kill 时非空） */
	signal: NodeJS.Signals | null;
}

/** 归一 spawn 失败原因（含 errno 码，便于区分缺失与权限问题） */
function describeSpawnFailure(err: unknown): string {
	if (err instanceof Error) {
		const code = (err as NodeJS.ErrnoException).code;
		return code ? `${code}: ${err.message}` : err.message;
	}
	return String(err);
}

/**
 * rg 路径级告警行判定（跟随失效链接 / 路径不可读 / 无权限）。
 * 这类告警会让 rg 以退出码 2 结束，但命中结果本身有效，不能等同于搜索失败。
 */
const RG_PATH_WARNING_LINE_RE =
	/os error (?:2|3|5|13|40)\b|no such file or directory|permission denied|access is denied|too many levels of symbolic links|系统找不到指定的文件|拒绝访问|符号链接/i;

/**
 * 判断 stderr 是否「只含路径级告警」：全部非空行都命中路径告警模式时返回 true。
 * 空 stderr 返回 false（交由调用方按未知错误处理）。
 */
export function hasOnlyPathWarnings(stderrText: string): boolean {
	const lines = stderrText
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter(Boolean);
	if (lines.length === 0) {
		return false;
	}
	return lines.every((line) => RG_PATH_WARNING_LINE_RE.test(line));
}

/** argv 遥测截断上限（防超长多目标命令污染日志） */
const RG_STATS_ARGV_MAX = 2000;

/** 打印一次 rg 运行遥测（单行，便于按 [rg-run] 检索） */
function logRgRunStats(stats: RgSearchRunStats): void {
	const argv = stats.args.join(' ');
	const flags = [
		`exit=${stats.exitCode === null ? '-' : stats.exitCode}`,
		`signal=${stats.signal ?? '-'}`,
		`firstLineMs=${stats.firstLineMs}`,
		`elapsedMs=${stats.elapsedMs}`,
		`lines=${stats.linesRead}`,
		`files=${stats.filesScanned}`,
		stats.filesCapped ? 'cappedByFiles' : '',
		`emitted=${stats.emitted}`,
		`hits=${stats.hitCount}`,
		stats.truncated ? 'truncated' : '',
		stats.aborted ? 'aborted' : '',
		stats.error ? `error=${stats.error}` : '',
		stats.warnings ? `warnings=${stats.warnings}` : '',
		stats.stderrTail ? `stderr=${stats.stderrTail}` : '',
	]
		.filter(Boolean)
		.join(' ');
	aiLogger.info(
		`[rg-run] bin=${stats.rgPath} ${flags} argv=${argv.length > RG_STATS_ARGV_MAX ? `${argv.slice(0, RG_STATS_ARGV_MAX)}…` : argv}`,
	);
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
