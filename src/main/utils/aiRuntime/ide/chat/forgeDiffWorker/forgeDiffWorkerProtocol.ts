/**
 * forge diff worker 协议：主线程与解析线程共享的消息形状与阈值常量。
 *
 * 设计：
 * - 大于阈值或流式落盘的 diff 在独立线程解析并把缓存行写回 SQLite；
 * - 主线程只接收文件切片（不回收整份 unified diff），避免大对象二次序列化；
 * - worker 不可用/写入失败由客户端同进程回退（解析 + 主进程连接写回）。
 */
import type { ForgeDiffFile } from '../ideForgeDiffParseCore';

/** worker 入口产物文件名（与主进程 bundle 同目录） */
export const FORGE_DIFF_WORKER_ENTRY_FILE = 'forgeDiffWorkerEntry.js';

/** diff 流式落盘字节上限（超过即降级文件级摘要） */
export const FORGE_DIFF_STREAM_MAX_BYTES = 64 * 1024 * 1024;

/** 触发 worker 解析的最小 diff 字符数（低于阈值同进程解析更快） */
export const FORGE_DIFF_WORKER_THRESHOLD_CHARS = 160_000;

/** diff 来源：内存文本或流式落盘文件（worker 自行读取文件） */
export type ForgeDiffWorkerSource =
	| { kind: 'text'; text: string }
	| { kind: 'file'; filePath: string };

/** 缓存行写回描述（worker 只做 INSERT OR REPLACE） */
export interface ForgeDiffWorkerCacheWrite {
	/** 缓存库路径 */
	dbPath: string;
	/** 凭据指纹键 */
	authKey: string;
	/** 仓库引用 */
	repo: string;
	/** 行类别 */
	kind: string;
	/** issue/PR 编号或 MR iid */
	number: number;
	/** 行是否含评论 */
	includeComments: boolean;
	/** 抓取时刻 */
	fetchedAt: number;
	/** 行来源页面地址 */
	sourceUrl?: string;
}

/** worker 启动数据 */
export interface ForgeDiffWorkerData {
	/** diff 来源 */
	source: ForgeDiffWorkerSource;
	/** 可选：解析完成后写回的缓存行 */
	cacheWrite?: ForgeDiffWorkerCacheWrite;
}

/** worker 回传消息 */
export type ForgeDiffWorkerMessage =
	| {
			ok: true;
			/** 文件切片清单 */
			files: ForgeDiffFile[];
			/** 缓存行是否写入成功（无 cacheWrite 时为 false） */
			wrote: boolean;
			/** 解析到的 diff 字符数（诊断/断言用） */
			renderedLength: number;
	  }
	| { ok: false; error: string };
