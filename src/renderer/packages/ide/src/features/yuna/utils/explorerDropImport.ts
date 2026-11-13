/**
 * explorerDropImport — 资源管理器拖放（仓外导入 / 仓内移动）的纯逻辑与在途拖拽源。
 *
 * - 仓外拖入：dataTransfer 带 `Files` 类型，源为操作系统绝对路径（投放时经 getPathForFile 解析后交主进程复制）
 * - 仓内拖拽：dataTransfer 带自定义 MIME 标记；dragover 阶段浏览器只暴露类型、读不到数据，
 *   故在途载荷由本模块的模块级变量承载（同一时刻窗口内至多一次拖拽）
 */

import { normalizeRel as normalizeRelPath } from '../explorer/pathUtils';

/** 仓内拖拽自定义 MIME 类型（用于与操作系统文件拖放区分） */
export const EXPLORER_DRAG_MIME = 'application/x-yuna-explorer-items';

/** 仓内拖拽条目（rel 为所属根内的相对路径） */
export type ExplorerDragItem = { rel: string; isDir: boolean };

/** 仓内拖拽载荷（rootKey 标识来源树；isRoot=根目录重排；跨根条目拖拽不支持） */
export type ExplorerDragPayload = { rootKey: string; items: ExplorerDragItem[]; isRoot?: boolean };

/** 在途仓内拖拽载荷（拖拽开始写入、结束清除；供目标树在 dragover 阶段判定可否投放） */
let activeDragPayload: ExplorerDragPayload | null = null;

/** 写入在途拖拽载荷（传 null 表示本次拖拽结束） */
export function setExplorerDragPayload(payload: ExplorerDragPayload | null): void {
	activeDragPayload = payload;
}

/** 读取在途拖拽载荷（无进行中的拖拽返回 null） */
export function getExplorerDragPayload(): ExplorerDragPayload | null {
	return activeDragPayload;
}

/** 拖拽类型集合是否来自操作系统文件拖放（含 Files 且不带仓内拖拽标记） */
export function isExternalFilesDrag(types: readonly string[]): boolean {
	return !types.includes(EXPLORER_DRAG_MIME) && types.includes('Files');
}

/** 拖拽类型集合是否为仓内拖拽 */
export function isInternalExplorerDrag(types: readonly string[]): boolean {
	return types.includes(EXPLORER_DRAG_MIME);
}

/** 树拖出编辑器区来源标记 MIME（dragstart 写入；编辑器区据此识别「来自树」的拖拽） */
export const EXPLORER_DRAGOUT_MIME = 'application/x-yuna-explorer-dragout';

/** 标准 URI 列表 MIME（承载 file:// URI，每行一条） */
export const URI_LIST_MIME = 'text/uri-list';

/** 拖拽类型集合是否为树拖出（携带来源标记即为真；编辑器区专用于开档判定） */
export function isExplorerDragOutDrag(types: readonly string[]): boolean {
	return types.includes(EXPLORER_DRAGOUT_MIME);
}

/** 绝对路径 → file:// URI（正斜杠归一 + encodeURI 编码保留字符与中文） */
function fileUriFor(absPath: string): string {
	return encodeURI(`file://${absPath.replace(/\\/g, '/')}`);
}

/** 绝对路径批次 → uri-list 文本（每行一条 file:// URI，CRLF 连接） */
export function buildFileUriList(absPaths: readonly string[]): string {
	return absPaths.map(fileUriFor).join('\r\n');
}

/** file:// URI → 绝对路径（去前缀 + 解码；非法形态返回 null） */
function absPathForUri(uri: string): string | null {
	if (!uri.startsWith('file://')) {
		return null;
	}
	let rest = uri.slice('file://'.length);
	try {
		rest = decodeURI(rest);
	} catch {
		return null;
	}
	// info 三斜杠盘符形态（file:///D:/...）剥去多余领头斜杠，归一为本仓库绝对路径写法
	if (/^\/[a-zA-Z]:\//.test(rest)) {
		rest = rest.slice(1);
	}
	return rest || null;
}

/** uri-list 文本 → 绝对路径批次（跳过空行与 # 注释；解码失败的行丢弃） */
export function parseFileUriList(raw: string | null | undefined): string[] {
	if (!raw) {
		return [];
	}
	const paths: string[] = [];
	for (const line of raw.split(/\r\n|\r|\n/)) {
		const uri = line.trim();
		if (!uri || uri.startsWith('#')) {
			continue;
		}
		const abs = absPathForUri(uri);
		if (abs) {
			paths.push(abs);
		}
	}
	return paths;
}

/** 归一化相对路径为单个正斜杠形式并去掉尾部分隔符（用于前缀比较；分隔符归一复用公共路径工具） */
function normalizeRel(rel: string): string {
	return normalizeRelPath(rel).replace(/\/+$/, '');
}

/** rel 是否位于 dirRel 之内（dirRel 为空串表示仓根，恒成立；含 dirRel 自身） */
export function isWithinDir(dirRel: string, rel: string): boolean {
	const dir = normalizeRel(dirRel);
	const target = normalizeRel(rel);
	if (dir === '') {
		return true;
	}
	return target === dir || target.startsWith(`${dir}/`);
}

/** 行的投放目标目录：目录行 = 自身；文件行 = 所在目录（空白区由调用方按仓根传入空串） */
export function dropDirForEntry(
	ent: { rel: string; isDirectory: boolean },
	parentRelOf: (rel: string) => string
): string {
	return ent.isDirectory ? ent.rel : parentRelOf(ent.rel);
}

/**
 * 过滤出真正需要移动的条目：排除已位于目标目录内的项（原地投放不应触发移动改名）。
 * copy=true 时保留全部条目（原地拖拽 + 修饰键 = 在同目录生成副本）。
 */
export function movableDragItems(
	payload: ExplorerDragPayload,
	destDirRel: string,
	parentRelOf: (rel: string) => string,
	copy = false
): ExplorerDragItem[] {
	const dest = normalizeRel(destDirRel);
	return copy ? [...payload.items] : payload.items.filter((item) => normalizeRel(parentRelOf(item.rel)) !== dest);
}

/** 仓内拖拽可否投放到目标目录：同根 + 目录未拖进自身/自身子目录 + 至少一项需要处理 */
export function canDropInternalInto(params: {
	payload: ExplorerDragPayload;
	destDirRel: string;
	rootKey: string;
	parentRelOf: (rel: string) => string;
	copy?: boolean;
}): boolean {
	const { payload, destDirRel, rootKey, parentRelOf, copy } = params;
	// info 跨根拖拽不支持：源与目标必须属于同一棵树（根不同则宁可拒绝也不做跨项目搬运）
	if (payload.rootKey !== rootKey) {
		return false;
	}
	// info 目录拖进自身或自身子目录会形成无限嵌套，直接拒绝
	for (const item of payload.items) {
		if (item.isDir && isWithinDir(item.rel, destDirRel)) {
			return false;
		}
	}
	return movableDragItems(payload, destDirRel, parentRelOf, copy === true).length > 0;
}

/** 序列化拖拽载荷（dataTransfer 文本兜底；同窗判定以模块在途载荷为准） */
export function serializeExplorerDragPayload(payload: ExplorerDragPayload): string {
	return JSON.stringify(payload);
}

/**
 * 投放时的仓内载荷来源解析：优先模块在途载荷（同窗口），缺失时回退 dataTransfer 文本（跨窗口）。
 * @param active 模块在途载荷
 * @param raw dataTransfer 中的载荷 JSON
 */
export function resolveExplorerDragPayload(
	active: ExplorerDragPayload | null,
	raw: string | null | undefined
): ExplorerDragPayload | null {
	return active ?? parseExplorerDragPayload(raw);
}

/** 解析拖拽载荷文本（形状非法 / 空条目的载荷返回 null，避免脏数据驱动文件操作） */
export function parseExplorerDragPayload(raw: string | null | undefined): ExplorerDragPayload | null {
	if (!raw) {
		return null;
	}
	try {
		const parsed = JSON.parse(raw) as unknown;
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
			return null;
		}
		const record = parsed as { rootKey?: unknown; items?: unknown; isRoot?: unknown };
		if (typeof record.rootKey !== 'string' || record.rootKey === '') {
			return null;
		}
		if (!Array.isArray(record.items)) {
			return null;
		}
		const items: ExplorerDragItem[] = [];
		for (const rawItem of record.items) {
			if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
				continue;
			}
			const item = rawItem as { rel?: unknown; isDir?: unknown };
			if (typeof item.rel !== 'string' || item.rel === '') {
				continue;
			}
			items.push({ rel: item.rel, isDir: item.isDir === true });
		}
		if (items.length === 0 && record.isRoot !== true) {
			return null;
		}
		/** 解析结果（isRoot 仅在根重排载荷时携带，普通载荷保持原形状） */
		const payload: ExplorerDragPayload = { rootKey: record.rootKey, items };
		if (record.isRoot === true) {
			payload.isRoot = true;
		}
		return payload;
	} catch {
		return null;
	}
}
