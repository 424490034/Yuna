/**
 * incrementalNaming — 重名增量命名纯函数（渲染层粘贴/复制与主进程导入避让共用）。
 *
 * 三种策略：
 * - simple：`a.ts` → `a - copy.ts` → `a - copy 2.ts`
 * - smart：`a.ts` → `a.1.ts` → `a.2.ts`；已带 `.N` 后缀时从 N+1 递增
 * - disabled：不自动改名，冲突交由调用方按错误提示
 */

/** 重名增量命名策略（与资源管理器设置项 incrementalNaming 取值一致） */
export type IncrementalNamingMode = 'simple' | 'smart' | 'disabled';

/** 探测上限（防止极端目录下无限递增） */
const INCREMENTAL_NAME_ATTEMPT_LIMIT = 500;

/** 拆分条目名（点位于首位或无点号时视为无扩展名，点开头文件整体作主名） */
function splitEntryName(name: string): { base: string; ext: string } {
	const dot = name.lastIndexOf('.');
	return dot > 0 ? { base: name.slice(0, dot), ext: name.slice(dot) } : { base: name, ext: '' };
}

/**
 * 按序数生成增量命名候选（ordinal 从 1 开始）。
 * @param name 原始条目名
 * @param ordinal 第几个候选（1 表示首个候选）
 * @param mode 命名策略（disabled 时直接返回原名，调用方不应继续探测）
 */
export function incrementalEntryName(name: string, ordinal: number, mode: IncrementalNamingMode): string {
	const { base, ext } = splitEntryName(name);
	if (mode === 'smart') {
		/** 扩展名本身为纯数字（`src.2` / `.gitignore.1`）时按数字后缀处理 */
		const extNumeric = /^\.(\d+)$/.exec(ext);
		/** 主名末尾带 `.N`（`file.1.txt`）时从 N+1 起递增 */
		const baseNumeric = /^(.*?)\.(\d+)$/.exec(base);
		let stem = base;
		let start = 1;
		let suffixExt = ext;
		if (extNumeric) {
			stem = base;
			start = Number(extNumeric[1]) + 1;
			suffixExt = '';
		} else if (baseNumeric) {
			stem = baseNumeric[1];
			start = Number(baseNumeric[2]) + 1;
		}
		return `${stem}.${start + ordinal - 1}${suffixExt}`;
	}
	if (mode === 'simple') {
		return ordinal <= 1 ? `${base} - copy${ext}` : `${base} - copy ${ordinal}${ext}`;
	}
	return name;
}

/**
 * 按策略在已占用名集合内解析可用名。
 * @param name 期望条目名
 * @param taken 目标目录已占用名集合
 * @param mode 命名策略
 * @returns 可用名；原名空闲直接返回原名；禁用策略冲突或探测用尽返回 null
 */
export function resolveIncrementalName(
	name: string,
	taken: ReadonlySet<string>,
	mode: IncrementalNamingMode
): string | null {
	if (!taken.has(name)) {
		return name;
	}
	if (mode === 'disabled') {
		return null;
	}
	for (let ordinal = 1; ordinal <= INCREMENTAL_NAME_ATTEMPT_LIMIT; ordinal += 1) {
		const candidate = incrementalEntryName(name, ordinal, mode);
		if (!taken.has(candidate)) {
			return candidate;
		}
	}
	return null;
}
