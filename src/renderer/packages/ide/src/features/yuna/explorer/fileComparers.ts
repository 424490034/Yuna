/**
 * fileComparers — 文件名/扩展名比较器：支持四态字典序（default/upper/lower/unicode）。
 * default 走自然数字 + 大小写混排（Intl.Collator accent 敏感度），等值按 UTF-16 码元消歧。
 */

/** 字典序选项：default=自然数字大小写混排；upper=大写名在前；lower=小写名在前；unicode=纯 UTF-16 码元 */
export type ExplorerSortLexicographic = 'default' | 'upper' | 'lower' | 'unicode';

/** 自然数字 collator 惰性单例（numeric + accent 敏感度，file2 排在 file10 之前） */
let collatorNumeric: Intl.Collator | undefined;

/** 获取自然数字 collator（首次调用时创建） */
function getCollatorNumeric(): Intl.Collator {
	if (!collatorNumeric) {
		collatorNumeric = new Intl.Collator(undefined, { numeric: true, sensitivity: 'accent', caseFirst: 'false' });
	}
	return collatorNumeric;
}

/** UTF-16 码元比较（严格区分大小写，无数字自然排序） */
function compareCodeUnits(one: string, other: string): number {
	return one < other ? -1 : one > other ? 1 : 0;
}

/** default 语义：自然数字 collator + 等值按码元消歧 */
function compareDefault(one: string, other: string): number {
	const result = getCollatorNumeric().compare(one, other);
	return result !== 0 ? result : compareCodeUnits(one, other);
}

/** 首字符分组优先级（upper=大写组在前；lower=小写组在前；命中组返回 0，其余返回 1） */
function groupRank(value: string, mode: 'upper' | 'lower'): number {
	if (mode === 'upper') {
		return /^[A-Z]/.test(value) ? 0 : 1;
	}
	return /^[a-z]/.test(value) ? 0 : 1;
}

/**
 * 按字典序模式比较两个字符串。
 * @param one 左值
 * @param other 右值
 * @param mode 字典序模式
 */
function compareByLexicographic(one: string, other: string, mode: ExplorerSortLexicographic): number {
	switch (mode) {
		case 'unicode':
			// 纯码元比较：无数字自然排序、区分大小写
			return compareCodeUnits(one, other);
		case 'upper':
		case 'lower': {
			// 先按首字符分组，组内复用 default 语义
			const rankOne = groupRank(one, mode);
			const rankOther = groupRank(other, mode);
			return rankOne !== rankOther ? rankOne - rankOther : compareDefault(one, other);
		}
		default:
			// 自然数字 + 大小写混排
			return compareDefault(one, other);
	}
}

/** 文件名主正则：拆分主名与扩展名（dotfile 归主名） */
const FileNameMatch = /^(.*?)(\.([^.]*))?$/;

/** 提取扩展名（dotfile 视为主名而非扩展名） */
function extractExtension(str: string | null): string {
	const match = str ? FileNameMatch.exec(str) : null;
	return (match && match[1] && match[1].charAt(0) !== '.' && match[3]) || '';
}

/**
 * 扩展名比较（四态变体）：upper/lower 分组以点号后首字符判定。
 * @param one 左扩展名
 * @param other 右扩展名
 * @param mode 字典序模式
 */
function compareExtensionValue(one: string, other: string, mode: ExplorerSortLexicographic): number {
	if (mode === 'upper' || mode === 'lower') {
		const rankOne = groupRank(one.replace(/^\.+/, ''), mode);
		const rankOther = groupRank(other.replace(/^\.+/, ''), mode);
		if (rankOne !== rankOther) {
			return rankOne - rankOther;
		}
	}
	return compareByLexicographic(one, other, mode);
}

/**
 * 比较完整文件名（四态字典序）。
 * @param one 左文件名
 * @param other 右文件名
 * @param mode 字典序模式（缺省 default）
 */
export function compareFileNames(
	one: string | null,
	other: string | null,
	mode: ExplorerSortLexicographic = 'default',
): number {
	return compareByLexicographic(one || '', other || '', mode);
}

/**
 * 比较文件名：先按扩展名（同四态语义，分组以点号后首字符判定）再按完整文件名。
 * @param one 左文件名
 * @param other 右文件名
 * @param mode 字典序模式（缺省 default）
 */
export function compareFileExtensions(
	one: string | null,
	other: string | null,
	mode: ExplorerSortLexicographic = 'default',
): number {
	const left = one || '';
	const right = other || '';
	return (
		compareExtensionValue(extractExtension(left), extractExtension(right), mode) ||
		compareFileNames(left, right, mode)
	);
}

/** default 字典序的完整文件名比较（兼容旧调用入口） */
export function compareFileNamesDefault(one: string | null, other: string | null): number {
	return compareFileNames(one, other, 'default');
}

/** default 字典序的扩展名比较（兼容旧调用入口） */
export function compareFileExtensionsDefault(one: string | null, other: string | null): number {
	return compareFileExtensions(one, other, 'default');
}
