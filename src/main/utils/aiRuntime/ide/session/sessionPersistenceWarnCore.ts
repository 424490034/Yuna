/**
 * 会话持久化告警：序列化降级、前置处理失败与 header 损坏的可观测输出。
 *
 * 口径：
 * - 同一类错误按种类去重，避免每次追加都刷屏；
 * - 告警只包含 entry 标识、错误类别与降级结论，不输出被解析的原始内容；
 * - 去重表有界，超出上限后清空重来。
 */

import { basename } from 'node:path';

import { aiLogger } from '../../../logger';

/** 去重表上限（超出后清空，防止长进程无限增长） */
const MAX_WARN_KEYS = 200;

/** 已告警过的错误种类键 */
const warnedKeys = new Set<string>();

/** 同一类错误只告警一次（键为错误种类） */
function warnOnce(key: string, message: string): void {
	if (warnedKeys.has(key)) {
		return;
	}
	if (warnedKeys.size >= MAX_WARN_KEYS) {
		warnedKeys.clear();
	}
	warnedKeys.add(key);
	aiLogger.warn(message);
}

/** 提取 entry 的 id 与 kind（非对象给占位值，供日志定位） */
export function describeEntryIdentity(entry: unknown): { entryId: string; kind: string } {
	const shaped = (entry !== null && typeof entry === 'object' ? entry : {}) as {
		id?: unknown;
		kind?: unknown;
	};
	return {
		entryId: typeof shaped.id === 'string' ? shaped.id : '<unknown>',
		kind: typeof shaped.kind === 'string' ? shaped.kind : '<unknown>',
	};
}

/** 归一错误原因（限制长度，避免日志被超长内容撑爆） */
export function describeErrorReason(error: unknown): string {
	const raw = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
	return raw.slice(0, 200);
}

/** 序列化降级/跳过告警（按 kind + 错误类别去重） */
export function warnEntrySerializeFailure(input: {
	/** 失败的 entry */
	entry: unknown;
	/** 失败原因 */
	reason: string;
	/** 降级结论 */
	outcome: 'degraded' | 'skipped';
}): void {
	const { entryId, kind } = describeEntryIdentity(input.entry);
	const errorClass = input.reason.split(':')[0]?.slice(0, 40) || 'unknown';
	warnOnce(
		`serialize|${kind}|${errorClass}`,
		`[ide-agent] 会话 entry 序列化降级（${input.outcome}）：entryId=${entryId}, kind=${kind}, reason=${input.reason}`,
	);
}

/** 持久化前置处理失败告警（按会话文件去重；降级为原样写入） */
export function warnPrepareEntriesFailure(input: { file: string; reason: string }): void {
	warnOnce(
		`prepare|${input.file}`,
		`[ide-agent] 会话持久化前置处理失败，已按原样写入：session=${basename(input.file)}, reason=${input.reason}`,
	);
}

/** header 损坏降级告警（按会话文件去重；不输出原始 header 内容） */
export function warnDamagedSessionHeader(input: { file: string; reason: string }): void {
	warnOnce(
		`header|${input.file}`,
		`[ide-agent] 会话 header 解析失败，已降级读取：session=${basename(input.file, '.jsonl')}, reason=${input.reason}`,
	);
}
