/**
 * moduleLogCore — 模块单位统一日志的纯逻辑。
 *
 * 负责日志条目格式化、凭据与本机路径脱敏、条目/字节限长以及按行查询。
 * 守护进程把每个模块单位的日志写入本缓冲区，读取时再按窗口返回。
 */

import { redactSecretsInMessage } from '../../../../codeCli/redact';

/** 模块日志级别 */
export type ModuleLogLevel = 'info' | 'warn' | 'error';

/** 单条模块日志 */
export interface ModuleLogEntry {
	/** 自增序号，用作跟随读取游标 */
	seq: number;
	/** 写入时刻（毫秒） */
	at: number;
	/** 级别 */
	level: ModuleLogLevel;
	/** 已脱敏正文 */
	message: string;
}

/** 模块日志查询参数 */
export interface ModuleLogQuery {
	/** 返回行数上限 */
	lines: number;
	/** true 取头部，false 取尾部 */
	head: boolean;
	/** 关键字逐行包含过滤 */
	grep?: string;
}

/** 模块日志缓冲区 */
export interface ModuleLog {
	/** 追加一条日志（自动脱敏与限长） */
	append(level: ModuleLogLevel, message: string): void;
	/** 当前保留的条目快照 */
	entries(): readonly ModuleLogEntry[];
	/** 按头/尾与关键字返回文本 */
	text(query: ModuleLogQuery): string;
	/** 读取游标之后的新增文本 */
	readSince(cursor: number): { text: string; cursor: number };
	/** 下一次读取应使用的游标 */
	nextCursor(): number;
	/** 当前保留条目数 */
	size(): number;
}

/** 模块日志写入器（模块侧使用） */
export interface ModuleLogger {
	info(message: string): void;
	warn(message: string): void;
	error(message: string): void;
}

/** 默认保留条目数 */
export const MODULE_LOG_DEFAULT_ENTRIES = 200;

/** 单条正文默认上限（字符） */
export const MODULE_LOG_DEFAULT_MESSAGE_CHARS = 2_000;

/** 保留正文总量默认上限（字符） */
export const MODULE_LOG_DEFAULT_TOTAL_CHARS = 64 * 1024;

/** 缓冲区选项 */
export interface ModuleLogOptions {
	/** 保留条目上限 */
	maxEntries?: number;
	/** 单条正文上限（字符） */
	maxMessageChars?: number;
	/** 保留正文总量上限（字符） */
	maxTotalChars?: number;
	/** 时间来源，测试可注入 */
	now?: () => number;
}

/** 本机绝对路径匹配（file 协议、Windows 盘符、UNC、POSIX 绝对路径） */
function redactLocalPaths(text: string): string {
	return text
		.replace(/file:\/\/[^\s"'<>|,;)]+/gi, '<path>')
		.replace(/(?<![A-Za-z0-9])[A-Za-z]:[\\/][^\s"'<>|,;)]+/g, '<path>')
		.replace(/\\\\[^\s"'<>|,;)]+/g, '<path>')
		.replace(/(?<![:\w/])\/(?:[^\s"'<>|,;)]+\/)+[^\s"'<>|,;)]+/g, '<path>');
}

/**
 * 模块日志脱敏：先脱敏凭据，再脱敏本机绝对路径。
 * @param message 原始正文
 * @returns 可对外展示的正文
 */
export function redactModuleLogMessage(message: string): string {
	return redactLocalPaths(redactSecretsInMessage(message));
}

/** 单行格式化 */
function formatLine(entry: ModuleLogEntry): string {
	return `[${new Date(entry.at).toISOString()}] [${entry.level}] ${entry.message}`;
}

/** 截断正文 */
function clampMessage(message: string, maxChars: number): string {
	return message.length <= maxChars ? message : message.slice(0, maxChars);
}

/** 取尾部文本 */
function tailOf(lines: string[], count: number): string[] {
	return count >= lines.length ? lines : lines.slice(lines.length - count);
}

/** 取头部文本 */
function headOf(lines: string[], count: number): string[] {
	return count >= lines.length ? lines : lines.slice(0, count);
}

/** 限制文本总量（按字符） */
function clampText(text: string, maxChars: number, head: boolean): string {
	if (text.length <= maxChars) return text;
	return head ? text.slice(0, maxChars) : text.slice(text.length - maxChars);
}

/**
 * 创建模块日志缓冲区。
 * @param options 选项
 * @returns 缓冲区
 */
export function createModuleLog(options: ModuleLogOptions = {}): ModuleLog {
	const maxEntries = Math.max(1, Math.floor(options.maxEntries ?? MODULE_LOG_DEFAULT_ENTRIES));
	const maxMessageChars = Math.max(1, Math.floor(options.maxMessageChars ?? MODULE_LOG_DEFAULT_MESSAGE_CHARS));
	const maxTotalChars = Math.max(1, Math.floor(options.maxTotalChars ?? MODULE_LOG_DEFAULT_TOTAL_CHARS));
	const now = options.now ?? Date.now;
	const entries: ModuleLogEntry[] = [];
	let totalChars = 0;
	let nextSeq = 0;

	/** 按总量淘汰最旧条目 */
	const trim = (): void => {
		while (entries.length > maxEntries || (totalChars > maxTotalChars && entries.length > 1)) {
			const removed = entries.shift();
			if (!removed) break;
			totalChars -= removed.message.length;
		}
	};

	return {
		append: (level: ModuleLogLevel, message: string): void => {
			nextSeq += 1;
			const safe = redactModuleLogMessage(message);
			const clamped = clampMessage(safe, Math.min(maxMessageChars, maxTotalChars));
			entries.push({ seq: nextSeq, at: now(), level, message: clamped });
			totalChars += clamped.length;
			trim();
		},
		entries: () => entries.map((entry) => ({ ...entry })),
		text: (query: ModuleLogQuery): string => {
			const count = Math.max(1, Math.floor(query.lines));
			let lines = entries.map(formatLine);
			if (query.grep !== undefined && query.grep !== '') {
				const keyword = query.grep;
				lines = lines.filter((line) => line.includes(keyword));
			}
			const selected = query.head ? headOf(lines, count) : tailOf(lines, count);
			// 为末尾换行预留一个字符，保证返回文本不超过总量上限。
			const text = clampText(selected.join('\n'), Math.max(0, maxTotalChars - 1), query.head);
			return text === '' ? '' : `${text}\n`;
		},
		readSince: (cursor: number): { text: string; cursor: number } => {
			const start = Number.isFinite(cursor) ? Math.max(0, Math.floor(cursor)) : 0;
			const fresh = entries.filter((entry) => entry.seq > start).map(formatLine);
			const text = clampText(fresh.join('\n'), Math.max(0, maxTotalChars - 1), true);
			return { text: text === '' ? '' : `${text}\n`, cursor: nextSeq };
		},
		nextCursor: () => nextSeq,
		size: () => entries.length,
	};
}

/**
 * 把缓冲区包装成模块可用的写入器。
 * @param log 缓冲区
 * @returns 写入器
 */
export function createModuleLogger(log: ModuleLog): ModuleLogger {
	return {
		info: (message: string) => log.append('info', message),
		warn: (message: string) => log.append('warn', message),
		error: (message: string) => log.append('error', message),
	};
}
