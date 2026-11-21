/**
 * 工具命令宿主单测：帮助、校验、审批与执行记录。
 */
import type { XdevState, XdevToolInstance } from './ideXdevCore';
import { runToolCommand } from './ideToolCommandHostCore';

/** 构造测试设备 */
function makeTool(overrides: {
	name: string;
	description?: string;
	approvalTier?: (args: Record<string, unknown>) => 'read' | 'write' | 'exec';
	execute?: XdevToolInstance['execute'];
	jsonSchema?: unknown;
}): XdevToolInstance {
	return {
		name: overrides.name,
		description: overrides.description ?? '测试工具',
		jsonSchema: overrides.jsonSchema ?? {
			type: 'object',
			properties: { file: { type: 'string' }, dry_run: { type: 'boolean' } },
			required: ['file'],
		},
		approvalTier: overrides.approvalTier ?? (() => 'read'),
		execute:
			overrides.execute ??
			(async (args) => ({
				text: `ok:${String((args as { file?: unknown }).file ?? '')}`,
				details: { echo: args },
			})),
	};
}

/** 构造设备状态 */
function makeState(tools: XdevToolInstance[]): XdevState {
	const map = new Map(tools.map((tool) => [tool.name, tool] as const));
	return {
		tools: map,
		mountedNames: new Set(map.keys()),
		builtInNames: new Set(map.keys()),
		isActive: () => false,
	};
}

describe('工具命令宿主', () => {
	it('--help：退出码 0，输出用法，派发记录 mode=help', async () => {
		const state = makeState([makeTool({ name: 'demo' })]);
		const result = await runToolCommand({ state, name: 'demo', argv: ['--help'], cwd: 'D:/r' });
		expect(result.exitCode).toBe(0);
		expect(result.stdout).toContain('Usage:');
		expect(result.stdout).toContain('--file');
		expect(result.dispatch).toMatchObject({ tool: 'demo', mode: 'help', exitCode: 0 });
	});

	it('--help 与参数混用：退出码 2 并返回帮助', async () => {
		const state = makeState([makeTool({ name: 'demo' })]);
		const result = await runToolCommand({ state, name: 'demo', argv: ['--help', 'x'], cwd: 'D:/r' });
		expect(result.exitCode).toBe(2);
		expect(result.stderr).toContain('cannot be combined');
	});

	it('read 档命令免审批执行并记录输出', async () => {
		const state = makeState([makeTool({ name: 'demo' })]);
		const result = await runToolCommand({ state, name: 'demo', argv: ['a.ts'], cwd: 'D:/r' });
		expect(result.exitCode).toBe(0);
		expect(result.stdout).toBe('ok:a.ts');
		expect(result.dispatch).toMatchObject({
			tool: 'demo',
			mode: 'execute',
			exitCode: 0,
			tier: 'read',
			args: { file: 'a.ts' },
		});
		expect(result.dispatch.inner).toEqual({ echo: { file: 'a.ts' } });
	});

	it('write 档：审批拒绝则不执行', async () => {
		const executed: string[] = [];
		const state = makeState([
			makeTool({
				name: 'demo',
				approvalTier: () => 'write',
				execute: async (args) => {
					executed.push('run');
					return { text: `ok:${String((args as { file?: unknown }).file ?? '')}` };
				},
			}),
		]);
		const result = await runToolCommand({
			state,
			name: 'demo',
			argv: ['a.ts'],
			cwd: 'D:/r',
			approve: async () => false,
		});
		expect(result.exitCode).toBe(1);
		expect(result.stderr).toContain('rejected');
		expect(executed).toEqual([]);
		expect(result.dispatch.tier).toBe('write');
	});

	it('write 档：审批通过后执行', async () => {
		const requests: Array<{ tool: string; tier: string }> = [];
		const state = makeState([makeTool({ name: 'demo', approvalTier: () => 'write' })]);
		const result = await runToolCommand({
			state,
			name: 'demo',
			argv: ['a.ts'],
			cwd: 'D:/r',
			approve: async (request) => {
				requests.push({ tool: request.tool, tier: request.tier });
				return true;
			},
		});
		expect(result.exitCode).toBe(0);
		expect(requests).toEqual([{ tool: 'demo', tier: 'write' }]);
	});

	it('缺少审批回调时 write 档失败关闭', async () => {
		const state = makeState([makeTool({ name: 'demo', approvalTier: () => 'write' })]);
		const result = await runToolCommand({ state, name: 'demo', argv: ['a.ts'], cwd: 'D:/r' });
		expect(result.exitCode).toBe(1);
	});

	it('参数校验失败：退出码 2 并内嵌帮助', async () => {
		const state = makeState([makeTool({ name: 'demo' })]);
		const result = await runToolCommand({ state, name: 'demo', argv: [], cwd: 'D:/r' });
		expect(result.exitCode).toBe(2);
		expect(result.stderr).toContain('missing required argument');
		expect(result.stderr).toContain('Usage:');
	});

	it('未挂载命令：退出码 1 且不执行', async () => {
		const state = makeState([]);
		const result = await runToolCommand({ state, name: 'demo', argv: [], cwd: 'D:/r' });
		expect(result.exitCode).toBe(1);
		expect(result.stderr).toContain('no longer available');
	});

	it('图片结果转为终端文本注记并保留执行记录', async () => {
		const state = makeState([
			makeTool({
				name: 'demo',
				execute: async () => ({
					text: 'shot',
					images: [{ mimeType: 'image/png', data: 'AAAA' }],
				}),
			}),
		]);
		const result = await runToolCommand({ state, name: 'demo', argv: ['a.ts'], cwd: 'D:/r' });
		expect(result.exitCode).toBe(0);
		expect(result.stdout).toContain('shot');
		expect(result.stdout).toContain('[image image/png');
	});
});
