/**
 * 工具命令 shell 适配单测：命令行拆分、挂载识别与执行记录。
 */
import type { XdevState, XdevToolInstance } from './ideXdevCore';
import { buildIdeXdevRuntime, buildXdevDocsSection, clearThreadXdevRuntime } from './ideXdevRuntimeCore';
import {
	clearToolCommandDispatchRecords,
	parseToolCommandLine,
	renderToolCommandCatalog,
	runToolCommandLine,
	takeToolCommandDispatches,
	tokenizeToolCommandLine,
} from './ideToolCommandShellCore';

/** 构造测试设备 */
function makeTool(name: string): XdevToolInstance {
	return {
		name,
		description: `${name} 描述`,
		jsonSchema: {
			type: 'object',
			properties: { file: { type: 'string' } },
			required: ['file'],
		},
		approvalTier: () => 'read',
		execute: async (args) => ({ text: `ok:${String((args as { file?: unknown }).file ?? '')}` }),
	};
}

/** 构造设备状态 */
function makeState(names: string[]): XdevState {
	const tools = names.map((name) => makeTool(name));
	const map = new Map(tools.map((tool) => [tool.name, tool] as const));
	return {
		tools: map,
		mountedNames: new Set(names),
		builtInNames: new Set(names),
		isActive: () => false,
	};
}

afterEach(() => {
	clearToolCommandDispatchRecords();
});

describe('工具命令行拆分', () => {
	it('支持引号与转义，保留含空格的参数', () => {
		expect(tokenizeToolCommandLine(`lsp --file "a b.ts" 'c d'`)).toEqual(['lsp', '--file', 'a b.ts', 'c d']);
		expect(tokenizeToolCommandLine(`lsp --json '{"a":1}'`)).toEqual(['lsp', '--json', '{"a":1}']);
	});

	it('复合命令/管道/重定向/命令替换/未闭合引号交回 shell', () => {
		expect(tokenizeToolCommandLine('lsp --help && echo done')).toBeNull();
		expect(tokenizeToolCommandLine('lsp | cat')).toBeNull();
		expect(tokenizeToolCommandLine('lsp > out.txt')).toBeNull();
		expect(tokenizeToolCommandLine('lsp $(date)')).toBeNull();
		expect(tokenizeToolCommandLine('lsp "unterminated')).toBeNull();
	});

	it('仅挂载命令与合法命令词被识别', () => {
		const state = makeState(['lsp', 'wait']);
		expect(parseToolCommandLine('lsp --help', state)).toEqual({ name: 'lsp', argv: ['--help'] });
		expect(parseToolCommandLine('wait x', state)).toBeNull();
		expect(parseToolCommandLine('unknown x', state)).toBeNull();
		expect(parseToolCommandLine('echo hi', state)).toBeNull();
	});
});

describe('工具命令行执行', () => {
	it('非工具命令返回 null，交回原 shell', async () => {
		const state = makeState(['lsp']);
		const result = await runToolCommandLine({ command: 'git status', state, cwd: 'D:/r' });
		expect(result).toBeNull();
	});

	it('工具命令执行并记录派发（按 toolCallId）', async () => {
		const state = makeState(['lsp']);
		const result = await runToolCommandLine({
			command: 'lsp a.ts',
			state,
			cwd: 'D:/r',
			toolCallId: 'call-1',
		});
		expect(result?.exitCode).toBe(0);
		expect(result?.text).toBe('ok:a.ts');
		const records = takeToolCommandDispatches('call-1');
		expect(records).toHaveLength(1);
		expect(records[0]).toMatchObject({ tool: 'lsp', mode: 'execute', exitCode: 0 });
		expect(takeToolCommandDispatches('call-1')).toEqual([]);
	});

	it('帮助命令同样记录', async () => {
		const state = makeState(['lsp']);
		const result = await runToolCommandLine({
			command: 'lsp --help',
			state,
			cwd: 'D:/r',
			toolCallId: 'call-2',
		});
		expect(result?.exitCode).toBe(0);
		const records = takeToolCommandDispatches('call-2');
		expect(records[0]).toMatchObject({ tool: 'lsp', mode: 'help', exitCode: 0 });
	});
});

describe('工具命令目录', () => {
	it('渲染命令名与摘要，空挂载返回空串', () => {
		const catalog = renderToolCommandCatalog(makeState(['lsp']));
		expect(catalog).toContain('lsp');
		expect(catalog).toContain('--help');
		expect(renderToolCommandCatalog(makeState([]))).toBe('');
	});
});

describe('新会话装配闭环', () => {
	afterEach(() => {
		clearThreadXdevRuntime('t-cmd');
	});

	it('discoverable 工具挂载为命令：目录广告 + 命令执行 + 输出记录', async () => {
		const calls: unknown[] = [];
		const runtime = buildIdeXdevRuntime(
			{
				read: { description: '读取文件', execute: async () => 'ok' },
				write: { description: '写入文件', execute: async () => 'ok' },
				lsp: {
					description: 'LSP 操作',
					inputSchema: {
						type: 'object',
						properties: { action: { type: 'string' } },
						required: ['action'],
					},
					execute: async (args: unknown) => {
						calls.push(args);
						return 'lsp-ok';
					},
				},
			},
			{ threadId: 't-cmd' },
		);
		if (!runtime) throw new Error('runtime 缺失');
		expect(runtime.state.mountedNames.has('lsp')).toBe(true);
		expect(buildXdevDocsSection(runtime)).toContain('工具命令');
		const result = await runToolCommandLine({
			command: 'lsp diagnostics',
			state: runtime.state,
			cwd: 'D:/r',
			toolCallId: 'call-mount',
		});
		expect(result?.text).toBe('lsp-ok');
		expect(calls).toEqual([{ action: 'diagnostics' }]);
		expect(takeToolCommandDispatches('call-mount')).toHaveLength(1);
	});
});
