import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { createDeviceOnlyWriteTransport } from './ideXdevRuntimeCore';
import { IdeUrlRouter } from './ideUrlRouterCore';
import { IdeLocalUrlHandler } from './ideLocalUrlCore';
import { IdeXdevProtocolHandler } from './ideXdevProtocol';
import { makeXdevTool } from './ideXdevCore.testHelpers';
import type { XdevState, XdevToolInstance } from './ideXdevCore';

/** 构建设备状态环境 */
function makeState(): XdevState {
	return {
		tools: new Map([['memory_search', makeXdevTool({ name: 'memory_search' })]]),
		mountedNames: new Set(['memory_search']),
		builtInNames: new Set(['memory_search']),
		isActive: () => false,
	};
}

/** 会话形状参数（测试夹具共用） */
function makeSession(state: XdevState): {
	workspaceRoot: string;
	threadId?: string;
	xdevSessionState: { tools: Map<string, unknown>; mountedNames: Set<string>; builtInNames: Set<string>; isActive: (name: string) => boolean };
} {
	return {
		workspaceRoot: 'D:/r',
		threadId: 't1',
		xdevSessionState: {
			tools: state.tools as Map<string, unknown>,
			mountedNames: state.mountedNames,
			builtInNames: state.builtInNames,
			isActive: state.isActive,
		},
	};
}

describe('device-only write 传输合成', () => {
	it('本地文件写拒绝并引导设备/scratch', async () => {
		const transport = createDeviceOnlyWriteTransport({ workspaceRoot: 'D:/r' }, false);
		const result = await transport.execute({ path: 'src/a.ts', content: 'x' });
		expect(result).toContain('error: 此会话为只读形态');
		expect(result).toContain('write xd://<tool>');
	});

	it('设备写：xd:// 目标经分流执行（免审只读设备）', async () => {
		IdeUrlRouter.resetForTests();
		const router = IdeUrlRouter.instance();
		const state = makeState();
		router.register(new IdeXdevProtocolHandler());
		const transport = createDeviceOnlyWriteTransport(makeSession(state), true);
		const result = await transport.execute({ path: 'xd://memory_search', content: '{"filename":"z.md"}' });
		expect(result).toContain('read memory: z.md');
	});

	it('非 URL 且非 local 目标拒绝；描述声明仅设备/scratch 可写', () => {
		const transport = createDeviceOnlyWriteTransport({ workspaceRoot: 'D:/r' }, false);
		expect(transport.description).toContain('xd://<tool>');
		expect(transport.description).toContain('local://');
		expect(transport.name).toBe('write');
	});

	it('只读收窄：激活但未挂载的副作用工具经设备面拒绝', async () => {
		IdeUrlRouter.resetForTests();
		const router = IdeUrlRouter.instance();
		router.register(new IdeXdevProtocolHandler());
		const sideEffect: XdevToolInstance = {
			...makeXdevTool({ name: 'run_command' }),
			approvalTier: () => 'exec',
		};
		const state: XdevState = {
			tools: new Map([
				['memory_search', makeXdevTool({ name: 'memory_search' })],
				['run_command', sideEffect],
			]),
			mountedNames: new Set(['memory_search']),
			builtInNames: new Set(['memory_search', 'run_command']),
			isActive: (name) => name === 'run_command',
		};
		const transport = createDeviceOnlyWriteTransport(makeSession(state), true);
		const result = await transport.execute({
			path: 'xd://run_command',
			content: '{"command":"rm -rf x"}',
		});
		expect(result).toContain('error: 当前会话为只读模式：仅挂载设备');
	});

	it('挂载设备的 write/exec 档在无审批回调时失败关闭', async () => {
		IdeUrlRouter.resetForTests();
		const router = IdeUrlRouter.instance();
		router.register(new IdeXdevProtocolHandler());
		const writer: XdevToolInstance = {
			...makeXdevTool({ name: 'writer_tool' }),
			approvalTier: () => 'write',
		};
		const state: XdevState = {
			tools: new Map([['writer_tool', writer]]),
			mountedNames: new Set(['writer_tool']),
			builtInNames: new Set(['writer_tool']),
			isActive: () => false,
		};
		const transport = createDeviceOnlyWriteTransport(makeSession(state), true);
		const result = await transport.execute({ path: 'xd://writer_tool', content: '{"filename":"a.md"}' });
		expect(result).toContain('error: 当前会话未注入审批通道');
	});

	it('注入审批回调后 write 档放行（debug 模式语义）', async () => {
		IdeUrlRouter.resetForTests();
		const router = IdeUrlRouter.instance();
		router.register(new IdeXdevProtocolHandler());
		const writer: XdevToolInstance = {
			...makeXdevTool({ name: 'writer_tool' }),
			approvalTier: () => 'write',
		};
		const state: XdevState = {
			tools: new Map([['writer_tool', writer]]),
			mountedNames: new Set(['writer_tool']),
			builtInNames: new Set(['writer_tool']),
			isActive: () => false,
		};
		const transport = createDeviceOnlyWriteTransport(makeSession(state), true, async () => true);
		const result = await transport.execute({ path: 'xd://writer_tool', content: '{"filename":"a.md"}' });
		expect(result).toContain('read memory: a.md');
	});

	it('local:// scratch 实际落盘（消费落盘标记，不泄漏内部串）', async () => {
		IdeUrlRouter.resetForTests();
		IdeUrlRouter.instance().register(new IdeLocalUrlHandler());
		const transport = createDeviceOnlyWriteTransport({ workspaceRoot: 'D:/r', threadId: 't-local' }, true);
		const result = await transport.execute({ path: 'local://scratch-note.md', content: '# hi' });
		expect(result).toContain('Successfully wrote');
		expect(result).not.toContain('__IDE_URL_FILE_WRITE__');
		const target = /to (.+)$/.exec(result)?.[1] ?? '';
		await expect(fs.readFile(target, 'utf8')).resolves.toBe('# hi');
		// info 清理临时会话 scratch 根（local 缺省根 = tmpdir/yuna-local/<sessionId>）
		await fs.rm(path.join(os.tmpdir(), 'yuna-local', 't-local'), { recursive: true, force: true });
	});
});
