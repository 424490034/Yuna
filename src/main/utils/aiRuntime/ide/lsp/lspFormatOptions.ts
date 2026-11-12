/**
 * lspFormatOptions — 编辑器格式化参数探测。
 *
 * 优先级：最近一级 .editorconfig（indent_style / indent_size）> 文件内容既有缩进 > 默认两空格。
 * 仅解析与缩进相关的键，未支持的段落形态按不命中处理，保证任何工程下都不会因配置解析失败而中断格式化。
 */
import fs from 'node:fs/promises';
import path from 'node:path';

/** 格式化参数（LSP FormattingOptions 子集；索引签名便于直接透传协议参数） */
export interface LspFormattingOptions {
	/** 缩进宽度 */
	tabSize: number;
	/** 是否使用空格缩进 */
	insertSpaces: boolean;
	/** 协议扩展键 */
	[key: string]: string | number | boolean | undefined;
}

/** 默认格式化参数 */
const DEFAULT_OPTIONS: LspFormattingOptions = { tabSize: 2, insertSpaces: true };

/** editorconfig 段落匹配结果 */
interface EditorConfigMatch {
	/** 缩进风格 */
	indentStyle?: 'tab' | 'space';
	/** 缩进宽度 */
	indentSize?: number;
}

/** 正则元字符转义 */
function escapeRegex(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 段落通配转正则（支持 *、**、{a,b}；其余字符按字面量匹配） */
function patternToRegex(pattern: string): RegExp {
	let out = '';
	for (let index = 0; index < pattern.length; index += 1) {
		const char = pattern[index];
		if (char === '*') {
			// info 双星号跨目录，单星号仅限当前层级
			if (pattern[index + 1] === '*') {
				out += '.*';
				index += 1;
			} else {
				out += '[^/]*';
			}
			continue;
		}
		if (char === '{') {
			const end = pattern.indexOf('}', index);
			if (end !== -1) {
				const alternatives = pattern
					.slice(index + 1, end)
					.split(',')
					.map((part) => escapeRegex(part.trim()))
					.join('|');
				out += `(?:${alternatives})`;
				index = end;
				continue;
			}
		}
		out += escapeRegex(char);
	}
	return new RegExp(`^${out}$`);
}

/** 段落名通配匹配（无斜杠段落只匹配文件名；未命中返回 false） */
function matchesPattern(pattern: string, relPath: string): boolean {
	const normalized = relPath.replace(/\\/g, '/');
	const target = pattern.includes('/') ? normalized : normalized.slice(normalized.lastIndexOf('/') + 1);
	try {
		return patternToRegex(pattern).test(target);
	} catch {
		return false;
	}
}

/** 解析单份 editorconfig 文本中与目标文件相关的缩进配置 */
export function parseEditorConfig(text: string, relPath: string): EditorConfigMatch {
	const match: EditorConfigMatch = {};
	let active = false;
	for (const rawLine of text.split(/\r?\n/)) {
		const line = rawLine.trim();
		if (!line || line.startsWith('#') || line.startsWith(';')) {
			continue;
		}
		// info 段落声明：切换命中状态（多个命中段落按出现顺序累积覆盖）
		if (line.startsWith('[') && line.endsWith(']')) {
			active = matchesPattern(line.slice(1, -1).trim(), relPath);
			continue;
		}
		if (!active) {
			continue;
		}
		const separator = line.indexOf('=');
		if (separator <= 0) {
			continue;
		}
		const key = line.slice(0, separator).trim().toLowerCase();
		const value = line.slice(separator + 1).trim().toLowerCase();
		if (key === 'indent_style' && (value === 'tab' || value === 'space')) {
			match.indentStyle = value;
		}
		if (key === 'indent_size' && /^\d+$/.test(value)) {
			const size = Number(value);
			if (size > 0 && size <= 16) {
				match.indentSize = size;
			}
		}
	}
	return match;
}

/** 从文件向上查找并合并 .editorconfig（root=true 终止；返回距离最近一级的命中） */
async function findEditorConfig(absPath: string): Promise<EditorConfigMatch | null> {
	let dir = path.dirname(absPath);
	for (;;) {
		const candidate = path.join(dir, '.editorconfig');
		try {
			const text = await fs.readFile(candidate, 'utf8');
			const relPath = path.relative(dir, absPath);
			const match = parseEditorConfig(text, relPath);
			if (match.indentStyle !== undefined || match.indentSize !== undefined) {
				return match;
			}
			if (/^\s*root\s*=\s*true\s*$/im.test(text)) {
				return null;
			}
		} catch {
			// info 无该层配置：继续向上
		}
		const parent = path.dirname(dir);
		if (parent === dir) {
			return null;
		}
		dir = parent;
	}
}

/** 从内容探测缩进（首个缩进行；制表符优先判为 tab） */
export function detectIndentFromContent(content: string): LspFormattingOptions | null {
	const lines = content.split(/\r?\n/);
	let spaceWidth = 0;
	for (const line of lines) {
		if (!line.trim()) {
			continue;
		}
		const indent = /^[ \t]+/.exec(line)?.[0] ?? '';
		if (!indent) {
			continue;
		}
		if (indent.includes('\t')) {
			return { tabSize: 4, insertSpaces: false };
		}
		if (spaceWidth === 0) {
			spaceWidth = indent.length;
		}
		// info 取多行缩进的最小公约数，避免首行续行宽度误导整档设置
		spaceWidth = Math.min(spaceWidth, indent.length);
	}
	if (spaceWidth > 0 && spaceWidth <= 16) {
		return { tabSize: spaceWidth, insertSpaces: true };
	}
	return null;
}

/** 解析目标文件的格式化参数（editorconfig > 内容缩进 > 默认） */
export async function resolveFormattingOptions(
	absPath: string,
	content?: string
): Promise<LspFormattingOptions> {
	const config = await findEditorConfig(absPath).catch(() => null);
	const detected = content ? detectIndentFromContent(content) : null;
	const insertSpaces =
		config?.indentStyle === 'tab' ? false : config?.indentStyle === 'space' ? true : detected?.insertSpaces ?? true;
	const tabSize =
		config?.indentSize ?? (config?.indentStyle === 'tab' ? detected?.tabSize ?? 4 : detected?.tabSize) ?? DEFAULT_OPTIONS.tabSize;
	return { tabSize, insertSpaces };
}
