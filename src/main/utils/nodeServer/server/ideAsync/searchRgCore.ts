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

/** rg 子匹配范围 */
export interface RgMatchRange {
	start: number;
	end: number;
}

/** 单条搜索匹配（文件路径为绝对路径） */
export interface RgSearchMatch {
	/** 匹配文件绝对路径 */
	filePath: string;
	/** 1-based 行号 */
	line: number;
	/** 匹配行内容（去尾换行） */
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
	/** 排除 glob 规则 */
	exclude?: string[];
	/** 包含隐藏文件 */
	includeHidden?: boolean;
	/** 遵循 .gitignore/.ignore */
	respectGitIgnore?: boolean;
	/** 匹配行上下文行数 */
	contextLines?: number;
	/** 最大匹配条数（超过截断并 kill 进程） */
	maxResults?: number;
}

/** rg 运行结果 */
export interface RgSearchResult {
	matches: RgSearchMatch[];
	truncated: boolean;
	/** 进程级错误（退出码异常/rg 缺失；code 1 = 无匹配属正常） */
	error?: string;
}

/** 解析 rg 可执行文件路径：优先 BinaryManager 管理的打包 rg，回退系统 rg */
export async function resolveRgPath(): Promise<string> {
	const rgPath = getBinaryPath('rg');
	if (rgPath) {
		return rgPath;
	}
	return 'rg';
}

/** 构建 rg 命令行参数（数组式 spawn，不经 shell；query/目录作位置参数） */
export function buildRgArgs(input: RgSearchParams): string[] {
	const args: string[] = [];
	args.push('--json');
	args.push('--with-filename');
	args.push('--line-number');
	args.push('--no-messages');
	if (!input.matchCase) {
		args.push('--ignore-case');
	}
	if (input.wholeWord) {
		args.push('--word-regexp');
	}
	if (!input.isRegex) {
		args.push('--fixed-strings');
	}
	if (input.includeHidden) {
		args.push('--hidden');
	}
	if (!input.respectGitIgnore) {
		args.push('--no-ignore');
		args.push('--no-ignore-parent');
		args.push('--no-ignore-vcs');
	}
	if ((input.contextLines ?? 0) > 0) {
		args.push('--context');
		args.push(String(input.contextLines));
	}
	if (Array.isArray(input.include) && input.include.length > 0) {
		for (const pattern of input.include) {
			args.push('--glob');
			args.push(pattern);
		}
	}
	if (Array.isArray(input.exclude) && input.exclude.length > 0) {
		for (const pattern of input.exclude) {
			args.push('--glob');
			args.push(`!${pattern}`);
		}
	}
	args.push(input.query);
	args.push(input.directory);
	return args;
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
): value is { type: 'match' | 'context'; data: { path: { text: string }; line_number: number; lines: { text: string }; submatches: { match: { text?: string }; start: number; end: number }[] } } {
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
 * 运行一次 rg 内容搜索：spawn + readline 逐行解析 --json 事件，
 * 达到 maxResults 即 kill（truncated=true）。rg 退出码 1 = 无匹配（正常）。
 */
export async function runRgSearch(input: RgSearchParams): Promise<RgSearchResult> {
	const rg = await resolveRgPath();
	const args = buildRgArgs({ ...input, maxResults: input.maxResults ?? 200 });
	const proc: ChildProcessWithoutNullStreams = spawn(rg, args, {
		cwd: input.directory,
		windowsHide: true,
		stdio: ['pipe', 'pipe', 'pipe'],
	});
	proc.stdin.end();

	const matches: RgSearchMatch[] = [];
	let truncated = false;
	let stderrText = '';
	proc.stderr.setEncoding('utf-8');
	proc.stderr.on('data', (chunk: string) => {
		stderrText += chunk;
		if (stderrText.length > 4000) {
			stderrText = stderrText.slice(-4000);
		}
	});

	const rl = readline.createInterface({ input: proc.stdout, crlfDelay: Infinity });
	const effectiveMax = input.maxResults ?? 200;
	// 命中行计数（上下文行不计入 maxResults）
	let matchCount = 0;
	for await (const line of rl) {
		if (matchCount >= effectiveMax) {
			truncated = true;
			rl.close();
			proc.kill();
			break;
		}
		const parsed = safeJsonParse(line);
		if (!parsed || !isMatchEvent(parsed)) {
			continue;
		}
		const isContext = parsed.type === 'context';
		if (!isContext) {
			matchCount += 1;
		}
		matches.push({
			filePath: toAbsoluteFromDirectory(input.directory, parsed.data.path.text),
			line: parsed.data.line_number,
			preview: parsed.data.lines.text.replace(/\r?\n$/, ''),
			// info rg --json 的区间在 submatch 顶层（match 内仅 text）；上下文行无区间
			ranges: isContext ? [] : parsed.data.submatches.map((s) => ({ start: s.start, end: s.end })),
			isContext: isContext || undefined,
		});
	}

	const exit = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
		proc.on('close', (code, signal) => resolve({ code, signal }));
	});
	if (exit.code !== null && exit.code !== 0 && exit.code !== 1) {
		return { matches, truncated, error: stderrText.trim() || `rg exited with code ${exit.code}` };
	}
	return { matches, truncated };
}
