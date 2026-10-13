/**
 * nameValidation — 条目名内联校验（B5.5/B5.6）与重命名选段计算（B5.2/B5.3）。
 */

/** 校验结果（ok 或带原文文案的错误） */
export type NameValidation = { ok: true } | { ok: false; message: string };

/** Windows 非法文件名字符（含路径分隔符） */
const WINDOWS_INVALID_FILE_CHARS = /[\\/:*?"<>|]/g;
/** Windows 保留设备名（不区分大小写，含带扩展名形态） */
const WINDOWS_FORBIDDEN_NAMES = /^(con|prn|aux|clock\$|nul|lpt[0-9]|com[0-9])(\.(.*?))?$/i;

/** 当前环境是否 Windows（每次调用求值，保证测试可注入 UA） */
function isWindowsOS(): boolean {
	return typeof navigator !== 'undefined' && /windows/i.test(navigator.userAgent);
}

/** 基础 basename 合法性（字符/保留名/保留值/结尾点/首尾空白/长度） */
function isValidBasename(name: string): boolean {
	if (!name || name.length === 0 || /^\s+$/.test(name)) {
		return false;
	}
	WINDOWS_INVALID_FILE_CHARS.lastIndex = 0;
	if (isWindowsOS() && WINDOWS_INVALID_FILE_CHARS.test(name)) {
		return false;
	}
	if (!isWindowsOS() && name.includes('/')) {
		return false;
	}
	if (isWindowsOS() && WINDOWS_FORBIDDEN_NAMES.test(name)) {
		return false;
	}
	if (name === '.' || name === '..') {
		return false;
	}
	if (isWindowsOS() && name[name.length - 1] === '.') {
		return false;
	}
	if (isWindowsOS() && name.length !== name.trim().length) {
		return false;
	}
	if (name.length > 255) {
		return false;
	}
	return true;
}

/** 超长名截断显示（>255 截断加省略号） */
function trimLongName(name: string): string {
	if (name.length > 255) {
		return `${name.slice(0, 255)}...`;
	}
	return name;
}

/**
 * 条目名校验：空名/开头斜杠/重名/非法名逐级检查，文案与编辑器内联输入错误一致。
 * @param name 输入名（未 trim 原样）
 * @param existingNames 同级既有名集合
 * @param kind 条目类型（校验规则与文件/目录无关，保留参数以匹配动作面签名）
 */
export function validateEntryName(
	name: string,
	existingNames: ReadonlySet<string>,
	kind: 'file' | 'dir',
): NameValidation {
	void kind;
	// 预整形：去首尾制表符与尾随斜杠
	let wellFormed = name;
	if (wellFormed) {
		wellFormed = wellFormed.replace(/^\t+/, '').replace(/\t+$/, '');
		wellFormed = wellFormed.replace(/\/+$/, '').replace(/\\+$/, '');
	}
	// 空名（含纯空白）
	if (!wellFormed || wellFormed.length === 0 || /^\s+$/.test(wellFormed)) {
		return { ok: false, message: 'A file or folder name must be provided.' };
	}
	// 开头斜杠
	if (wellFormed[0] === '/' || wellFormed[0] === '\\') {
		return { ok: false, message: 'A file or folder name cannot start with a slash.' };
	}
	// 重名（同名即冲突）
	if (existingNames.has(wellFormed)) {
		return {
			ok: false,
			message: `A file or folder **${wellFormed}** already exists at this location. Please choose a different name.`,
		};
	}
	// 非法名（逐段检查，支持 a/b 多级输入）
	const names = wellFormed.split(/[\\/]/).filter(Boolean);
	if (names.some((n) => !isValidBasename(n))) {
		return {
			ok: false,
			message: `The name **${trimLongName(wellFormed.replace(/\*/g, '\\*'))}** is not valid as a file or folder name. Please choose a different name.`,
		};
	}
	return { ok: true };
}

/**
 * 重命名选段：主名段 = 最后一个点之前（dotfile/无扩展名取全名）；扩展名段 = 最后一个点之后。
 * @param name 当前名
 * @param phase base=主名段 / ext=扩展名段
 */
export function renameSelectRange(name: string, phase: 'base' | 'ext'): { start: number; end: number } {
	const dotIndex = name.lastIndexOf('.');
	// 无点、点在首位（dotfile）、点在末尾（无扩展名）→ 两相均全选
	if (dotIndex <= 0 || dotIndex === name.length - 1) {
		return { start: 0, end: name.length };
	}
	if (phase === 'ext') {
		return { start: dotIndex + 1, end: name.length };
	}
	return { start: 0, end: dotIndex };
}
