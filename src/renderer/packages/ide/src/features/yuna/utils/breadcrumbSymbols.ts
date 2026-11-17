/**
 * breadcrumbSymbols — 面包屑符号链与浮层选择的纯函数集。
 *
 * 符号数据源为主进程 `workspace:lsp:documentSymbol`（navigation tree，
 * name/line/kind/container），本模块只做光标 → 符号链匹配与路径拆段，
 * 不发起任何 RPC、不触碰 DOM。
 */

/** 面包屑符号条目（与 workspaceRpc documentSymbol 响应条目同形） */
export interface BreadcrumbSymbol {
	/** 符号名 */
	name: string;
	/** 1 起始定义行号 */
	line: number;
	/** 符号种类（function/class/interface/…） */
	kind: string;
	/** 外层容器符号名（嵌套成员；顶层符号缺省） */
	container?: string;
}

/** 面包屑路径分段（目录段或文件段） */
export interface BreadcrumbSegment {
	/** 段展示名（目录名或文件名） */
	name: string;
	/** 该段对应的工作区相对路径 */
	rel: string;
	/** 是否为文件段（末段） */
	isFile: boolean;
}

/**
 * 解析光标所在符号链（主流编辑器面包屑符号段语义）：
 * 命中行号所属符号沿 container 名向外回溯，外层在前。
 * 同名容器取行号不晚于符号自身行的最近者（重载/同名嵌套场景）；
 * container 成环或缺失时链止于当前符号。
 */
export function resolveSymbolChain(
	symbols: BreadcrumbSymbol[],
	line: number
): BreadcrumbSymbol[] {
	// 非法输入直接空链（无符号/无光标行）
	if (!Array.isArray(symbols) || symbols.length === 0 || !Number.isFinite(line) || line < 1) {
		return [];
	}
	// 非法条目过滤：无行号条目不参与匹配
	const valid = symbols.filter(
		(s) => s && typeof s.name === 'string' && Number.isFinite(s.line) && s.line >= 1
	);
	if (valid.length === 0) {
		return [];
	}
	// 按行号排序副本（原数组不改动；同名容器按「行号 ≤ 符号行」的最近者命中）
	const sorted = [...valid].sort((a, b) => a.line - b.line);
	// 命中符号：起始行 ≤ 光标行的最靠后符号
	let current: BreadcrumbSymbol | null = null;
	for (const s of sorted) {
		if (s.line <= line) {
			current = s;
		} else {
			break;
		}
	}
	if (!current) {
		return [];
	}
	// 名称 → 该名下行号 ≤ 上限的最近符号索引（容器回溯用）
	const nameIndex = new Map<string, number>();
	for (let i = 0; i < sorted.length; i += 1) {
		const s = sorted[i];
		nameIndex.set(s.name, i);
	}
	// 沿 container 名向外回溯，成环保护（访问集合）
	const chain: BreadcrumbSymbol[] = [];
	const visited = new Set<number>();
	let guard = current;
	visited.add(sorted.indexOf(current));
	chain.push(guard);
	while (guard.container) {
		const idx = nameIndex.get(guard.container);
		// 容器名不存在或已访问（成环）：链止于当前
		if (idx == null || visited.has(idx)) {
			break;
		}
		visited.add(idx);
		guard = sorted[idx];
		chain.unshift(guard);
	}
	return chain;
}

/**
 * 文件路径拆面包屑段：反斜杠归一正斜杠、折叠空段，
 * 末段标记为文件段，其余为目录段（rel 逐级累积）。
 */
export function splitBreadcrumbSegments(filePath: string): BreadcrumbSegment[] {
	// 空路径空段
	const raw = filePath.replace(/\\/g, '/').split('/').filter(Boolean);
	if (raw.length === 0) {
		return [];
	}
	// 逐级累积 rel（POSIX）
	const segments: BreadcrumbSegment[] = [];
	let relAcc = '';
	for (let i = 0; i < raw.length; i += 1) {
		const part = raw[i];
		relAcc = relAcc ? `${relAcc}/${part}` : part;
		segments.push({ name: part, rel: relAcc, isFile: i === raw.length - 1 });
	}
	return segments;
}

/**
 * 浮层键盘选择索引移动：↑↓ 上下移动（越界钳制）、Home/End 跳首末，
 * 其他键保持原位；空列表恒返回 0。
 */
export function movePickerSelection(
	current: number,
	key: string,
	total: number
): number {
	// 空列表恒 0
	if (total <= 0) {
		return 0;
	}
	// 越界索引先钳制到合法区间
	const clamped = Math.max(0, Math.min(current, total - 1));
	if (key === 'ArrowDown') {
		return Math.min(clamped + 1, total - 1);
	}
	if (key === 'ArrowUp') {
		return Math.max(clamped - 1, 0);
	}
	if (key === 'Home') {
		return 0;
	}
	if (key === 'End') {
		return total - 1;
	}
	return clamped;
}

/** 符号种类 → codicon 字形名（渲染层经字模渲染） */
export type SymbolCodiconName =
	| 'symbol-class'
	| 'symbol-method'
	| 'symbol-variable'
	| 'symbol-property'
	| 'symbol-field'
	| 'symbol-enum'
	| 'symbol-enum-member'
	| 'symbol-interface'
	| 'symbol-constant'
	| 'symbol-key'
	| 'symbol-array'
	| 'symbol-namespace';

/** 语言服务符号 kind → 图标映射表（小写归一后命中） */
const SYMBOL_KIND_ICONS: Record<string, SymbolCodiconName> = {
	// 类型族
	class: 'symbol-class',
	interface: 'symbol-class',
	type: 'symbol-class',
	struct: 'symbol-class',
	// 函数族
	function: 'symbol-method',
	method: 'symbol-method',
	operator: 'symbol-method',
	// 变量族
	variable: 'symbol-variable',
	property: 'symbol-property',
	field: 'symbol-field',
	constant: 'symbol-constant',
	// 枚举族
	enum: 'symbol-enum',
	enummember: 'symbol-enum-member',
	// 命名/集合族
	namespace: 'symbol-namespace',
	module: 'symbol-namespace',
	package: 'symbol-namespace',
	object: 'symbol-namespace',
	// 键值/数组族
	key: 'symbol-key',
	array: 'symbol-array',
};

/**
 * 符号种类 → codicon 字形名（未识别种类回落 method 图标，
 * 与主流编辑器「未知符号回落方法图标」语义一致）。
 */
export function symbolKindCodicon(kind: string): SymbolCodiconName {
	// info Object.hasOwn 防御原型链键（如 constructor）返回 Function 的坑
	const key = kind.trim().toLowerCase();
	return Object.hasOwn(SYMBOL_KIND_ICONS, key) ? SYMBOL_KIND_ICONS[key] : 'symbol-method';
}
