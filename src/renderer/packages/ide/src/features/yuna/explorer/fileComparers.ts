/**
 * fileComparers — 文件名/扩展名比较器：数字感知（Intl.Collator numeric），
 * 大小写差异由 collator 语义决定；批量比较复用惰性单例 collator。
 */

/** numeric collator 惰性单例（file2 排在 file10 之前） */
let collatorNumeric: Intl.Collator | undefined;
/** numeric + 忽略大小写/重音的 collator 惰性单例（扩展名比较用） */
let collatorNumericAccent: Intl.Collator | undefined;

/** 获取 numeric collator（首次调用时创建） */
function getCollatorNumeric(): Intl.Collator {
	if (!collatorNumeric) {
		collatorNumeric = new Intl.Collator(undefined, { numeric: true });
	}
	return collatorNumeric;
}

/** 获取 numeric + accent 敏感 collator（扩展名比较用，等价 base 敏感度分组） */
function getCollatorNumericAccent(): Intl.Collator {
	if (!collatorNumericAccent) {
		collatorNumericAccent = new Intl.Collator(undefined, { numeric: true, sensitivity: 'accent' });
	}
	return collatorNumericAccent;
}

/** 文件名主正则：拆分主名与扩展名（dotfile 归主名） */
const FileNameMatch = /^(.*?)(\.([^.]*))?$/;

/** 提取扩展名（dotfile 视为主名而非扩展名） */
function extractExtension(str: string | null): string {
	const match = str ? FileNameMatch.exec(str) : null;
	return (match && match[1] && match[1].charAt(0) !== '.' && match[3]) || '';
}

/** collator 比较后按字符串长度消歧（numeric 下 foo1 与 foo01 等价，短者在前） */
function compareAndDisambiguateByLength(collator: Intl.Collator, one: string, other: string): number {
	const result = collator.compare(one, other);
	if (result !== 0) {
		return result;
	}
	if (one.length !== other.length) {
		return one.length < other.length ? -1 : 1;
	}
	return 0;
}

/** 比较完整文件名（numeric collator + 长度消歧） */
export function compareFileNamesDefault(one: string | null, other: string | null): number {
	const a = one || '';
	const b = other || '';
	return compareAndDisambiguateByLength(getCollatorNumeric(), a, b);
}

/** 比较文件名：先按扩展名（大小写不敏感）再按完整文件名 */
export function compareFileExtensionsDefault(one: string | null, other: string | null): number {
	const a = one || '';
	const b = other || '';
	return (
		compareAndDisambiguateByLength(getCollatorNumericAccent(), extractExtension(a), extractExtension(b)) ||
		compareAndDisambiguateByLength(getCollatorNumeric(), a, b)
	);
}
