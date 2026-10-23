/**
 * toolCallHistoryCore — 工具调用历史规范化（跨供应商重放 400 防护）
 *
 * 供应商对历史 tool-call id 的重放校验差异极大：Anthropic 严格
 * `^[a-zA-Z0-9_-]{1,64}$`；Responses 复合 id（callId|itemId）在跨端重放时
 * 按管道折叠易碰撞。此处集中纯函数：非法 id 规范化、重复 id _dupN 去重
 * （toolResult 侧 FIFO 同步重写）、坏工具（空 id）连同配对结果剔除。
 */

import type { LanguageModelV3Prompt } from '@ai-sdk/provider';

/** 最严格重放端点接受的工具 id 上限（Anthropic 64 字符硬约束） */
export const MAX_TOOL_CALL_ID_LENGTH = 64;

/** 合法工具 id 形态（Anthropic 严格契约） */
const TOOL_CALL_ID_PATTERN = new RegExp(`^[a-zA-Z0-9_-]{1,${MAX_TOOL_CALL_ID_LENGTH}}$`);

/** Responses 复合 id 的 item 分量前缀（`callId|fc_item123` 形态识别用） */
const RESPONSES_ITEM_PREFIX = 'fc_';

/** 非法字符替换为下划线并钳制上限 */
export function normalizeToolCallId(id: string, maxLength = MAX_TOOL_CALL_ID_LENGTH): string {
	return id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, maxLength);
}

/** id 是否已满足严格契约（快速路径判定） */
export function isValidToolCallId(id: string | undefined): boolean {
	return typeof id === 'string' && TOOL_CALL_ID_PATTERN.test(id);
}

/**
 * Responses 复合 id（callId|itemId）提取 call 分量。
 * 仅当 item 分量呈 Responses item id 形态（fc_ 前缀）才视为复合 id；
 * 普通非法字符（如 `call|a`）走字符替换而非分量拆分。
 */
export function responsesCallComponent(id: string): string {
	const sep = id.indexOf('|');
	if (sep > 0 && id.slice(sep + 1).startsWith(RESPONSES_ITEM_PREFIX)) {
		return id.slice(0, sep);
	}
	return id;
}

/** 规范化历史重放 id：复合 id 先取 call 分量，再非法字符替换与钳制 */
function normalizeReplayId(id: string): string {
	return normalizeToolCallId(responsesCallComponent(id));
}

/** 从消息 content 识别工具调用块（宽容形态判定） */
function isToolCallPart(part: unknown): boolean {
	return !!part && typeof part === 'object' && (part as { type?: unknown }).type === 'tool-call';
}

/** 从消息 content 识别工具结果块 */
function isToolResultPart(part: unknown): boolean {
	return !!part && typeof part === 'object' && (part as { type?: unknown }).type === 'tool-result';
}

function partToolCallId(part: unknown): string {
	const record = part as Record<string, unknown>;
	return typeof record.toolCallId === 'string' ? record.toolCallId : '';
}

/** 重写计划条目：原始 id → 终态 id（坏条目 finalId 为空表示剔除） */
interface RewriteEntry {
	original: string;
	finalId: string;
	bad: boolean;
}


/**
 * 清洗工具调用历史（整条 prompt 级纯函数）：
 * - 快速路径：全部 id 合法且无重复 → 原引用返回（零拷贝）；
 * - 非法 id → 规范化（Responses 复合 id 取 call 分量）并同步重写配对 tool-result；
 * - 同历史重复 id → `_dupN` 后缀去重，result 侧按 per-id FIFO 队列同步重写；
 * - 空 id 的坏工具调用/结果 → 剔除（重放必 400，宁缺毋错）。
 */
export function sanitizeToolCallHistory(
	prompt: LanguageModelV3Prompt
): LanguageModelV3Prompt {
	// info 第一遍：判定是否需要处理 + 构建按出现顺序的重写计划
	let needsRewrite = false;
	const usedCanonical = new Set<string>();
	const dupCountByCanonical = new Map<string, number>();
	const rewrites: RewriteEntry[] = [];
	for (const message of prompt) {
		if (!Array.isArray(message.content)) {
			continue;
		}
		for (const part of message.content) {
			if (!isToolCallPart(part)) {
				continue;
			}
			const original = partToolCallId(part);
			const normalized = normalizeReplayId(original);
			if (!normalized) {
				rewrites.push({ original, finalId: '', bad: true });
				needsRewrite = true;
				continue;
			}
			if (!isValidToolCallId(original)) {
				needsRewrite = true;
			}
			if (usedCanonical.has(normalized)) {
				// info 同规范化 id 重复出现：_dupN 递增后缀（截断保底不超 64）
				const seq = (dupCountByCanonical.get(normalized) ?? 0) + 1;
				dupCountByCanonical.set(normalized, seq);
				const suffix = `_dup${seq}`;
				rewrites.push({
					original,
					finalId: normalized.slice(0, MAX_TOOL_CALL_ID_LENGTH - suffix.length) + suffix,
					bad: false,
				});
				needsRewrite = true;
				continue;
			}
			usedCanonical.add(normalized);
			dupCountByCanonical.set(normalized, 0);
			rewrites.push({ original, finalId: normalized, bad: false });
		}
	}
	if (!needsRewrite) {
		return prompt;
	}

	// info 第二遍：按 per-original FIFO 队列应用重写；调用侧与结果侧各一条队列
	// info （同一次出现的 original 相同、重写目标相同，分开消费避免调用/结果互相抢占）
	const callQueueByOriginal = new Map<string, RewriteEntry[]>();
	const resultQueueByOriginal = new Map<string, RewriteEntry[]>();
	for (const entry of rewrites) {
		for (const target of [callQueueByOriginal, resultQueueByOriginal]) {
			const queue = target.get(entry.original);
			if (queue) {
				queue.push(entry);
			} else {
				target.set(entry.original, [entry]);
			}
		}
	}
	/** 消费某原始 id 的下一个重写计划（无计划时按规范化直通） */
	function takeRewrite(
		queues: Map<string, RewriteEntry[]>,
		original: string
	): { finalId: string; bad: boolean } {
		const queue = queues.get(original);
		const entry = queue?.shift();
		if (entry) {
			return { finalId: entry.finalId, bad: entry.bad };
		}
		const normalized = normalizeReplayId(original);
		return { finalId: normalized, bad: !normalized };
	}

	const out: LanguageModelV3Prompt = [];
	for (const message of prompt) {
		if (!Array.isArray(message.content)) {
			out.push(message);
			continue;
		}
		let changed = false;
		const newContent: Array<unknown> = [];
		for (const part of message.content) {
			if (isToolCallPart(part) || isToolResultPart(part)) {
				const original = partToolCallId(part);
				const { finalId, bad } = takeRewrite(
					isToolCallPart(part) ? callQueueByOriginal : resultQueueByOriginal,
					original
				);
				if (bad) {
					// info 坏条目（空 id）剔除：调用与结果成对消失
					changed = true;
					continue;
				}
				if (finalId !== original) {
					changed = true;
					newContent.push({
						...(part as unknown as Record<string, unknown>),
						toolCallId: finalId,
					});
					continue;
				}
				newContent.push(part);
				continue;
			}
			newContent.push(part);
		}
		out.push(
			changed ? ({ ...message, content: newContent }) as LanguageModelV3Prompt[number] : message
		);
	}
	return out;
}
