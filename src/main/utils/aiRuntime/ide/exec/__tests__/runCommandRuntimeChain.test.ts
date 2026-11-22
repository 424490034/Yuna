/**
 * run_command 运行时链路契约：工具命令优先、内建次之、未接管回退真实 shell。
 *
 * 执行顺序与 run_command 主链路一致；审批在工具命令执行点判定，
 * 内建命令沿用外层 run_command 审批门，取消/超时由内建运行时映射。
 */
import type { XdevState, XdevToolInstance } from '../../chat/ideXdevCore';
import {
	clearToolCommandDispatchRecords,
	runToolCommandLine,
	takeToolCommandDispatches,
} from '../../chat/ideToolCommandShellCore';
import { runCommandBuiltin } from '../runCommandBuiltinCore';

/**
 * 构造测试设备。
 * @param options 设备覆盖项
 * @returns 设备实例
 */
function makeTool(options: {
	name: string;
	tier?: 'read' | 'write' | 'exec';
	run: () => Promise<void>;
}): XdevToolInstance {
	return {
		name: options.name,
		description: `${options.name} 描述`,
		jsonSchema: { type: 'object', properties: {}, required: [] },
		approvalTier: () => options.tier ?? 'read',
		execute: async () => {
			await options.run();
			return { text: `${options.name}-ok` };
		},
	};
}

/**
 * 构造挂载状态。
 * @param tools 设备列表
 * @returns 挂载状态
 */
function makeState(tools: XdevToolInstance[]): XdevState {
	const map = new Map(tools.map((tool) => [tool.name, tool] as const));
	return {
		tools: map,
		mountedNames: new Set(map.keys()),
		builtInNames: new Set(map.keys()),
		isActive: () => false,
	};
}

afterEach(() => {
	clearToolCommandDispatchRecords();
});

describe('run_command 运行时链路', () => {
	it('工具命令按自身审批档位放行并记录输出', async () => {
		const calls: string[] = [];
		const state = makeState([
			makeTool({
				name: 'demo',
				tier: 'write',
				run: async () => {
					calls.push('run');
				},
			}),
		]);
		const approvals: string[] = [];
		const result = await runToolCommandLine({
			command: 'demo',
			state,
			cwd: process.cwd(),
			toolCallId: 'chain-allow',
			approve: async (request) => {
				approvals.push(request.tier);
				return true;
			},
		});
		expect(result?.text).toBe('demo-ok');
		expect(calls).toEqual(['run']);
		expect(approvals).toEqual(['write']);
		expect(takeToolCommandDispatches('chain-allow')).toHaveLength(1);
	});

	it('工具命令审批拒绝时不执行且返回错误文本', async () => {
		const calls: string[] = [];
		const state = makeState([
			makeTool({
				name: 'demo',
				tier: 'exec',
				run: async () => {
					calls.push('run');
				},
			}),
		]);
		const result = await runToolCommandLine({
			command: 'demo',
			state,
			cwd: process.cwd(),
			toolCallId: 'chain-deny',
			approve: async () => false,
		});
		expect(calls).toEqual([]);
		expect(result?.exitCode).toBe(1);
		expect(result?.text).toContain('rejected');
		expect(takeToolCommandDispatches('chain-deny')[0]?.exitCode).toBe(1);
	});

	it('非工具命令交给内建运行时接管（echo）', async () => {
		const state = makeState([makeTool({ name: 'demo', run: async () => undefined })]);
		const toolResult = await runToolCommandLine({
			command: 'echo chain-builtin',
			state,
			cwd: process.cwd(),
		});
		expect(toolResult).toBeNull();
		const builtinResult = await runCommandBuiltin({
			command: 'echo chain-builtin',
			cwd: process.cwd(),
		});
		expect(builtinResult?.stdout).toBe('chain-builtin\n');
	});

	it('内建未接管时交回真实系统 shell', async () => {
		const state = makeState([makeTool({ name: 'demo', run: async () => undefined })]);
		const toolResult = await runToolCommandLine({
			command: 'yuna-chain-unknown',
			state,
			cwd: process.cwd(),
		});
		expect(toolResult).toBeNull();
		expect(await runCommandBuiltin({ command: 'yuna-chain-unknown', cwd: process.cwd() })).toBeNull();
	});

	it('内建命令响应取消并返回取消标记', async () => {
		const controller = new AbortController();
		const pending = runCommandBuiltin({
			command: 'sleep 10',
			cwd: process.cwd(),
			signal: controller.signal,
		});
		setTimeout(() => controller.abort(), 10);
		const result = await pending;
		expect(result?.canceled).toBe(true);
		expect(result?.exitCode).toBe(130);
	});
});
