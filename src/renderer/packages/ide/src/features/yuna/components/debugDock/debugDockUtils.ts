// info DAP Dock 纯工具：断点分组、栈帧定位文本、launch/attach 参数组装
// info 全部无副作用，便于单测；参数组装只保留非空字段

import type { DapBreakpointItem, DapStackFrame } from '../../../../../../agent-chat/src/apis/dap';
import type { DapLaunchFormValues } from './types';

/** 断点文件分组 */
export interface BreakpointFileGroup {
	/** 文件绝对路径 */
	file: string;
	/** 该文件下的断点 */
	items: DapBreakpointItem[];
}

/**
 * 按文件分组断点（保持首次出现顺序）。
 * @param items 断点列表
 */
export function groupBreakpointsByFile(items: DapBreakpointItem[]): BreakpointFileGroup[] {
	const groups = new Map<string, DapBreakpointItem[]>();
	for (const item of items) {
		const list = groups.get(item.file);
		if (list) {
			list.push(item);
		} else {
			groups.set(item.file, [item]);
		}
	}
	return [...groups.entries()].map(([file, groupItems]) => ({ file, items: groupItems }));
}

/**
 * 生成栈帧定位文本（路径:行:列，缺省字段省略）。
 * @param frame 栈帧
 */
export function formatFrameLocation(frame: DapStackFrame): string {
	const path = frame.source?.path ?? frame.source?.name ?? '';
	const line = frame.line !== undefined ? String(frame.line) : '';
	const column = frame.column !== undefined ? String(frame.column) : '';
	return [path, line, column].filter((part) => part !== '').join(':');
}

/** 将命令行参数文本按空白切分（过滤空串） */
export function parseLaunchArgs(raw: string | undefined): string[] {
	if (!raw) return [];
	return raw
		.split(/\s+/)
		.map((part) => part.trim())
		.filter((part) => part !== '');
}

/**
 * 组装 launch 参数（仅保留非空字段）。
 * @param values 表单值
 */
export function buildLaunchParams(values: DapLaunchFormValues): Record<string, unknown> {
	const params: Record<string, unknown> = { adapter: values.adapter };
	if (values.program) params.program = values.program;
	if (values.cwd) params.cwd = values.cwd;
	const args = parseLaunchArgs(values.args);
	if (args.length > 0) params.args = args;
	return params;
}

/**
 * 组装 attach 参数（仅保留非空字段）。
 * @param values 表单值
 */
export function buildAttachParams(values: DapLaunchFormValues): Record<string, unknown> {
	const params: Record<string, unknown> = { adapter: values.adapter };
	if (values.pid !== undefined) params.pid = values.pid;
	if (values.port !== undefined) params.port = values.port;
	if (values.host) params.host = values.host;
	return params;
}

/**
 * 生成变量树节点稳定 key（父路径 + 名称 + 引用，防同名重复）。
 * @param parentPath 父节点路径
 * @param name 节点名
 * @param reference 变量引用
 */
export function variableNodeKey(parentPath: string, name: string, reference: number): string {
	return `${parentPath}/${name}#${reference}`;
}
