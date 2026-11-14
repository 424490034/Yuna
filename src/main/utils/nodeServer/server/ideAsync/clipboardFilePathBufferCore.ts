/**
 * clipboardFilePathBufferCore — 系统剪贴板文件列表（CF_HDROP）缓冲构造与写入（纯函数，无 Electron 依赖）。
 *
 * 缓冲结构：DROPFILES 头（20 字节）+ 双空终止的 UTF-16LE 绝对路径列表；
 * 写入通道由调用方注入，非 Windows 平台直接返回 false。
 */

/** DROPFILES 头长度（pFiles/pt/fNC/fWide 共 20 字节） */
const DROPFILES_HEADER_SIZE = 20;

/** fWide 旗标偏移（DROPFILES 头内） */
const WIDE_FLAG_OFFSET = 16;

/**
 * 构造 CF_HDROP 格式的文件列表缓冲。
 * @param paths 绝对路径列表（空列表返回空缓冲）
 */
export function buildClipboardFileDropBuffer(paths: readonly string[]): Buffer {
	/** 去重后的有效绝对路径 */
	const unique = [...new Set(paths.map((value) => value.trim()).filter(Boolean))];
	if (unique.length === 0) {
		return Buffer.alloc(0);
	}
	/** 双空终止路径串（每项以 \0 结尾，列表再补一个 \0） */
	const listText = `${unique.join('\u0000')}\u0000\u0000`;
	/** 路径列表字节数 */
	const listBuffer = Buffer.from(listText, 'utf16le');
	/** DROPFILES 头 */
	const header = Buffer.alloc(DROPFILES_HEADER_SIZE);
	// pFiles：路径列表起始偏移
	header.writeUInt32LE(DROPFILES_HEADER_SIZE, 0);
	// pt：投放坐标（0,0）
	header.writeInt32LE(0, 4);
	header.writeInt32LE(0, 8);
	// fNC：非客户区标记（false）
	header.writeInt32LE(0, 12);
	// fWide：宽字符标记（true）
	header.writeInt32LE(1, WIDE_FLAG_OFFSET);
	return Buffer.concat([header, listBuffer]);
}

/**
 * 写入系统剪贴板文件列表。
 * @param platform 平台标识（非 win32 直接跳过）
 * @param writeBuffer 原始格式写入函数（format=FileNameW）
 * @param paths 绝对路径列表
 */
export function writeClipboardFilePaths(
	platform: NodeJS.Platform,
	writeBuffer: (format: string, buffer: Buffer) => void,
	paths: readonly string[],
): boolean {
	if (platform !== 'win32') {
		return false;
	}
	const buffer = buildClipboardFileDropBuffer(paths);
	if (buffer.length === 0) {
		return false;
	}
	try {
		writeBuffer('FileNameW', buffer);
		return true;
	} catch {
		return false;
	}
}
