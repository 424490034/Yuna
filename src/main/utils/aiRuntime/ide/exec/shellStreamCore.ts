/**
 * shellStreamCore — shell 输出的行缓冲增量流。
 *
 * 长构建/测试输出按到达顺序切分为完整行，节流后以批次回调交给上层
 * （进度提示、后台通知等），避免每个字节块都触发一次投递。
 * 行缓冲与批次都设上限：生产者持续高速输出时只丢最早的行并累计
 * omittedLines，保证内存有界且尾部内容始终可见。
 */

import { Deque } from '@deepseek-ai/dsh-deque';
import { decodeShellOutput } from '../../core/textEncoding';

/** 输出通道 */
export type ShellStreamChannel = 'stdout' | 'stderr';

/** 单批增量（一条 update） */
export interface ShellStreamUpdate {
	/** 输出通道 */
	stream: ShellStreamChannel;
	/** 本批行文本（以换行连接，末尾带换行） */
	text: string;
	/** 本批完整行数 */
	lineCount: number;
	/** 本批因上限被丢弃的行数 */
	omittedLines: number;
	/** 本批是否包含因超长被截断的行 */
	truncated: boolean;
}

/** 定时器句柄 */
export interface ShellStreamTimer {
	/** 取消定时器 */
	cancel(): void;
}

/** 定时器注入（测试可手动推进） */
export interface ShellStreamScheduler {
	/**
	 * 延迟执行一次。
	 * @param run 回调
	 * @param ms 延迟毫秒
	 * @returns 可取消句柄
	 */
	schedule(run: () => void, ms: number): ShellStreamTimer;
}

/** 默认定时器（真实时钟） */
const DEFAULT_SCHEDULER: ShellStreamScheduler = {
	schedule(run: () => void, ms: number): ShellStreamTimer {
		const timer = setTimeout(run, ms);
		timer.unref?.();
		return { cancel: () => clearTimeout(timer) };
	},
};

/** 默认批次间隔（毫秒） */
export const SHELL_STREAM_FLUSH_MS = 100;
/** 默认单批最大行数 */
export const SHELL_STREAM_MAX_LINES = 100;
/** 默认单批最大字符数 */
export const SHELL_STREAM_MAX_BATCH_CHARS = 8 * 1024;
/** 默认待投递行缓冲最大字符数 */
export const SHELL_STREAM_MAX_PENDING_CHARS = 8 * 1024;
/** 默认单行最大字符数 */
export const SHELL_STREAM_MAX_LINE_CHARS = 2_000;
/** 默认未换行残片最大字节数（超限按半行投递，避免超长行吃满内存） */
export const SHELL_STREAM_MAX_PARTIAL_BYTES = 64 * 1024;

/** 行缓冲流选项 */
export interface ShellOutputStreamOptions {
	/** 输出通道 */
	stream: ShellStreamChannel;
	/** 批次投递回调 */
	onUpdate: (update: ShellStreamUpdate) => void;
	/** 批次间隔（毫秒） */
	flushIntervalMs?: number;
	/** 单批最大行数 */
	maxLinesPerUpdate?: number;
	/** 单批最大字符数 */
	maxCharsPerUpdate?: number;
	/** 待投递行缓冲最大字符数 */
	maxPendingChars?: number;
	/** 单行最大字符数 */
	maxLineChars?: number;
	/** 未换行残片最大字节数 */
	maxPartialBytes?: number;
	/** 行解码（缺省按 shell 输出编码嗅探） */
	decodeLine?: (bytes: Buffer) => string;
	/** 时钟注入（测试用） */
	now?: () => number;
	/** 定时器注入（测试用） */
	scheduler?: ShellStreamScheduler;
	/** 外部取消判定 */
	isCancelled?: () => boolean;
}

/** 行缓冲流统计 */
export interface ShellOutputStreamStats {
	/** 已投递批次数 */
	updates: number;
	/** 已投递行数 */
	deliveredLines: number;
	/** 因上限丢弃的行数 */
	droppedLines: number;
	/** 是否已取消 */
	cancelled: boolean;
}

/**
 * 行缓冲增量流：push 原始块，按行切分并节流投递。
 * 未换行残片保留到下一次 push 或 flush；超长残片按半行立即投递。
 */
export class ShellOutputStream {
	/** 输出通道 */
	private readonly stream: ShellStreamChannel;
	/** 批次投递回调 */
	private readonly onUpdate: (update: ShellStreamUpdate) => void;
	/** 批次间隔 */
	private readonly flushIntervalMs: number;
	/** 单批最大行数 */
	private readonly maxLinesPerUpdate: number;
	/** 单批最大字符数 */
	private readonly maxCharsPerUpdate: number;
	/** 待投递行缓冲最大字符数 */
	private readonly maxPendingChars: number;
	/** 单行最大字符数 */
	private readonly maxLineChars: number;
	/** 未换行残片最大字节数 */
	private readonly maxPartialBytes: number;
	/** 行解码 */
	private readonly decodeLine: (bytes: Buffer) => string;
	/** 时钟 */
	private readonly now: () => number;
	/** 定时器 */
	private readonly scheduler: ShellStreamScheduler;
	/** 外部取消判定 */
	private readonly isCancelled: () => boolean;
	/** 未换行残片 */
	private partial: Buffer = Buffer.alloc(0);
	/** 待投递行 */
	private lines = new Deque<string>();
	/** 待投递字符数 */
	private pendingChars = 0;
	/** 待投递批次累计丢弃行数 */
	private omittedLines = 0;
	/** 待投递批次是否含截断行 */
	private truncated = false;
	/** 节流定时器 */
	private timer: ShellStreamTimer | undefined;
	/** 上次投递时刻 */
	private lastEmitAt = 0;
	/** 已投递批次数 */
	private updates = 0;
	/** 已投递行数 */
	private deliveredLines = 0;
	/** 累计丢弃行数 */
	private droppedLines = 0;
	/** 是否已取消 */
	private cancelled = false;

	constructor(options: ShellOutputStreamOptions) {
		this.stream = options.stream;
		this.onUpdate = options.onUpdate;
		this.flushIntervalMs = Math.max(0, options.flushIntervalMs ?? SHELL_STREAM_FLUSH_MS);
		this.maxLinesPerUpdate = Math.max(1, options.maxLinesPerUpdate ?? SHELL_STREAM_MAX_LINES);
		this.maxCharsPerUpdate = Math.max(1, options.maxCharsPerUpdate ?? SHELL_STREAM_MAX_BATCH_CHARS);
		this.maxPendingChars = Math.max(1, options.maxPendingChars ?? SHELL_STREAM_MAX_PENDING_CHARS);
		this.maxLineChars = Math.max(1, options.maxLineChars ?? SHELL_STREAM_MAX_LINE_CHARS);
		this.maxPartialBytes = Math.max(1, options.maxPartialBytes ?? SHELL_STREAM_MAX_PARTIAL_BYTES);
		this.decodeLine = options.decodeLine ?? decodeShellOutput;
		this.now = options.now ?? (() => Date.now());
		this.scheduler = options.scheduler ?? DEFAULT_SCHEDULER;
		this.isCancelled = options.isCancelled ?? (() => false);
	}

	/**
	 * 追加一段原始输出（字符串按 UTF-8 还原为字节后处理）。
	 * @param chunk 原始块
	 */
	push(chunk: Buffer | string): void {
		if (this.cancelled || this.isCancelled()) {
			return;
		}
		const bytes = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
		if (bytes.length === 0) {
			return;
		}
		let start = 0;
		for (;;) {
			const newline = bytes.indexOf(10, start);
			if (newline < 0) {
				break;
			}
			const segment = bytes.subarray(start, newline);
			const merged = this.partial.length > 0 ? Buffer.concat([this.partial, segment]) : segment;
			this.partial = Buffer.alloc(0);
			this.appendLine(merged);
			start = newline + 1;
		}
		if (start < bytes.length) {
			const rest = bytes.subarray(start);
			this.partial = this.partial.length > 0 ? Buffer.concat([this.partial, rest]) : Buffer.from(rest);
			if (this.partial.length >= this.maxPartialBytes) {
				// info 超长未换行残片按半行投递：避免单行无限累积
				this.appendLine(this.partial, true);
				this.partial = Buffer.alloc(0);
			}
		}
		this.maybeEmit();
	}

	/** 立即投递剩余内容（含未换行残片） */
	flush(): void {
		this.cancelTimer();
		if (this.cancelled || this.isCancelled()) {
			return;
		}
		if (this.partial.length > 0) {
			this.appendLine(this.partial);
			this.partial = Buffer.alloc(0);
		}
		while (this.lines.size > 0) {
			this.emit();
		}
	}

	/** 取消：清空缓冲，后续 push 不再投递 */
	cancel(): void {
		this.cancelled = true;
		this.cancelTimer();
		this.partial = Buffer.alloc(0);
		this.lines.clear();
		this.pendingChars = 0;
		this.omittedLines = 0;
		this.truncated = false;
	}

	/** 当前统计 */
	stats(): ShellOutputStreamStats {
		return {
			updates: this.updates,
			deliveredLines: this.deliveredLines,
			droppedLines: this.droppedLines,
			cancelled: this.cancelled,
		};
	}

	/** 把一行（可能是半行）加入待投递缓冲并裁剪超长/超量 */
	private appendLine(bytes: Buffer, partial = false): void {
		const text = this.clipLine(this.decodeLine(bytes));
		if (partial) {
			this.truncated = true;
		}
		this.lines.pushBack(text);
		this.pendingChars += text.length + 1;
		this.trimPending();
		// info 容量达到单批上限立即投递，避免大块输出在解析阶段被裁剪丢弃
		if (this.lines.size >= this.maxLinesPerUpdate || this.pendingChars >= this.maxCharsPerUpdate) {
			this.emit();
		}
	}

	/** 单行裁剪到上限（超长标记截断） */
	private clipLine(text: string): string {
		const normalized = text.endsWith('\r') ? text.slice(0, -1) : text;
		if (normalized.length <= this.maxLineChars) {
			return normalized;
		}
		this.truncated = true;
		return normalized.slice(0, this.maxLineChars);
	}

	/** 待投递行超量时丢弃最早的行（保留最新尾部） */
	private trimPending(): void {
		while (
			(this.lines.size > this.maxLinesPerUpdate * 4 || this.pendingChars > this.maxPendingChars) &&
			this.lines.size > 0
		) {
			const dropped = this.lines.popFront();
			this.pendingChars -= (dropped?.length ?? 0) + 1;
			this.omittedLines += 1;
			this.droppedLines += 1;
		}
	}

	/** 按时间或容量决定是否投递，并安排下一次节流 */
	private maybeEmit(): void {
		if (this.lines.size === 0) {
			return;
		}
		// info 循环投递到不再满足容量条件，避免大块输出递归过深
		while (this.lines.size > 0 && this.isEmitDue()) {
			this.emit();
		}
		if (this.lines.size > 0 && !this.timer) {
			this.timer = this.scheduler.schedule(() => {
				this.timer = undefined;
				this.maybeEmit();
			}, this.flushIntervalMs);
		}
	}

	/** 当前是否满足立即投递条件 */
	private isEmitDue(): boolean {
		if (this.lines.size === 0) {
			return false;
		}
		const dueByTime = this.now() - this.lastEmitAt >= this.flushIntervalMs;
		const dueBySize =
			this.lines.size >= this.maxLinesPerUpdate || this.pendingChars >= this.maxCharsPerUpdate;
		return dueByTime || dueBySize;
	}

	/** 投递当前批次（单批最多 maxLinesPerUpdate 行） */
	private emit(): void {
		if (this.lines.size === 0) {
			return;
		}
		const batchLines: string[] = [];
		let emittedChars = 0;
		while (batchLines.length < this.maxLinesPerUpdate && this.lines.size > 0) {
			const line = this.lines.popFront();
			if (line === undefined) {
				continue;
			}
			batchLines.push(line);
			emittedChars += line.length + 1;
		}
		const omitted = this.omittedLines;
		let truncated = this.truncated;
		let text = batchLines.join('\n');
		if (text.length > this.maxCharsPerUpdate) {
			text = text.slice(0, this.maxCharsPerUpdate);
			truncated = true;
		}
		this.pendingChars = Math.max(0, this.pendingChars - emittedChars);
		this.omittedLines = 0;
		this.truncated = false;
		this.lastEmitAt = this.now();
		this.updates += 1;
		this.deliveredLines += batchLines.length;
		try {
			this.onUpdate({
				stream: this.stream,
				text: `${text}\n`,
				lineCount: batchLines.length,
				omittedLines: omitted,
				truncated,
			});
		} catch {
			// info 订阅者异常不得影响命令执行与最终结果
		}
	}

	/** 取消节流定时器 */
	private cancelTimer(): void {
		this.timer?.cancel();
		this.timer = undefined;
	}
}
