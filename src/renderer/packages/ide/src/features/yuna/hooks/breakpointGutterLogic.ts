/**
 * breakpointGutterLogic — 编辑器 gutter 断点的纯逻辑（行集合切换 / 路径解析 / 请求体 / 响应校验）。
 * 与 Monaco 实例和 RPC 解耦，便于单测覆盖。
 */

import {
	EXTERNAL_ROOT_KEY,
	MAIN_ROOT_KEY,
	resolveFileTarget,
	type YunaFolder,
} from '../../../../../agent-chat/src/utils/workspaceFolders';

/** 断点行最小合法行号（1-based） */
const MIN_LINE_NUMBER = 1;

/** 断点操作种类（与主进程契约一致） */
export type BreakpointOp = 'set' | 'remove' | 'list';

/** 断点请求体 */
export interface BreakpointBody {
	/** 动作 */
	op: BreakpointOp;
	/** 会话线程 id */
	threadId: string;
	/** 目标文件绝对路径 */
	file: string;
	/** 目标行号（list 省略） */
	line?: number;
	/** 窗口标识（解析不到时省略） */
	yunaWinId?: string;
}

/** 断点条目（只取装饰所需字段，兼容主进程完整条目） */
export interface BreakpointMark {
	/** 文件绝对路径 */
	file: string;
	/** 行号 */
	line: number;
	/** 是否已被适配器确认 */
	verified?: boolean;
}

/** 统一路径为正斜杠 */
function normalizeSlashes(value: string): string {
	return value.replace(/\\/g, '/');
}

/** 去掉末尾斜杠（根路径除外） */
function trimTrailingSlash(value: string): string {
	const trimmed = value.replace(/\/+$/, '');
	return trimmed || '/';
}

/** 拼接绝对根目录与相对路径 */
function joinAbsolutePath(rootAbs: string, rel: string): string {
	const root = trimTrailingSlash(normalizeSlashes(rootAbs));
	const rest = normalizeSlashes(rel).replace(/^\/+/, '');
	return rest ? `${root}/${rest}` : root;
}

/** 断点行切换：存在则移除、不存在则插入，结果升序去重 */
export function toggleBreakpointLine(lines: readonly number[], line: number): number[] {
	const current = lines.filter((n) => Number.isFinite(n) && Math.floor(n) >= MIN_LINE_NUMBER);
	// 非法行号：原样返回当前集合
	if (!Number.isFinite(line) || Math.floor(line) < MIN_LINE_NUMBER) {
		return current;
	}
	const target = Math.floor(line);
	const set = new Set(current.map((n) => Math.floor(n)));
	// 已存在：移除；不存在：插入
	if (set.has(target)) {
		set.delete(target);
	} else {
		set.add(target);
	}
	return [...set].sort((a, b) => a - b);
}

/** 断点装饰类名：已确认实心、待确认（pending）空心 */
export function breakpointGlyphClassName(verified: boolean | undefined): string {
	return verified === true ? 'ref-editor-breakpoint-glyph' : 'ref-editor-breakpoint-glyph is-pending';
}

/** 读取本窗口标识（主进程创建窗口时写入 URL query；缺失返回空串表示省略） */
export function readYunaWinId(): string {
	if (typeof window === 'undefined') {
		return '';
	}
	return new URLSearchParams(window.location.search).get('yunaWinId') ?? '';
}

/** 组装断点 RPC 请求体（窗口标识缺失时省略该字段） */
export function buildBreakpointBody(input: {
	op: BreakpointOp;
	threadId: string;
	file: string;
	line?: number;
	yunaWinId?: string;
}): BreakpointBody {
	return {
		op: input.op,
		threadId: input.threadId,
		file: input.file,
		...(input.line != null ? { line: input.line } : {}),
		...(input.yunaWinId ? { yunaWinId: input.yunaWinId } : {}),
	};
}

/** 断点子项形状校验：file 为字符串且 line 为有限数字 */
export function isBreakpointItem(value: unknown): value is BreakpointMark {
	if (!value || typeof value !== 'object') {
		return false;
	}
	const item = value as { file?: unknown; line?: unknown };
	return typeof item.file === 'string' && typeof item.line === 'number' && Number.isFinite(item.line);
}

/** 从 RPC 响应中提取断点列表（形状不符返回 null） */
export function readBreakpointList(data: unknown): BreakpointMark[] | null {
	if (!data || typeof data !== 'object') {
		return null;
	}
	const record = data as { ok?: unknown; breakpoints?: unknown };
	if (record.ok !== true || !Array.isArray(record.breakpoints)) {
		return null;
	}
	return record.breakpoints.filter(isBreakpointItem);
}

/** RPC 响应是否成功 */
export function isRpcOk(data: unknown): boolean {
	return !!data && typeof data === 'object' && (data as { ok?: unknown }).ok === true;
}

/**
 * 解析断点请求的目标绝对路径。
 * 主项目/参考项目按归属根拼接绝对路径，外部文件保持绝对路径直发主进程。
 */
export function resolveBreakpointAbsolutePath(input: {
	/** 当前编辑器 tab 的文件路径（主项目相对路径 / 外部文件绝对路径） */
	filePath: string;
	/** 当前 tab 归属根键 */
	rootKey?: string;
	/** 窗口已挂载 folder 列表 */
	folders?: YunaFolder[];
	/** 主根绝对路径 */
	mainRootAbs?: string | null;
}): string | null {
	const raw = input.filePath.trim();
	// 空路径：无目标可发送
	if (!raw) {
		return null;
	}
	const rootKey = input.rootKey?.trim() || MAIN_ROOT_KEY;
	// 外部文件 tab 的 rel 即绝对路径：原样归一后发送
	if (rootKey === EXTERNAL_ROOT_KEY) {
		return normalizeSlashes(raw);
	}
	const target = resolveFileTarget(raw, {
		folders: input.folders,
		mainRootAbs: input.mainRootAbs,
		fallbackRootKey: rootKey,
	});
	// 相对路径为空：无目标可发送
	if (!target.rel) {
		return null;
	}
	// 绝对路径未命中任何工作区根：按外部绝对路径直发
	if (target.rootKey === EXTERNAL_ROOT_KEY) {
		return normalizeSlashes(target.rel);
	}
	const folderAbs =
		target.rootKey === MAIN_ROOT_KEY
			? input.mainRootAbs ?? input.folders?.find((folder) => folder.rootKey === MAIN_ROOT_KEY)?.absPath ?? null
			: input.folders?.find((folder) => folder.rootKey === target.rootKey)?.absPath ?? null;
	// 归属根缺失绝对路径：无法换算，跳过发送
	if (!folderAbs) {
		return null;
	}
	return joinAbsolutePath(folderAbs, target.rel);
}
