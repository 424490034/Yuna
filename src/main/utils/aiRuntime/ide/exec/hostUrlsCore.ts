/**
 * 宿主 shell 命令中的内部 URL 改写。
 *
 * 宿主 shell 不认识内部 scheme，因此命令交给它之前，把每个由会话以文件
 * 支撑的 URL 词替换为宿主路径，规则与内部 shell 对外部程序的处理一致：
 * 普通词、附着在选项上的 URL、重定向目标、变量赋值与 glob 末段都会改写；
 * heredoc 正文、自行解析 URL 的程序与未映射的 scheme 保持原样。
 */
import * as fs from 'node:fs/promises';
import { detectShellFamily, type TerminalShellFamily } from '../terminal/terminalCommandRunnerCore';
import {
	applyUrlShellReplacements,
	quoteUrlShellWord,
	tokenizeUrlShellCommand,
	type UrlShellTokenReplacement,
} from '../chat/ideUrlShellFs/urlShellTokenizer';

/** URL 到宿主路径的解析入口 */
export type UrlBacking = (url: string) => Promise<string | undefined>;

/** `scheme://` 根（盘符不算 scheme） */
const URL_ROOT = /^[A-Za-z][A-Za-z0-9+.-]+:\/\//;
/** heredoc 起始：<<WORD、<<-WORD，定界词可带引号 */
const HEREDOC = /(?<!<)<<(-?)[ \t]*(?:'([^'\n]+)'|"([^"\n]+)"|\\?([A-Za-z_][A-Za-z0-9_]*))/g;
/** glob 片段切分 */
const GLOB_RUN = /([*?[\]{}]+)/;
/** 自行解析内部 URL 的程序名（其余命令一律按宿主 shell 规则改写） */
const SELF_RESOLVING = new Set(['yuna', 'yuan-platform', 'omp']);

/**
 * 判断 URL 是否没有指向具体文件（裸根或后接空格文本）。
 * @param url 待判断 URL
 * @returns 无具体路径时 true
 */
function namesNothing(url: string): boolean {
	const rest = url.replace(URL_ROOT, '').replace(/^\/+/, '');
	return rest.replace(/\/+$/, '') === '' || /^\s/.test(rest);
}

/**
 * 定位词中 URL 的起点：词首、`--name=` 之后、短选项字母之后，
 * 再跳过表示「文件内容」的 `@`。
 * @param text 词文本（已去引号）
 * @returns URL 起点；词不含 URL 时 undefined
 */
function urlStart(text: string): number | undefined {
	if (URL_ROOT.test(text)) return 0;
	const eq = text.indexOf('=');
	let at = 0;
	if (eq >= 0 && !text.slice(0, eq).includes('://')) at = eq + 1;
	else if (/^-[A-Za-z]/.test(text)) at = 2;
	if (text[at] === '@') at++;
	return URL_ROOT.test(text.slice(at)) ? at : undefined;
}

/**
 * 判断命令词是否指向自行解析内部 URL 的程序。
 * @param word 命令词
 * @returns 自行解析时 true
 */
function isSelfResolving(word: string): boolean {
	const name = word.slice(Math.max(word.lastIndexOf('/'), word.lastIndexOf('\\')) + 1).toLowerCase();
	return SELF_RESOLVING.has(name) || SELF_RESOLVING.has(name.replace(/\.exe$/, ''));
}

/**
 * 给词加引号（仅在需要时）。
 * @param text 词文本
 * @param family shell 语法族
 * @returns 可交给 shell 的词
 */
function quoteWord(text: string, family: TerminalShellFamily): string {
	// info 空片段直接返回，避免在 glob 前后插入空引号
	if (text === '') return '';
	// info PowerShell 只认单引号转义，双引号会展开 $ 变量
	if (family === 'powershell') return `'${text.replaceAll("'", "''")}'`;
	return quoteUrlShellWord(text, family === 'cmd' ? 'cmd' : 'posix');
}

/**
 * 把前缀与宿主路径拼成一个 shell 词；未加引号的 URL 末段 glob 仍交给 shell 展开。
 * @param lead 词内 URL 之前的前缀
 * @param host URL 对应的宿主路径
 * @param url 原始 URL
 * @param family shell 语法族
 * @param live URL 是否以未加引号形式书写
 * @returns 改写后的词
 */
function spellWord(
	lead: string,
	host: string,
	url: string,
	family: TerminalShellFamily,
	live: boolean,
): string {
	const glob = live ? url.search(/[*?[\]{}]/) : -1;
	const pattern = glob < 0 ? '' : url.slice(url.lastIndexOf('/', glob) + 1);
	if (pattern === '' || !host.endsWith(pattern)) return quoteWord(lead + host, family);
	const spelled = pattern
		.split(GLOB_RUN)
		.map((part, index) => (index % 2 === 1 ? part : quoteWord(part, family)))
		.join('');
	return quoteWord(lead + host.slice(0, host.length - pattern.length), family) + spelled;
}

/** 命令改写器：缓存 URL 解析结果，逐行处理但跳过 heredoc 正文 */
class HostUrls {
	readonly #backing: UrlBacking;
	readonly #family: TerminalShellFamily;
	readonly #resolved = new Map<string, Promise<string | undefined>>();

	/**
	 * @param backing URL 解析入口
	 * @param family shell 语法族
	 */
	constructor(backing: UrlBacking, family: TerminalShellFamily) {
		this.#backing = backing;
		this.#family = family;
	}

	/**
	 * 改写整条命令。
	 * @param command 原始命令
	 * @returns 改写后的命令
	 */
	async command(command: string): Promise<string> {
		if (!command.includes('://')) return command;
		const out: string[] = [];
		const pending: { delimiter: string; tabs: boolean }[] = [];
		let code: string[] = [];
		const flush = async (): Promise<void> => {
			if (code.length === 0) return;
			out.push(await this.#code(code.join('\n')));
			code = [];
		};
		for (const line of command.split('\n')) {
			const open = pending[0];
			if (open) {
				out.push(line);
				const body = open.tabs ? line.replace(/^\t+/, '') : line;
				if (body === open.delimiter) pending.shift();
				continue;
			}
			code.push(line);
			for (const match of line.matchAll(HEREDOC)) {
				pending.push({ delimiter: match[2] ?? match[3] ?? match[4] ?? '', tabs: match[1] === '-' });
			}
			if (pending.length > 0) await flush();
		}
		await flush();
		return out.join('\n');
	}

	/**
	 * 改写不包含 heredoc 正文的代码文本。
	 * @param text 代码文本
	 * @returns 改写后的文本
	 */
	async #code(text: string): Promise<string> {
		if (!text.includes('://')) return text;
		let tokens: ReturnType<typeof tokenizeUrlShellCommand>;
		try {
			tokens = tokenizeUrlShellCommand(text);
		} catch {
			// info 引号未闭合等词法异常：保持原文，由宿主 shell 给出诊断
			return text;
		}
		const replacements: UrlShellTokenReplacement[] = [];
		// info 自行解析 URL 的程序在其命令段内保留 URL 原样
		let selfResolving = false;
		let sawUrl = false;
		for (const token of tokens) {
			if (token.kind === 'operator') {
				if (/[\n;&|()]/.test(token.raw)) {
					selfResolving = false;
					sawUrl = false;
				}
				continue;
			}
			if (token.kind !== 'word') continue;
			if (!token.value.includes('://')) {
				selfResolving ||= !sawUrl && isSelfResolving(token.value);
				continue;
			}
			sawUrl = true;
			if (selfResolving) continue;
			// info 运行期展开的词（$、反引号）文本不确定，保持原样
			if (/[$`]/.test(token.raw)) continue;
			const at = urlStart(token.value);
			if (at === undefined) continue;
			const url = token.value.slice(at);
			if (namesNothing(url)) continue;
			const host = await this.#host(url);
			if (host === undefined) continue;
			// info 词内带空白的 URL 视为消息文本，除非宿主确有该文件
			if (/\s/.test(url) && !(await fs.lstat(host).then(Boolean, () => false))) continue;
			replacements.push({
				start: token.start,
				end: token.end,
				text: spellWord(token.value.slice(0, at), host, url, this.#family, !token.quoted),
			});
		}
		return replacements.length > 0 ? applyUrlShellReplacements(text, replacements) : text;
	}

	/**
	 * 解析并缓存 URL 的宿主路径。
	 * @param url 待解析 URL
	 * @returns 宿主路径；无法解析时 undefined
	 */
	#host(url: string): Promise<string | undefined> {
		let host = this.#resolved.get(url);
		if (!host) {
			host = this.#backing(url).catch(() => undefined);
			this.#resolved.set(url, host);
		}
		return host;
	}
}

/**
 * 把命令中的内部 URL 改写为宿主路径。
 * @param command 原始命令
 * @param backing URL 解析入口
 * @param shell 宿主 shell 路径（用于选择引号族）
 * @returns 改写后的命令
 */
export function hostCommandUrls(command: string, backing: UrlBacking, shell?: string): Promise<string> {
	const family = shell !== undefined ? detectShellFamily(shell) : 'posix';
	return new HostUrls(backing, family).command(command);
}
