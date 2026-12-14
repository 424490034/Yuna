/**
 * 设备调用（xd://）派生
 *
 * 优先从工具渲染细节的 xdev 字段读取，其次由 read/write 的 xd:// 路径派生，
 * 供共享工具卡渲染设备专属卡。
 */

import type { ChatUiXdevDispatch } from './types';

/** 读取对象数组型参数 */
function readArgs(value: unknown): Record<string, unknown> | undefined {
	return value && typeof value === 'object' && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;
}

/**
 * 从工具渲染细节中提取设备调用元数据
 * @param detail 工具渲染细节
 * @returns 设备调用数据；非设备调用返回 null
 */
export function extractXdevFromDetail(detail: unknown): ChatUiXdevDispatch | null {
	if (!detail || typeof detail !== 'object') {
		return null;
	}
	const raw = (detail as { xdev?: unknown }).xdev;
	if (!raw || typeof raw !== 'object') {
		return null;
	}
	const shaped = raw as Record<string, unknown>;
	if (typeof shaped.tool !== 'string' || shaped.tool === '') {
		return null;
	}
	if (shaped.mode !== 'execute' && shaped.mode !== 'help') {
		return null;
	}
	const args = readArgs(shaped.args);
	const tier =
		shaped.tier === 'read' || shaped.tier === 'write' || shaped.tier === 'exec'
			? shaped.tier
			: undefined;
	return {
		tool: shaped.tool,
		mode: shaped.mode,
		...(args ? { args } : {}),
		...(tier ? { tier } : {}),
		...(shaped.readOnlyHint === true ? { readOnlyHint: true } : {}),
	};
}

/**
 * 由工具调用参数派生设备调用（read/write 的 xd:// 路径）
 * @param name 工具名
 * @param args 工具入参
 * @returns 设备调用数据；非设备调用返回 null
 */
export function deriveXdevFromCall(name: string | undefined, args: unknown): ChatUiXdevDispatch | null {
	if (name !== 'read' && name !== 'write') {
		return null;
	}
	const record = readArgs(args);
	if (!record) {
		return null;
	}
	const rawPath = typeof record.path === 'string' ? record.path : '';
	if (!/^xd:\/\//i.test(rawPath)) {
		return null;
	}
	const rest = rawPath.replace(/^xd:\/\//i, '').trim();
	if (name === 'read') {
		return { tool: rest || 'xd://', mode: 'help' };
	}
	const content = typeof record.content === 'string' ? record.content : '';
	if (/^\s*(\?|help)?\s*$/i.test(content)) {
		return { tool: rest, mode: 'help' };
	}
	let parsed: Record<string, unknown> | undefined;
	try {
		const value = JSON.parse(content) as unknown;
		parsed = readArgs(value);
	} catch {
		// 非 JSON：保持执行态，入参缺省
	}
	return { tool: rest, mode: 'execute', ...(parsed ? { args: parsed } : {}) };
}

/**
 * 解析设备调用：先读渲染细节，再从工具调用派生
 * @param detail 工具渲染细节
 * @param name 工具名
 * @param args 工具入参
 * @returns 设备调用数据或 null
 */
export function resolveXdev(
	detail: unknown,
	name: string | undefined,
	args: unknown,
): ChatUiXdevDispatch | null {
	return extractXdevFromDetail(detail) ?? deriveXdevFromCall(name, args);
}
