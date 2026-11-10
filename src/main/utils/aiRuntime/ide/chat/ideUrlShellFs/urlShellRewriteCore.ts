/**
 * 命令改写核心：按 token 区间把 scheme:// 操作数改写为宿主路径。
 *
 * 会话侧提供四类操作数解析（普通操作数 / 重定向读目标 / 重定向写目标 /
 * cd 目标），本模块只负责词法行走、位置判定与区间拼装，不做任何路由决策。
 */
import type { PreparedReplySink } from './types';
import {
	applyUrlShellReplacements,
	quoteUrlShellWord,
	tokenizeUrlShellCommand,
	type UrlShellRedirectMode,
	type UrlShellTokenReplacement,
} from './urlShellTokenizer';
/** `--opt=URL` / `-o=URL` 词形态（`=` 之后整段是值；值可为 URL） */
const OPTION_URL_VALUE_RE = /^(-{1,2}[A-Za-z0-9][\w-]*)=([\s\S]+)$/;

/**
 * 解析 `--opt=URL` 词：值部分为可改写的内部 URL 时返回选项前缀与值 URL。
 * 与整词 URL 改写并列的第二形态：`--name=` 的值部分按普通操作数解析。
 * @param value word 的去引号值
 * @param isUrlTarget 内部 URL 可改写判定
 * @returns 命中返回前缀与值 URL；否则 null
 */
function matchUrlShellOptionValue(
	value: string,
	isUrlTarget: (value: string) => boolean,
): { prefix: string; url: string } | null {
	const match = OPTION_URL_VALUE_RE.exec(value);
	if (!match || !isUrlTarget(match[2])) return null;
	return { prefix: match[1], url: match[2] };
}

/** 改写依赖（会话侧以闭包注入，保持本模块纯词法） */
export interface UrlShellRewriteDeps {
	/** shell 字符串族（引号策略） */
	readonly shellFamily: 'posix' | 'cmd';
	/** 内部 URL 可改写判定：不可路由或传输类 scheme 原样留给真实命令 */
	isUrlTarget(value: string): boolean;
	/** 创建本次改写专用的临时根目录（惰性，无物化零成本） */
	createTempDir(): Promise<string>;
	/**
	 * 普通读操作数解析：返回改写目标路径列表（含 glob 展开结果）。
	 * @param url scheme:// 目标
	 * @param quoted 目标原文是否带引号（带引号不展开 glob）
	 */
	resolveOperands(url: string, quoted: boolean): Promise<string[]>;
	/**
	 * 重定向读目标（`<`）解析：单路径。
	 * @param url scheme:// 目标
	 */
	resolveInputTarget(url: string): Promise<string>;
	/**
	 * 重定向写目标（`>` / `>>`）解析：回复槽临时文件或宿主写路径。
	 * @param url scheme:// 目标
	 * @param sinks 回复槽登记清单（reply 档追加）
	 * @param getTempDir 惰性取本次改写的临时根目录
	 */
	resolveWriteTarget(
		url: string,
		sinks: PreparedReplySink[],
		getTempDir: () => Promise<string>,
	): Promise<string>;
	/**
	 * cd 目标解析：目录形态单路径。
	 * @param url scheme:// 目标
	 * @param quoted 目标原文是否带引号
	 */
	resolveCdTarget(url: string, quoted: boolean): Promise<string>;
}

/** 改写产出（改写后的命令 + 回复槽清单） */
export interface UrlShellRewriteResult {
	/** 改写后的命令文本 */
	command: string;
	/** 是否发生改写 */
	rewritten: boolean;
	/** out:// 回复槽清单 */
	replySinks: PreparedReplySink[];
	/** 本次改写创建的临时根目录（未创建时 null；finalize 清理） */
	tempDir: string | null;
}

/**
 * 把命令中的 scheme:// 操作数改写为宿主路径。
 *
 * 位置判定：重定向操作符后的词是读/写目标；段首 `cd` 后的词是目录目标；
 * 其余 URL 词是普通操作数。除整词 URL 外，普通操作数位的 `--name=URL`
 * 值部分同样按普通操作数解析改写。重定向目标不做 glob（POSIX 语义），
 * 引号包裹的操作数也不展开 glob。无 URL 时原文逐字返回。
 * @param deps 会话侧注入的解析依赖
 * @param command 原始命令文本
 * @returns 改写产出
 */
export async function rewriteUrlShellCommand(
	deps: UrlShellRewriteDeps,
	command: string,
): Promise<UrlShellRewriteResult> {
	const tokens = tokenizeUrlShellCommand(command);
	const replacements: UrlShellTokenReplacement[] = [];
	const replySinks: PreparedReplySink[] = [];
	// info 本次改写的临时根目录（惰性创建：无物化零成本）
	let tempDir: string | null = null;
	const getTempDir = async (): Promise<string> => {
		if (tempDir === null) {
			tempDir = await deps.createTempDir();
		}
		return tempDir;
	};
	// info 当前重定向方向；null 表示不在重定向目标位
	let redirect: UrlShellRedirectMode | null = null;
	// info 当前词是否处于词法段首（cd 判定）
	let segmentStart = true;
	// info 下一个词是否是 cd 的目录目标
	let cdTarget = false;

	for (const token of tokens) {
		// info 操作符：重置重定向与段首状态
		if (token.kind === 'operator') {
			redirect = null;
			segmentStart = true;
			cdTarget = false;
			continue;
		}
		// info 重定向操作符：绑定下一个词
		if (token.kind === 'redirect') {
			redirect = token.mode ?? 'out';
			segmentStart = false;
			cdTarget = false;
			continue;
		}
		// info 普通词：先做位置判定再处理 URL
		const asCdTarget = cdTarget;
		const isCdWord = segmentStart && !token.quoted && token.value.toLowerCase() === 'cd';
		cdTarget = false;
		segmentStart = false;
		if (isCdWord) {
			cdTarget = true;
			continue;
		}
		// info 整词非内部 URL：尝试 --opt=URL 值形态（仅普通操作数位，重定向/cd 位不识别）
		if (!deps.isUrlTarget(token.value)) {
			const option =
				redirect === null && !asCdTarget ? matchUrlShellOptionValue(token.value, deps.isUrlTarget) : null;
			if (!option) continue;
			const optionPaths = await deps.resolveOperands(option.url, token.quoted);
			const optionText = optionPaths.map((item) => quoteUrlShellWord(item, deps.shellFamily)).join(' ');
			if (optionText !== option.url) {
				replacements.push({ start: token.start, end: token.end, text: `${option.prefix}=${optionText}` });
			}
			redirect = null;
			continue;
		}
		const replacement = await resolvePosition({
			deps,
			url: token.value,
			quoted: token.quoted,
			redirect,
			asCdTarget,
			sinks: replySinks,
			getTempDir,
		});
		// info 改写结果与原文一致时不做区间替换（保留原拼写）
		if (replacement !== token.raw) {
			replacements.push({ start: token.start, end: token.end, text: replacement });
		}
		redirect = null;
	}
	const rewritten = applyUrlShellReplacements(command, replacements);
	return { command: rewritten, rewritten: replacements.length > 0, replySinks, tempDir };
}

/** 位置判定入参 */
interface ResolvePositionInput {
	/** 解析依赖 */
	deps: UrlShellRewriteDeps;
	/** scheme:// 目标 */
	url: string;
	/** 是否带引号 */
	quoted: boolean;
	/** 当前重定向方向 */
	redirect: UrlShellRedirectMode | null;
	/** 是否 cd 目录目标 */
	asCdTarget: boolean;
	/** 回复槽清单 */
	sinks: PreparedReplySink[];
	/** 惰性临时目录 */
	getTempDir: () => Promise<string>;
}

/**
 * 按操作数位置分派解析并输出带引号的替换文本。
 * @param input 位置判定入参
 * @returns 可直接嵌入命令行的替换文本
 */
async function resolvePosition(input: ResolvePositionInput): Promise<string> {
	const { deps, url, quoted, redirect, asCdTarget, sinks, getTempDir } = input;
	// info 重定向写目标（> / >>）：回复槽或宿主写路径
	if (redirect === 'out' || redirect === 'append') {
		const target = await deps.resolveWriteTarget(url, sinks, getTempDir);
		return quoteUrlShellWord(target, deps.shellFamily);
	}
	// info 重定向读目标（<）：单路径不展开
	if (redirect === 'in') {
		const target = await deps.resolveInputTarget(url);
		return quoteUrlShellWord(target, deps.shellFamily);
	}
	// info cd 目录目标：目录形态单路径
	if (asCdTarget) {
		const target = await deps.resolveCdTarget(url, quoted);
		return quoteUrlShellWord(target, deps.shellFamily);
	}
	// info 普通操作数：可能展开为多个路径（glob）
	const paths = await deps.resolveOperands(url, quoted);
	return paths.map((item) => quoteUrlShellWord(item, deps.shellFamily)).join(' ');
}
