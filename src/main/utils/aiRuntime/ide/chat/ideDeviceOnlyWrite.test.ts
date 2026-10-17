import { createDeviceOnlyWriteTransport } from './ideXdevRuntimeCore';
import { IdeUrlRouter } from './ideUrlRouterCore';
import { IdeXdevProtocolHandler } from './ideXdevProtocol';
import { makeXdevTool } from './ideXdevCore.testHelpers';
import type { XdevState } from './ideXdevCore';

/** 构建设备状态环境 */
function makeState(): XdevState {
	return {
		tools: new Map([['memory_search', makeXdevTool({ name: 'memory_search' })]]),
		mountedNames: new Set(['memory_search']),
		builtInNames: new Set(['memory_search']),
		isActive: () => false,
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
		const transport = createDeviceOnlyWriteTransport(
			{
				workspaceRoot: 'D:/r',
				threadId: 't1',
				xdevSessionState: { tools: state.tools as Map<string, unknown>, mountedNames: state.mountedNames, builtInNames: state.builtInNames, isActive: state.isActive },
			},
			true,
		);
		const result = await transport.execute({ path: 'xd://memory_search', content: '{"filename":"z.md"}' });
		expect(result).toContain('read memory: z.md');
	});

	it('非 URL 且非 local 目标拒绝；描述声明仅设备/scratch 可写', () => {
		const transport = createDeviceOnlyWriteTransport({ workspaceRoot: 'D:/r' }, false);
		expect(transport.description).toContain('xd://<tool>');
		expect(transport.description).toContain('local://');
		expect(transport.name).toBe('write');
	});
});