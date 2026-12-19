/**
 * sessionPersistTrimCore — 会话持久化前置处理：超长字符串裁剪 + 签名块保留 +
 * 图片载荷 blob 外置（WS-AB AB5，落库写入前的最后一道变换）。
 *
 * 语义：
 * - 门控关闭（缺省）：入参原样返回（同一引用、零变换，行为 bit-identical）；
 * - 门控开启：递归裁剪超限字符串（附截断标记），签名/密文块整体保留
 *   （thinking 签名块、脱敏思考密文、签名键位——截断会破坏 provider 回放校验）；
 * - 图片载荷（base64/data URL）超阈值外置为 `blob://<sha256>` 引用，内容落 registry；
 * - 结构化助手载荷字符串（_asyncAssistant 信封）解析后逐块处理，签名思考块不裁。
 */

import * as path from 'node:path';

import { isBlobRef } from '../chat/attachmentRefTextCore';
import {
	BlobRegistry,
	blobStoreDirForSessionsRoot,
	resolveBlobExternalizationConfig,
} from '../chat/blobRegistryCore';
import { BlobTtlService } from '../chat/blobTtlCore';
import { isStructuredAssistantMessage, parseAgentAssistantPayload } from '../chat/structuredAssistantCore';
// info 属性读取容错：抛错 getter 降级为纯 JSON 投影，避免整会话停写
import { sanitizeSessionEntry } from './sessionEntrySerializeCore';

/** 超长字符串裁剪上限（字符数；落库行体积护栏） */
export const MAX_PERSIST_CHARS = 500_000;

/** 裁剪标记（读路径按此后缀识别历史裁剪产物） */
export const PERSIST_TRIM_NOTICE = '\n\n[会话持久化已截断超长内容]';

/** 图片载荷外置最小 base64 长度（跳过小图，避免无谓落盘） */
export const BLOB_EXTERNALIZE_MIN_CHARS = 1024;

/** TTL 机会清扫最小间隔（毫秒；落库热路径节流） */
const SWEEP_MIN_INTERVAL_MS = 10 * 60 * 1000;

/** 外置回调（注入式；返回 blob 引用，失败返回 null 保留原内容） */
export type ImageExternalizer = (data: string) => string | null;

/** 前置处理选项 */
export interface SessionPersistTrimOptions {
	/** 会话文件路径（派生 blob 存储目录；缺省不做图片外置） */
	sessionFile?: string;
	/** 注入覆盖启用判定（缺省读设置域，缺省关闭） */
	enabled?: boolean;
	/** 注入覆盖外置回调（缺省由 sessionFile 派生 registry） */
	externalizeImage?: ImageExternalizer;
}

/** 裁剪上下文（递归共享） */
interface TrimContext {
	/** 外置回调（缺省不外置） */
	externalizeImage: ImageExternalizer | undefined;
}

/** 递归处理入口（key 为该节点在父对象中的键名，签名键判定用） */
function trimNode(value: unknown, key: string | undefined, ctx: TrimContext): unknown {
	if (value === null || typeof value !== 'object') {
		return trimString(value, key, ctx);
	}
	try {
		return trimObjectNode(value, key, ctx);
	} catch {
		// info 属性读取抛错（抛错 getter 等）：降级纯 JSON 投影后继续裁剪，不中断整会话落盘
		const safe = sanitizeSessionEntry(value);
		return safe === undefined ? undefined : trimNode(safe, key, ctx);
	}
}

/** 对象节点处理（正常路径；异常由 trimNode 统一降级） */
function trimObjectNode(value: object, key: string | undefined, ctx: TrimContext): unknown {
	// info 签名/密文块整体保留：截断会破坏 provider 回放校验（签名失配 400 / 密文不可解）
	if (isSignedBlock(value)) {
		return value;
	}
	if (Array.isArray(value)) {
		let changed = false;
		const next = value.map((item) => {
			const newItem = trimNode(item, key, ctx);
			if (newItem !== item) {
				changed = true;
			}
			return newItem;
		});
		return changed ? next : value;
	}
	const externalized = tryExternalizeImagePayload(value, ctx);
	if (externalized !== null) {
		return externalized;
	}
	let changed = false;
	const next: Record<string, unknown> = {};
	for (const [childKey, childValue] of Object.entries(value as Record<string, unknown>)) {
		const newChild = trimNode(childValue, childKey, ctx);
		if (newChild !== childValue) {
			changed = true;
		}
		next[childKey] = newChild;
	}
	return changed ? next : value;
}

/** 裁剪单条字符串（超限保留头部 + 截断标记；签名键豁免；载荷字符串降级逐块处理） */
function trimString(value: unknown, key: string | undefined, ctx: TrimContext): unknown {
	if (typeof value !== 'string') {
		return value;
	}
	if (isStructuredAssistantMessage(value)) {
		return trimAssistantPayloadString(value, ctx);
	}
	if (value.length <= MAX_PERSIST_CHARS) {
		return value;
	}
	// info 防御豁免：签名键位到达此处（未知载体形态）同样不裁，截断必产生失效签名
	if (key === 'signature' || key === 'thinkingSignature' || key === 'redactedData' || key === 'encrypted_content') {
		return value;
	}
	const limit = Math.max(0, MAX_PERSIST_CHARS - PERSIST_TRIM_NOTICE.length);
	return `${value.slice(0, limit)}${PERSIST_TRIM_NOTICE}`;
}

/** 判定签名/密文块：thinking 块携带签名或脱敏密文、reasoning 块携带 encrypted_content */
function isSignedBlock(value: object): boolean {
	const record = value as Record<string, unknown>;
	const type = record.type;
	if (type !== 'thinking' && type !== 'reasoning') {
		return false;
	}
	const hasSignature = typeof record.signature === 'string' && record.signature.length > 0;
	const hasRedacted = typeof record.redactedData === 'string' && record.redactedData.length > 0;
	const hasEncrypted = typeof record.encrypted_content === 'string' && record.encrypted_content.length > 0;
	return hasSignature || hasRedacted || hasEncrypted;
}

/**
 * 尝试外置图片载荷（图片块 data 字段 / 结构化结果 source.data 两种形态）。
 * 命中返回替换后的新对象；未命中返回 null（继续常规递归）。
 */
function tryExternalizeImagePayload(value: object, ctx: TrimContext): object | null {
	const record = value as Record<string, unknown>;
	if (record.type !== 'image' || !ctx.externalizeImage) {
		return null;
	}
	// info 形态一：图片块 data 字段（base64 或 http 地址）
	if (typeof record.data === 'string') {
		const ref = externalizeOne(record.data, ctx);
		if (ref) {
			return { ...record, data: ref };
		}
	}
	// info 形态二：结构化结果图片块 source.data（base64）
	const source = record.source;
	if (source && typeof source === 'object' && !Array.isArray(source)) {
		const sourceRecord = source as Record<string, unknown>;
		if (typeof sourceRecord.data === 'string') {
			const ref = externalizeOne(sourceRecord.data, ctx);
			if (ref) {
				return { ...record, source: { ...sourceRecord, data: ref } };
			}
		}
	}
	return null;
}

/** 单段数据外置：data URL 按原文寻址、裸 base64 按解码字节寻址；已是引用/地址或小体量跳过 */
function externalizeOne(data: string, ctx: TrimContext): string | null {
	if (isBlobRef(data) || /^(https?:\/\/)/i.test(data)) {
		return null;
	}
	if (data.length < BLOB_EXTERNALIZE_MIN_CHARS) {
		return null;
	}
	if (data.startsWith('data:image/')) {
		return ctx.externalizeImage?.(data) ?? null;
	}
	if (!/^[A-Za-z0-9+/=\s]+$/.test(data)) {
		return null;
	}
	return ctx.externalizeImage?.(data) ?? null;
}

/** 结构化助手载荷字符串处理：解析 → 逐块裁剪 → 有变化才重序列化 */
function trimAssistantPayloadString(text: string, ctx: TrimContext): string {
	const payload = parseAgentAssistantPayload(text);
	if (!payload) {
		// info 畸形载荷：按普通字符串裁剪（读路径有修复性解析兜底）
		return trimPlainString(text);
	}
	let changed = false;
	const parts = payload.parts.map((part) => {
		const next = trimNode(part, undefined, ctx);
		if (next !== part) {
			changed = true;
			return next as typeof part;
		}
		return part;
	});
	let reasoning = payload.reasoning;
	if (Array.isArray(reasoning)) {
		const reasoningBlocks = reasoning;
		const nextReasoning = reasoningBlocks.map((block) => {
			// info 签名思考块在 isSignedBlock 分支整体保留，无签名块照常裁剪
			const next = trimNode(block, undefined, ctx);
			if (next !== block) {
				changed = true;
				return next as (typeof reasoningBlocks)[number];
			}
			return block;
		});
		reasoning = nextReasoning;
	}
	if (!changed) {
		return text;
	}
	return JSON.stringify({ ...payload, parts, ...(reasoning ? { reasoning } : {}) });
}

/** 普通超长字符串裁剪（保留头部 + 截断标记） */
function trimPlainString(value: string): string {
	if (value.length <= MAX_PERSIST_CHARS) {
		return value;
	}
	const limit = Math.max(0, MAX_PERSIST_CHARS - PERSIST_TRIM_NOTICE.length);
	return `${value.slice(0, limit)}${PERSIST_TRIM_NOTICE}`;
}

/** TTL 机会清扫节流锚点（进程级） */
let lastSweepAt = 0;

/** TTL 机会清扫（节流；失败静默，不影响落库主流程） */
function sweepIfDue(registry: BlobRegistry, ttlHours: number): void {
	const now = Date.now();
	if (now - lastSweepAt < SWEEP_MIN_INTERVAL_MS) {
		return;
	}
	lastSweepAt = now;
	try {
		new BlobTtlService({ registry, ttlMs: ttlHours * 60 * 60 * 1000 }).sweep();
	} catch {
		// info 清扫失败不影响落库
	}
}

/**
 * 会话持久化前置处理主入口（WS-AB AB5）。
 * 门控关闭时入参原样返回（bit-identical）；开启时裁剪 + 外置 + 机会清扫。
 * @param entries 待落盘 entry 序列
 * @param options 门控与外置注入
 * @returns 处理后的 entry 序列（无变化时为原数组引用）
 */
export function prepareEntriesForPersistence<T>(
	entries: readonly T[],
	options?: SessionPersistTrimOptions,
): T[] {
	const config = resolveBlobExternalizationConfig();
	const enabled = options?.enabled ?? config.enabled;
	if (!enabled) {
		return entries as T[];
	}
	const ctx: TrimContext = {
		externalizeImage:
			options?.externalizeImage ?? createRegistryExternalizer(options?.sessionFile, config.ttlHours),
	};
	let changed = false;
	const next = entries.map((entry) => {
		if (!entry || typeof entry !== 'object') {
			return entry;
		}
		try {
			let entryChanged = false;
			const result: Record<string, unknown> = {};
			for (const [childKey, childValue] of Object.entries(entry as Record<string, unknown>)) {
				const newChild = trimNode(childValue, childKey, ctx);
				if (newChild !== childValue) {
					entryChanged = true;
				}
				result[childKey] = newChild;
			}
			if (entryChanged) {
				changed = true;
				return result as unknown as T;
			}
			return entry;
		} catch {
			// info 顶层属性读取抛错：该条降级纯 JSON 投影后继续裁剪，同批其余 entry 不受影响
			const safe = sanitizeSessionEntry(entry);
			changed = true;
			return (safe === undefined ? entry : trimNode(safe, undefined, ctx)) as T;
		}
	});
	return changed ? next : (entries as T[]);
}

/** 由会话文件派生 registry 的外置回调（续期 + 节流清扫一并挂入） */
function createRegistryExternalizer(
	sessionFile: string | undefined,
	ttlHours: number,
): ImageExternalizer | undefined {
	if (!sessionFile) {
		return undefined;
	}
	// info blob 目录与会话根同口径派生（<会话根>/blobs），跨工作区共享去重
	const sessionsRoot = path.dirname(path.dirname(sessionFile));
	const registry = new BlobRegistry({ dir: blobStoreDirForSessionsRoot(sessionsRoot) });
	sweepIfDue(registry, ttlHours);
	return (data) => {
		const put = data.startsWith('data:image/') ? registry.putDataUrl(data) : registry.putBase64(data);
		return put ? put.ref : null;
	};
}
