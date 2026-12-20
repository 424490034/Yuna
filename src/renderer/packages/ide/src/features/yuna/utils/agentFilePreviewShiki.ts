import type { BundledLanguage, BundledTheme, Highlighter } from 'shiki';
import { languageForPath as dshLanguageForPath } from '@deepseek-ai/dsh-util-code-language';
import type { AgentFilePreviewRow } from '../utils/agentFilePreviewDiff';
import type { EffectiveColorScheme } from '../utils/colorMode';
import { BoundedLruCache } from './agentRenderCache';

export const AGENT_FILE_PREVIEW_SHIKI_THEME_DARK = 'github-dark' as const;
export const AGENT_FILE_PREVIEW_SHIKI_THEME_LIGHT = 'github-light-default' as const;

/** 单文件预览逐行高亮的行数上限，超出部分降级为转义纯文本 */
export const AGENT_FILE_PREVIEW_SHIKI_MAX_LINES = 4_000;

/** 单行高亮字符上限，超长单行（压缩产物）不做高亮 */
export const AGENT_FILE_PREVIEW_SHIKI_MAX_LINE_CHARS = 4_000;

/** 行级高亮结果缓存容量（P1-23：有界缓存，避免重复行反复高亮） */
const AGENT_FILE_PREVIEW_SHIKI_LINE_CACHE_CAPACITY = 4_096;

type ShikiHighlighter = Highlighter;

function asBundledLang(lang: string): BundledLanguage {
	return lang as BundledLanguage;
}

/** 行级高亮 HTML 有界缓存，键包含主题与语言 */
const lineHtmlCache = new BoundedLruCache<string>(AGENT_FILE_PREVIEW_SHIKI_LINE_CACHE_CAPACITY);

const EXT_TO_LANG: Record<string, string> = {
	ts: 'typescript',
	tsx: 'tsx',
	mts: 'typescript',
	cts: 'typescript',
	js: 'javascript',
	jsx: 'javascript',
	mjs: 'javascript',
	cjs: 'javascript',
	json: 'json',
	jsonc: 'jsonc',
	md: 'markdown',
	mdx: 'mdx',
	css: 'css',
	scss: 'scss',
	sass: 'sass',
	less: 'less',
	html: 'html',
	htm: 'html',
	vue: 'vue',
	svelte: 'svelte',
	py: 'python',
	pyw: 'python',
	rs: 'rust',
	go: 'go',
	java: 'java',
	kt: 'kotlin',
	kts: 'kotlin',
	cpp: 'cpp',
	cc: 'cpp',
	cxx: 'cpp',
	h: 'cpp',
	hpp: 'cpp',
	c: 'c',
	cs: 'csharp',
	rb: 'ruby',
	php: 'php',
	swift: 'swift',
	sql: 'sql',
	yaml: 'yaml',
	yml: 'yaml',
	toml: 'toml',
	xml: 'xml',
	sh: 'bash',
	bash: 'bash',
	zsh: 'bash',
	ps1: 'powershell',
	dockerfile: 'dockerfile',
};

let highlighterPromise: Promise<ShikiHighlighter> | null = null;

export function resolveAgentFilePreviewShikiTheme(colorScheme: EffectiveColorScheme): BundledTheme {
	return colorScheme === 'light'
		? AGENT_FILE_PREVIEW_SHIKI_THEME_LIGHT
		: AGENT_FILE_PREVIEW_SHIKI_THEME_DARK;
}

export function agentFilePreviewPathToLang(filePath: string): string {
	const shared = dshLanguageForPath(filePath);
	if (shared === 'shellscript') {
		return 'bash';
	}
	if (shared) {
		return shared;
	}
	const seg = filePath.replace(/\\/g, '/').split('/').pop() ?? '';
	const i = seg.lastIndexOf('.');
	if (i < 0) {
		return 'plaintext';
	}
	const ext = seg.slice(i + 1).toLowerCase();
	return EXT_TO_LANG[ext] ?? 'plaintext';
}

/**
 * JavaScript 正则引擎，避免 Oniguruma WASM 在 Electron `file://` 等环境下的问题。
 */
export async function getAgentFilePreviewHighlighter(): Promise<ShikiHighlighter> {
	if (!highlighterPromise) {
		const { createHighlighter, createJavaScriptRegexEngine } = await import('shiki');
		highlighterPromise = createHighlighter({
			themes: [AGENT_FILE_PREVIEW_SHIKI_THEME_DARK, AGENT_FILE_PREVIEW_SHIKI_THEME_LIGHT],
			langs: ['plaintext'],
			engine: createJavaScriptRegexEngine(),
		});
	}
	return highlighterPromise;
}

export async function ensureAgentFilePreviewLang(lang: string): Promise<string> {
	const h = await getAgentFilePreviewHighlighter();
	if (h.getLoadedLanguages().includes(lang)) {
		return lang;
	}
	try {
		await h.loadLanguage(asBundledLang(lang));
		return lang;
	} catch {
		await h.loadLanguage('plaintext');
		return 'plaintext';
	}
}

/**
 * HTML 转义：所有进入 dangerouslySetInnerHTML 的动态文本必须先经过本函数或 shiki 输出，
 * 禁止将未转义的外部数据直接拼入 HTML
 */
export function escapeShikiHtml(s: string): string {
	return s
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

/** 生成行级高亮缓存键（语言 + 主题 + 原文） */
function lineCacheKey(lang: string, colorScheme: EffectiveColorScheme, lineText: string): string {
	return `${colorScheme}\u0000${lang}\u0000${lineText}`;
}

/**
 * 行内 HTML（各 span 带 style="color:…"），用 dangerouslySetInnerHTML 渲染，不依赖外层 CSS 传色。
 * 命中缓存时直接返回，避免同一行在滚动/重渲染时重复高亮。
 */
export function shikiLineToInlineHtml(
	h: ShikiHighlighter,
	lineText: string,
	lang: string,
	colorScheme: EffectiveColorScheme = 'dark'
): string {
	const key = lineCacheKey(lang, colorScheme, lineText);
	const cached = lineHtmlCache.get(key);
	if (cached !== undefined) {
		return cached;
	}
	const raw = lineText === '' ? ' ' : lineText;
	let html: string;
	try {
		html = h.codeToHtml(raw, {
			lang: asBundledLang(lang),
			theme: resolveAgentFilePreviewShikiTheme(colorScheme),
			structure: 'inline',
		});
	} catch {
		html = escapeShikiHtml(raw);
	}
	lineHtmlCache.set(key, html);
	return html;
}

/** 整段代码转 inline HTML：供 worker 与主线程回退共用，主题与逐行路径保持一致 */
export function shikiTextToInlineHtml(
	h: ShikiHighlighter,
	text: string,
	lang: string,
	colorScheme: EffectiveColorScheme = 'dark'
): string {
	const raw = text === '' ? ' ' : text;
	try {
		return h.codeToHtml(raw, {
			lang: asBundledLang(lang),
			theme: resolveAgentFilePreviewShikiTheme(colorScheme),
			structure: 'inline',
		});
	} catch {
		return escapeShikiHtml(raw);
	}
}

/**
 * 批量行高亮：超过行数上限的尾部降级为转义纯文本，保证返回数组与输入等长。
 */
export function computeAgentFilePreviewLineHtmls(
	h: ShikiHighlighter,
	lang: string,
	rows: AgentFilePreviewRow[],
	colorScheme: EffectiveColorScheme = 'dark'
): string[] {
	return rows.map((row, index) => {
		if (index >= AGENT_FILE_PREVIEW_SHIKI_MAX_LINES) {
			return escapeShikiHtml(row.text === '' ? ' ' : row.text);
		}
		return shikiLineToInlineHtml(h, row.text, lang, colorScheme);
	});
}

export type GitSidebarDiffLineRender =
	| { mode: 'raw'; className: string; html: string }
	| { mode: 'split'; className: string; prefix: string; bodyHtml: string };

/** Git 侧栏 unified diff 单行：元信息行整段转义；+/-/空格 行只对去掉首字符后的正文着色 */
export function buildGitSidebarDiffLineRender(
	h: ShikiHighlighter,
	lang: string,
	line: string,
	lineClassName: string,
	colorScheme: EffectiveColorScheme = 'dark'
): GitSidebarDiffLineRender {
	if (lineClassName.includes('is-meta')) {
		return { mode: 'raw', className: lineClassName, html: escapeShikiHtml(line || '\u00a0') };
	}
	if (line.length === 0) {
		return { mode: 'raw', className: lineClassName, html: '\u00a0' };
	}
	const prefix = line[0]!;
	const body = line.slice(1);
	// 超长单行不做语法高亮，直接转义，避免单行耗时拖慢整批渲染
	if (body.length > AGENT_FILE_PREVIEW_SHIKI_MAX_LINE_CHARS) {
		return { mode: 'split', className: lineClassName, prefix, bodyHtml: escapeShikiHtml(body || ' ') };
	}
	const bodyHtml = shikiLineToInlineHtml(h, body, lang, colorScheme);
	return { mode: 'split', className: lineClassName, prefix, bodyHtml };
}
