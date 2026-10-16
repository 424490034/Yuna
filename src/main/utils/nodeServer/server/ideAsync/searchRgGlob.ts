/**
 * searchRgGlob — 搜索 glob 规则到 ripgrep -g 参数的转换层（纯函数，无 IO）。
 *
 * 关键语义（决定「文件搜不到」的核心）：
 * - ripgrep 的单星不跨越路径分隔符，用户填 `*.ts` 只能命中根目录文件；
 *   故非递归通配开头的项统一按斜杠逐级展开并补递归前缀后再传给 ripgrep。
 * - 包含项上的 `!x` 前缀表示排除，需从包含集合剥离到排除集合。
 * - 全部项锚定（前导斜杠表示相对搜索根），避免只命中根目录同名项。
 */

/** 路径分隔符统一为 `/`（glob 语法只认正斜杠） */
export function normalizeSlashes(pattern: string): string {
	return pattern.replace(/\\/g, '/');
}

/** 按分隔符切分 glob，跳过 {} 与 [] 内部的分隔符 */
export function splitGlobAware(pattern: string, splitChar: string): string[] {
	if (!pattern) {
		return [];
	}

	const segments: string[] = [];

	let inBraces = false;
	let inBrackets = false;

	let curVal = '';
	for (const char of pattern) {
		switch (char) {
			case splitChar:
				if (!inBraces && !inBrackets) {
					segments.push(curVal);
					curVal = '';
					continue;
				}
				break;
			case '{':
				inBraces = true;
				break;
			case '}':
				inBraces = false;
				break;
			case '[':
				inBrackets = true;
				break;
			case ']':
				inBrackets = false;
				break;
		}

		curVal += char;
	}

	if (curVal) {
		segments.push(curVal);
	}

	return segments;
}

/**
 * 提取首个未转义的花括号分组（转义的 \{ \} 视为字面量）。
 * 返回 { fixedStart, strInBraces, fixedEnd }；fixedStart/fixedEnd 为 undefined 表示无有效分组。
 */
function splitBraceGroup(pattern: string): { fixedStart?: string; strInBraces: string; fixedEnd?: string } {
	let inBraces = false;
	let escaped = false;
	let fixedStart = '';
	let strInBraces = '';
	for (let i = 0; i < pattern.length; i++) {
		const char = pattern[i];
		switch (char) {
			case '\\':
				if (escaped) {
					// info 双反斜杠原样保留，交由后续 glob 处理层消费
					if (inBraces) {
						strInBraces += '\\' + char;
					} else {
						fixedStart += '\\' + char;
					}
					escaped = false;
				} else {
					escaped = true;
				}
				break;
			case '{':
				if (escaped) {
					// info 转义花括号按字面量处理，去掉转义反斜杠
					if (inBraces) {
						strInBraces += char;
					} else {
						fixedStart += char;
					}
					escaped = false;
				} else if (inBraces) {
					// info 嵌套花括号不被引擎支持，连同剩余部分整体返回不再拆分
					return { strInBraces: fixedStart + '{' + strInBraces + '{' + pattern.substring(i + 1) };
				} else {
					inBraces = true;
				}
				break;
			case '}':
				if (escaped) {
					if (inBraces) {
						strInBraces += char;
					} else {
						fixedStart += char;
					}
					escaped = false;
				} else if (inBraces) {
					return { fixedStart, strInBraces, fixedEnd: pattern.substring(i + 1) };
				} else {
					fixedStart += char;
				}
				break;
			default:
				if (inBraces) {
					strInBraces += (escaped ? '\\' : '') + char;
				} else {
					fixedStart += (escaped ? '\\' : '') + char;
				}
				escaped = false;
				break;
		}
	}

	return { strInBraces: fixedStart + (inBraces ? '{' + strInBraces : '') };
}

/** 花括号展开：`*.{ts,tsx}` → `['*.ts','*.tsx']`（仅支持单层分组） */
export function performBraceExpansion(pattern: string): string[] {
	const { fixedStart, strInBraces, fixedEnd } = splitBraceGroup(pattern);
	if (fixedStart === undefined || fixedEnd === undefined) {
		return [strInBraces];
	}

	let arr = splitGlobAware(strInBraces, ',');
	if (!arr.length) {
		arr = [''];
	}

	const ends = performBraceExpansion(fixedEnd);

	return arr.flatMap((elem) => {
		const start = (fixedStart ?? '') + elem;
		return ends.map((end) => start + end);
	});
}

/** 逐级展开 glob 分量：`foo/*bar/x` → `['foo','foo/*bar','foo/*bar/x']` */
export function spreadGlobComponents(globComponent: string): string[] {
	const expanded = performBraceExpansion(globComponent);
	return expanded.flatMap((globArg) => {
		const components = splitGlobAware(globArg, '/');
		return components.map((_, i) => components.slice(0, i + 1).join('/'));
	});
}

/** 锚定到搜索根：已以递归通配或斜杠开头的保持原样，其余补前导斜杠 */
export function anchorGlob(glob: string): string {
	return glob.startsWith('**') || glob.startsWith('/') ? glob : `/${glob}`;
}

// info 无递归通配开头的用户 glob 补齐跨目录语义：*.ts → 递归匹配任意层级
// info （ripgrep 不支持嵌套花括号，故先做重复递归前缀收敛）
export function expandGlobalGlob(pattern: string): string[] {
	const patterns = [`**/${pattern}`, `**/${pattern}/**`];
	return patterns.map((p) => p.replace(/\*\*\/\*\*/g, '**'));
}

/** 归一：去首尾空白、正斜杠、去 `./` 前缀、去尾部斜杠 */
export function normalizeGlobPattern(pattern: string): string {
	return normalizeSlashes(pattern).trim().replace(/^\.\//, '').replace(/\/+$/g, '');
}

/** 去掉用户排除项上的 `!` 前缀（ripgrep 侧由调用方统一补） */
export function stripExcludeMarker(pattern: string): string {
	const cleaned = normalizeGlobPattern(pattern);
	return cleaned.startsWith('!') ? cleaned.slice(1) : cleaned;
}

/**
 * 单条用户 glob 归一为 ripgrep 可用的 glob 列表：
 * - 归一斜杠、去当前目录前缀与尾斜杠；
 * - 点开头的扩展名补星号前缀（.ts → 星号.ts）；
 * - 非递归通配开头的项补齐跨目录语义（src → 递归 src 及其内容），
 *   否则 ripgrep 的单星不跨斜杠，只能命中根目录同名项；
 * - 花括号展开为多个平铺 glob。
 */
export function expandUserGlob(pattern: string): string[] {
	const cleaned = normalizeGlobPattern(pattern);
	if (!cleaned) {
		return [];
	}
	const withStar = cleaned.startsWith('.') ? `*${cleaned}` : cleaned;
	const spread = withStar.startsWith('**') ? [withStar] : spreadGlobComponents(withStar);
	return spread.flatMap((globArg) => (globArg.startsWith('**') ? [globArg] : expandGlobalGlob(globArg)));
}

/**
 * 构建 ripgrep `-g` 参数序列（保证用户输入的 glob 语义与搜索框一致）：
 * - 包含项：归一 + 跨目录展开后作为白名单（ripgrep 遇正向 -g 即只保留命中文件）；
 * - 排除项：同样归一展开后加 `!` 前缀；
 * - 包含项中的 `!` 前缀视为排除（与编辑器搜索框语义一致）。
 */
export function buildRgGlobArgs(input: { include?: string[]; exclude?: string[]; pathGlobs?: string[] }): string[] {
	const args: string[] = [];

	// info 包含项中 `!` 前缀表示排除，剥离后并入排除集合
	const includeRaw: string[] = [];
	const excludeRaw: string[] = [];
	for (const pattern of input.exclude ?? []) {
		const cleaned = stripExcludeMarker(pattern);
		if (cleaned) {
			excludeRaw.push(cleaned);
		}
	}
	for (const raw of input.include ?? []) {
		const cleaned = normalizeGlobPattern(raw);
		if (!cleaned) {
			continue;
		}
		if (cleaned.startsWith('!')) {
			const body = cleaned.slice(1);
			if (body) {
				excludeRaw.push(body);
			}
			continue;
		}
		includeRaw.push(cleaned);
	}

	const seen = new Set<string>();
	// info 精确位置 glob（path 目录/文件目标）：仅锚定到搜索根，不做搜索框前缀展开
	// info （否则 `src/utils/tools.ts` 会被逐级展开出 `**/src/**`，把单文件目标放大为整棵 src）
	for (const pattern of input.pathGlobs ?? []) {
		const cleaned = normalizeGlobPattern(pattern);
		if (!cleaned) {
			continue;
		}
		const anchored = anchorGlob(cleaned);
		if (seen.has(anchored)) {
			continue;
		}
		seen.add(anchored);
		args.push('-g', anchored);
	}
	for (const pattern of includeRaw) {
		for (const globArg of expandUserGlob(pattern)) {
			for (const expanded of performBraceExpansion(globArg)) {
				const anchored = anchorGlob(expanded);
				if (seen.has(anchored)) {
					continue;
				}
				seen.add(anchored);
				args.push('-g', anchored);
			}
		}
	}

	for (const pattern of excludeRaw) {
		for (const globArg of expandUserGlob(pattern)) {
			for (const expanded of performBraceExpansion(globArg)) {
				const anchored = `!${anchorGlob(expanded)}`;
				// info 排除项同样去重：默认排除与用户排除常有交集，重复传参无意义
				if (seen.has(anchored)) {
					continue;
				}
				seen.add(anchored);
				args.push('-g', anchored);
			}
		}
	}

	return args;
}
