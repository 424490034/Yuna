/**
 * explorerGlob — 资源管理器排除/自动定位排除的 glob 纯函数（主进程与渲染进程共用）。
 *
 * 支持 `*`（段内任意）、`?`（单字符）、`**`（跨段任意）、`{a,b}`（枚举）与 `!` 取反；
 * 不含 `/` 的模式按条目名匹配，含 `/` 的模式按工作区相对路径匹配。
 */

/** 自动定位默认排除目录（explorer.autoRevealExclude 默认值） */
export const DEFAULT_AUTO_REVEAL_EXCLUDE: readonly string[] = ['**/node_modules', '**/bower_components'];

/** 单条 glob 编译结果 */
type CompiledGlob = {
	/** 是否取反（`!` 前缀） */
	negated: boolean;
	/** 是否仅匹配目录（模式以 `/` 结尾） */
	directoryOnly: boolean;
	/** 是否按条目名匹配（模式不含 `/`） */
	basenameOnly: boolean;
	/** 编译后的正则 */
	regex: RegExp;
};

/** 正则元字符转义 */
function escapeRegExp(input: string): string {
	return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 将 glob 主体转为正则源串 */
function globToRegExpSource(glob: string): string {
	let out = '';
	for (let i = 0; i < glob.length; i += 1) {
		const ch = glob[i];
		if (ch === '*') {
			if (glob[i + 1] === '*') {
				if (glob[i + 2] === '/') {
					out += '(?:.*/)?';
					i += 2;
				} else {
					out += '.*';
					i += 1;
				}
			} else {
				out += '[^/]*';
			}
			continue;
		}
		if (ch === '?') {
			out += '[^/]';
			continue;
		}
		if (ch === '{') {
			const end = glob.indexOf('}', i + 1);
			if (end > i) {
				const parts = glob
					.slice(i + 1, end)
					.split(',')
					.map((part) => escapeRegExp(part.trim()))
					.filter(Boolean);
				out += parts.length > 0 ? `(?:${parts.join('|')})` : '';
				i = end;
				continue;
			}
		}
		out += escapeRegExp(ch);
	}
	return out;
}

/** 编译单条 glob（非法模式返回 null） */
function compileGlob(raw: string): CompiledGlob | null {
	let pattern = raw.trim();
	if (!pattern || pattern.startsWith('#')) {
		return null;
	}
	let negated = false;
	if (pattern.startsWith('!')) {
		negated = true;
		pattern = pattern.slice(1).trim();
	}
	pattern = pattern.replace(/\\/g, '/').replace(/^\.\//, '');
	let directoryOnly = false;
	if (pattern.endsWith('/')) {
		directoryOnly = true;
		pattern = pattern.replace(/\/+$/, '');
	}
	pattern = pattern.replace(/^\/+/, '');
	if (!pattern) {
		return null;
	}
	const basenameOnly = !pattern.includes('/');
	const source = globToRegExpSource(pattern);
	try {
		return { negated, directoryOnly, basenameOnly, regex: new RegExp(`^${source}$`, 'i') };
	} catch {
		return null;
	}
}

/** 取路径最后一段 */
function baseNameOf(relPath: string): string {
	const segs = relPath.split('/').filter(Boolean);
	return segs[segs.length - 1] ?? relPath;
}

/**
 * 按有序 glob 列表判断路径是否被排除（最后一条命中规则生效）。
 * @param relPath 工作区相对路径（正斜杠）
 * @param isDirectory 是否目录
 * @param patterns glob 列表（`!` 取反）
 */
export function isPathExcludedByGlobs(
	relPath: string,
	isDirectory: boolean,
	patterns: readonly string[],
): boolean {
	const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
	if (!normalized) {
		return false;
	}
	const baseName = baseNameOf(normalized);
	let excluded = false;
	for (const raw of patterns) {
		const rule = compileGlob(raw);
		if (!rule) {
			continue;
		}
		if (rule.directoryOnly && !isDirectory) {
			continue;
		}
		const target = rule.basenameOnly ? baseName : normalized;
		if (rule.regex.test(target)) {
			excluded = !rule.negated;
		}
	}
	return excluded;
}

/**
 * 路径自身或任一祖先目录命中排除规则（autoRevealExclude 语义）。
 * @param relPath 工作区相对路径
 * @param patterns glob 列表
 */
export function isPathOrAncestorExcluded(relPath: string, patterns: readonly string[]): boolean {
	if (patterns.length === 0) {
		return false;
	}
	const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
	if (!normalized) {
		return false;
	}
	const segs = normalized.split('/').filter(Boolean);
	for (let i = 1; i <= segs.length; i += 1) {
		const prefix = segs.slice(0, i).join('/');
		if (isPathExcludedByGlobs(prefix, i < segs.length, patterns)) {
			return true;
		}
	}
	return false;
}

/**
 * 解析设置文本为 glob 列表（每行一条，忽略空行与 `#` 注释）。
 * @param text 多行文本
 */
export function parseGlobList(text: string): string[] {
	return text
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line.length > 0 && !line.startsWith('#'));
}

/**
 * 将 glob 列表格式化为多行文本（设置面板回显）。
 * @param patterns glob 列表
 */
export function formatGlobList(patterns: readonly string[]): string {
	return patterns.join('\n');
}
