/**
 * lspFormatOptions — 编辑器格式化参数探测。
 *
 * 优先级：.editorconfig 链（indent_style / indent_size / tab_width，就近覆盖）> 文件内容既有缩进 > 默认两空格。
 * 仅解析与缩进相关的键，未支持的段落形态按不命中处理，保证任何工程下都不会因配置解析失败而中断格式化。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { detectIndentFromContent } from './lspIndentDetection';
import type { DetectedIndent } from './lspIndentDetection';

export { detectIndentFromContent } from './lspIndentDetection';
export type { DetectedIndent } from './lspIndentDetection';

/** 格式化参数（LSP FormattingOptions 子集；索引签名便于直接透传协议参数） */
export interface LspFormattingOptions {
	/** 缩进宽度 */
	tabSize: number;
	/** 是否使用空格缩进 */
	insertSpaces: boolean;
	/** 协议扩展键 */
	[key: string]: string | number | boolean | undefined;
}

/** 未命中任何缩进信号时的空格缩进宽度 */
const DEFAULT_SPACE_WIDTH = 2;

/** 制表符文件未给出显示宽度时的回退宽度 */
const DEFAULT_TAB_WIDTH = 4;

/** 默认格式化参数 */
const DEFAULT_OPTIONS: LspFormattingOptions = { tabSize: DEFAULT_SPACE_WIDTH, insertSpaces: true };

/** editorconfig 段落匹配结果 */
export interface EditorConfigMatch {
	/** 缩进风格 */
	indentStyle?: 'tab' | 'space';
	/** 缩进宽度 */
	indentSize?: number;
	/** 制表符显示宽度 */
	tabWidth?: number;
}

/** 格式化参数合并入参 */
export interface MergeFormattingInput {
	/** 最近的 editorconfig 命中结果 */
	config: EditorConfigMatch | null;
	/** 文件内容缩进侦测结果 */
	detected: DetectedIndent;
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
		if ((key === 'indent_size' || key === 'tab_width') && /^\d+$/.test(value)) {
			const size = Number(value);
			if (size > 0 && size <= 16) {
				// info 分别记录空格缩进宽度与制表符显示宽度
				if (key === 'indent_size') {
					match.indentSize = size;
				} else {
					match.tabWidth = size;
				}
			}
		}
	}
	return match;
}

/** 从文件向上查找并合并 .editorconfig（就近覆盖父级，root=true 终止） */
async function findEditorConfig(absPath: string): Promise<EditorConfigMatch | null> {
	/** 逐级累积的配置，越近的层级优先级越高 */
	let merged: EditorConfigMatch = {};
	/** 当前查找目录 */
	let dir = path.dirname(absPath);
	for (;;) {
		const candidate = path.join(dir, '.editorconfig');
		let text: string | null = null;
		try {
			text = await fs.readFile(candidate, 'utf8');
		} catch {
			// info 无该层配置：继续向上
		}
		if (text !== null) {
			const match = parseEditorConfig(text, path.relative(dir, absPath));
			// info 父级只补齐未定义项，已累积的近处配置保持优先
			merged = { ...match, ...merged };
			if (/^\s*root\s*=\s*true\s*$/im.test(text)) {
				break;
			}
		}
		const parent = path.dirname(dir);
		if (parent === dir) {
			break;
		}
		dir = parent;
	}
	const matched = merged.indentStyle !== undefined || merged.indentSize !== undefined || merged.tabWidth !== undefined;
	return matched ? merged : null;
}

/**
 * 合并格式化参数，优先级从高到低：editorconfig > 内容侦测 > 语言无关回退。
 *
 * 该规则对所有语言一致：显式配置优先；内容已有缩进时沿用其风格；两者都缺失时
 * 回退两空格，制表符风格回退显示宽度 4。语言自身的约定由对应服务器默认值处理，
 * 此处不按扩展名另设宽度，避免与服务器行为冲突。
 */
export function mergeFormattingOptions(input: MergeFormattingInput): LspFormattingOptions {
	/** 是否使用空格缩进：显式风格 > 内容侦测 > 默认空格 */
	const insertSpaces =
		input.config?.indentStyle === 'tab'
			? false
			: input.config?.indentStyle === 'space'
				? true
				: input.detected.insertSpaces ?? DEFAULT_OPTIONS.insertSpaces;
	/** 显式缩进宽度：空格风格取 indent_size，制表符风格优先取 tab_width */
	const configWidth = insertSpaces
		? input.config?.indentSize ?? input.config?.tabWidth
		: input.config?.tabWidth ?? input.config?.indentSize;
	/** 缩进显示宽度：显式配置 > 内容侦测 > 按风格回退 */
	const tabSize = configWidth ?? input.detected.tabSize ?? (insertSpaces ? DEFAULT_SPACE_WIDTH : DEFAULT_TAB_WIDTH);
	return { tabSize, insertSpaces };
}

/** 解析目标文件的格式化参数（editorconfig > 内容缩进 > 回退） */
export async function resolveFormattingOptions(absPath: string, content = ''): Promise<LspFormattingOptions> {
	const config = await findEditorConfig(absPath).catch(() => null);
	return mergeFormattingOptions({ config, detected: detectIndentFromContent(content) });
}
