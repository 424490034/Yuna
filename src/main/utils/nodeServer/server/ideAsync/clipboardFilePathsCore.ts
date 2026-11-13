/**
 * clipboardFilePathsCore — 系统剪贴板 CF_HDROP 缓冲解析（纯函数，无 Electron 依赖）：
 * 同时兼容原始 UTF-16LE 双空终止路径列表与带 DROPFILES 头的宽字符列表。
 */

/** DROPFILES 头长度（pFiles/pt/fNC/fWide 共 20 字节） */
const DROPFILES_HEADER_SIZE = 20;

/** fWide 旗标在 DROPFILES 头内的偏移 */
const WIDE_FLAG_OFFSET = 16;

/**
 * 判断是否为 UNC 网络路径（以双反斜杠或双正斜杠开头）。
 * @param value 待判断文本
 */
export function isUncNetworkPath(value: string): boolean {
	return /^[\\/]{2}[^\\/]/.test(value);
}

/**
 * 判断是否为本地 Windows 绝对路径（仅盘符路径；UNC 网络路径单独拒绝）。
 * @param value 待判断文本
 */
function isAbsoluteWindowsPath(value: string): boolean {
	return /^[A-Za-z]:[\\/]/.test(value);
}

/**
 * 解析剪贴板文件路径缓冲。
 * @param buffer 剪贴板原始缓冲（可为空）
 * @returns 去重后的绝对路径列表；无法解析返回空数组
 */
export function parseClipboardFilePaths(buffer: Buffer | null | undefined): string[] {
	if (!buffer || buffer.length < 2) {
		return [];
	}
	/** 路径列表起始偏移（DROPFILES 头命中时按 pFiles 前移） */
	let start = 0;
	if (buffer.length >= DROPFILES_HEADER_SIZE) {
		const offset = buffer.readUInt32LE(0);
		const wide = buffer.readUInt8(WIDE_FLAG_OFFSET);
		if (wide === 1 && offset >= DROPFILES_HEADER_SIZE && offset < buffer.length) {
			start = offset;
		}
	}
	/** 按 UTF-16LE 解码后半段并逐项读取双空终止列表 */
	const text = buffer.subarray(start).toString('utf16le');
	const paths: string[] = [];
	const seen = new Set<string>();
	for (const segment of text.split('\u0000')) {
		const value = segment.trim();
		// 连续空终止表示列表结束
		if (!value) {
			break;
		}
		if (!isAbsoluteWindowsPath(value) || seen.has(value)) {
			continue;
		}
		seen.add(value);
		paths.push(value);
	}
	return paths;
}
