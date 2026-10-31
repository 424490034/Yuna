/**
 * out:// 回复槽表与回复通道。
 *
 * 槽表承担 write-only 句柄的缓冲、超限与投递前丢弃语义：每次写入累积缓冲，
 * 超过 scheme 声明的写上限即标记溢出并丢弃已缓冲内容（EFBIG），溢出后的
 * 写入继续报 EFBIG；close 时溢出或空白文本不投递。回复通道承担 handler
 * 接受 + 用户回复回调的投递顺序与 finalize 槽消费。
 */
import * as fs from 'node:fs/promises';

import type { IdeUrlRouter } from '../ideUrlRouterCore';
import type { ResolveContext } from '../ideUrlRouterTypes';
import { UrlFsError, type PreparedReplySink, type UrlShellFinalizeResult } from './types';

/** 单个回复槽的缓冲状态 */
export interface UrlShellReplyRecord {
	/** 回复目标 URL */
	url: string;
	/** 累积缓冲（按写入顺序） */
	chunks: Buffer[];
	/** 当前累计字节数 */
	size: number;
	/** scheme 声明的写上限（UTF-8 字节）；缺省不限制 */
	maxBytes: number;
	/** 是否已超限（超限即整体丢弃） */
	overflowed: boolean;
}

/**
 * 回复槽表：按句柄号管理 write-only 缓冲。
 */
export class UrlShellReplySinkTable {
	/** 句柄号 → 回复槽 */
	readonly #sinks = new Map<number, UrlShellReplyRecord>();

	/** 下一个句柄号 */
	#nextHandle = 1;

	/**
	 * 开一个回复槽（只追加缓冲，初始为空）。
	 * @param url 回复目标 URL
	 * @param maxBytes 写上限（字节）
	 * @returns 句柄号
	 */
	open(url: string, maxBytes: number): number {
		const handle = this.#nextHandle;
		this.#nextHandle += 1;
		this.#sinks.set(handle, { url, chunks: [], size: 0, maxBytes, overflowed: false });
		return handle;
	}

	/**
	 * 读取句柄的回复槽。
	 * @param handle 句柄号
	 * @returns 回复槽；句柄不存在抛 EBADF
	 */
	require(handle: number): UrlShellReplyRecord {
		const record = this.#sinks.get(handle);
		if (!record) throw new UrlFsError('EBADF', `Bad file handle: ${handle}`);
		return record;
	}

	/**
	 * 向回复槽追加写入：超限即置溢出、清空缓冲并抛 EFBIG（整段回复不可用）。
	 * @param handle 句柄号
	 * @param data 写入字节
	 * @returns 本次写入字节数
	 * @throws UrlFsError 句柄无效抛 EBADF、超限抛 EFBIG
	 */
	write(handle: number, data: Uint8Array): number {
		const record = this.require(handle);
		// info 已溢出的槽继续拒绝（丢弃语义不回退）
		if (record.overflowed) {
			throw new UrlFsError('EFBIG', `Replies are capped at ${record.maxBytes} bytes: ${record.url}`);
		}
		if (record.size + data.length > record.maxBytes) {
			// info 截断的回复会被读成完整；溢出即整段丢弃
			record.overflowed = true;
			record.chunks = [];
			throw new UrlFsError('EFBIG', `Replies are capped at ${record.maxBytes} bytes: ${record.url}`);
		}
		// info 写入方可能复用缓冲：入槽前复制
		record.chunks.push(Buffer.from(data));
		record.size += data.length;
		return data.length;
	}

	/**
	 * 关闭句柄并弹出回复槽（投递与否由调用方按溢出/空白判定）。
	 * @param handle 句柄号
	 * @returns 回复槽；句柄不存在抛 EBADF
	 */
	close(handle: number): UrlShellReplyRecord {
		const record = this.require(handle);
		this.#sinks.delete(handle);
		return record;
	}

	/**
	 * 当前打开的槽数（诊断用）。
	 * @returns 打开的回复槽数量
	 */
	get size(): number {
		return this.#sinks.size;
	}
}

/** 回复通道构造依赖 */
export interface UrlShellReplyChannelDeps {
	/** 路由器（handler 接受 + 回复档判定） */
	router: IdeUrlRouter;
	/** 调用会话解析上下文（中止判定 + cwd/session 穿透） */
	context: ResolveContext;
	/** 用户回复回调（缺省时 reply 档写不可达） */
	onReply?: (text: string) => void;
}

/**
 * out:// 回复通道：write-only 句柄 API + prepare 槽文件的 finalize 投递。
 *
 * 投递顺序固定：先经 scheme handler 接受（router.write），再交用户回复
 * 回调；空白、超限或轮次中止的文本一律不触达用户。
 */
export class UrlShellReplyChannel {
	/** 回复槽表 */
	readonly #sinks = new UrlShellReplySinkTable();
	/** 路由器 */
	readonly #router: IdeUrlRouter;
	/** 调用会话解析上下文 */
	readonly #context: ResolveContext;
	/** 用户回复回调 */
	readonly #onReply: ((text: string) => void) | undefined;

	/**
	 * @param deps 回复通道构造依赖
	 */
	constructor(deps: UrlShellReplyChannelDeps) {
		this.#router = deps.router;
		this.#context = deps.context;
		this.#onReply = deps.onReply;
	}

	/**
	 * 用户回复回调是否注入（reply 档写可达性）。
	 * @returns 注入时 true
	 */
	get replyEnabled(): boolean {
		return this.#onReply !== undefined;
	}

	/**
	 * 打开 write-only 句柄（档位门禁由调用方先执行）。
	 * @param url 回复目标 URL
	 * @param maxBytes 写上限（字节）
	 * @returns 句柄号
	 */
	open(url: string, maxBytes: number): number {
		return this.#sinks.open(url, maxBytes);
	}

	/**
	 * 向句柄追加写入（超限置溢出并抛 EFBIG）。
	 * @param handle 句柄号
	 * @param data 写入字节
	 * @returns 本次写入字节数
	 */
	write(handle: number, data: Uint8Array): number {
		return this.#sinks.write(handle, data);
	}

	/**
	 * 关闭句柄并投递缓冲文本（溢出/空白/中止不投递）。
	 * @param handle 句柄号
	 * @returns 实际投递成功时 true
	 */
	async close(handle: number): Promise<boolean> {
		const record = this.#sinks.close(handle);
		if (record.overflowed) return false;
		const text = record.chunks.map((chunk) => chunk.toString('utf8')).join('');
		if (text.trim().length === 0) return false;
		if (Buffer.byteLength(text, 'utf8') > record.maxBytes) return false;
		return this.deliver(record.url, text).catch(() => false);
	}

	/**
	 * 投递文本：先经 scheme handler 接受，再交用户回复回调。
	 * @param url 回复目标 URL
	 * @param text 回复文本
	 * @returns 投递成功时 true
	 */
	async deliver(url: string, text: string): Promise<boolean> {
		if (this.#context.signal?.aborted) return false;
		await this.#router.write(url, text, { cwd: this.#context.cwd, session: this.#context.session });
		this.#onReply?.(text);
		return true;
	}

	/**
	 * finalize 期消费 prepare 登记的回复槽：读取槽文件并按序投递。
	 * 超限槽整段丢弃并给 EFBIG 提示；取消态只清理不投递。
	 * @param sinks prepare 登记的回复槽清单
	 * @param cancelled 轮次是否已取消
	 * @returns 已投递回复与面向模型的提示
	 */
	async finalizeSinks(
		sinks: readonly PreparedReplySink[],
		cancelled: boolean,
	): Promise<UrlShellFinalizeResult> {
		const replies: string[] = [];
		const notices: string[] = [];
		for (const sink of sinks) {
			// info 轮次取消：回复不触达用户（中止即丢弃）
			if (cancelled) break;
			let text: string;
			try {
				text = await fs.readFile(sink.tempPath, 'utf8');
			} catch {
				// info 槽文件缺失（命令未写入）按空处理
				continue;
			}
			if (Buffer.byteLength(text, 'utf8') > sink.maxBytes) {
				// info 超限回复整段丢弃：截断会被读成完整回复
				const scheme = schemeOf(sink.url);
				notices.push(
					`error: ${scheme}:// replies are capped at ${sink.maxBytes} bytes (EFBIG); the reply was discarded`,
				);
				continue;
			}
			if (text.trim().length === 0) continue;
			try {
				if (await this.deliver(sink.url, text)) replies.push(text);
			} catch (error) {
				notices.push(`error: out:// reply delivery failed: ${messageOf(error)}`);
			}
		}
		return { replies, notices };
	}
}

/**
 * 从 URL 提取小写 scheme（错误文案用）。
 * @param url 层级 URL
 * @returns 小写 scheme
 */
function schemeOf(url: string): string {
	return /^([a-z][a-z0-9+.-]*):\/\//i.exec(url)?.[1].toLowerCase() ?? url;
}

/**
 * 取任意异常的可读消息。
 * @param error 任意异常
 * @returns 消息文本
 */
function messageOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/**
 * out:// 回复投递回调工厂：把回复通道的用户投递缝接到真实投递函数。
 *
 * 装配侧（命令执行链）用真实用户回复出口构造回调，注入会话 onReply；
 * 空白文本防御性拦截（回复通道已过滤，此处兜底防误投）。
 * @param onDeliver 真实投递函数（同步执行）
 * @returns 可注入会话的回复回调
 */
export function createOutReplyDeliverer(onDeliver: (text: string) => void): (text: string) => void {
	return (text: string) => {
		if (text.trim().length === 0) return;
		onDeliver(text);
	};
}