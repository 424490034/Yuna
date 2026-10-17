/**
 * ideXdevCore 测试助手：构造测试设备实例与 scheme 常量。
 * 单独成文件以便测试与实现共用最小夹具（jest testPathIgnorePatterns 不含 helpers）。
 */
import type { XdevToolInstance } from './ideXdevCore';

/** 测试用内部 scheme 占位常量（供断言引用，避免魔法串漂移） */
export const IDE_URL_SCHEME = Promise.resolve('xd');

/**
 * 构造测试设备实例（缺省内置档、最小 memory_search schema）。
 * @param overrides 覆盖项
 * @returns 设备实例
 */
export function makeXdevTool(overrides?: {
	name?: string;
	description?: string;
	builtin?: boolean;
}): XdevToolInstance {
	const name = overrides?.name ?? 'memory_search';
	return {
		name,
		description: overrides?.description ?? '按文件名读取记忆正文',
		jsonSchema: {
			type: 'object',
			properties: { filename: { type: 'string', description: '记忆索引中的文件名' } },
			required: ['filename'],
		},
		execute: async (args) => ({
			text: `read memory: ${String((args as { filename?: string }).filename ?? '')}`,
			details: { echo: args },
		}),
		approvalTier: () => 'read',
	};
}
