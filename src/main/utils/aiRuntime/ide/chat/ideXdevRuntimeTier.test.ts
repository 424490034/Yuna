import { buildIdeXdevRuntime, resolveDeviceApprovalTier } from './ideXdevRuntimeCore';
import { resolveDebugDeviceApprovalTier } from '../dap/dapToolSession';
import { resolveLspDeviceApprovalTier } from './lspToolMapping';
import { IdeUrlRouter } from './ideUrlRouterCore';
import type { UrlToolTier } from './ideUrlRouterTypes';

describe('resolveDeviceApprovalTier（设备写审批档位解析）', () => {
	it('工具自声明 approvalTier(args) 优先（真实档位来源）', () => {
		const tierOf = resolveDeviceApprovalTier('custom_tool', {
			approvalTier: (args: Record<string, unknown>) => (args.danger === true ? 'exec' : 'read') as UrlToolTier,
		});
		expect(tierOf({})).toBe('read');
		expect(tierOf({ danger: true })).toBe('exec');
	});

	it('自声明抛错或非法档位 fail-closed 到 exec', () => {
		const broken = resolveDeviceApprovalTier('broken', {
			approvalTier: () => {
				throw new Error('boom');
			},
		});
		expect(broken({})).toBe('exec');
		const invalid = resolveDeviceApprovalTier('invalid', { approvalTier: () => 'sudo' });
		expect(invalid({})).toBe('exec');
	});

	it('needsApproval 布尔：false → read、true → write', () => {
		expect(resolveDeviceApprovalTier('ro', { needsApproval: false })({})).toBe('read');
		expect(resolveDeviceApprovalTier('rw', { needsApproval: true })({})).toBe('write');
	});

	it('needsApproval 函数形态保守取 write', () => {
		expect(resolveDeviceApprovalTier('cond', { needsApproval: async () => true })({})).toBe('write');
	});

	it('缺省按族：mcp__ 前缀 write、内建 read', () => {
		expect(resolveDeviceApprovalTier('mcp__fs__read_file', {})({})).toBe('write');
		expect(resolveDeviceApprovalTier('ast_grep', {})({})).toBe('read');
	});
});

describe('四工具外移的参数化设备档位（debug/lsp）', () => {
	/** debug：只读 action 免审（read），执行类与非法/缺省 action fail-closed 到 exec */
	it('debug 档位：只读 action read、执行类与缺省 exec', () => {
		expect(resolveDebugDeviceApprovalTier({ action: 'variables' })).toBe('read');
		expect(resolveDebugDeviceApprovalTier({ action: 'launch' })).toBe('exec');
		expect(resolveDebugDeviceApprovalTier({})).toBe('exec');
		expect(resolveDebugDeviceApprovalTier({ action: 'terminate' })).toBe('exec');
		expect(resolveDebugDeviceApprovalTier({ action: 'write_memory' })).toBe('exec');
		// info action 大小写归一后比对（只读集合为小写）
		expect(resolveDebugDeviceApprovalTier({ action: 'STACK_TRACE' })).toBe('read');
	});

	/** lsp：只读 action 免审（read），写类与非法/缺省 action fail-closed 到 exec */
	it('lsp 档位：只读 action read、写类与缺省 exec', () => {
		expect(resolveLspDeviceApprovalTier({ action: 'references' })).toBe('read');
		expect(resolveLspDeviceApprovalTier({ action: 'diagnostics' })).toBe('read');
		expect(resolveLspDeviceApprovalTier({ action: 'rename' })).toBe('exec');
		expect(resolveLspDeviceApprovalTier({ action: 'code_actions' })).toBe('exec');
		expect(resolveLspDeviceApprovalTier({})).toBe('exec');
		expect(resolveLspDeviceApprovalTier({ action: 'not_an_action' })).toBe('exec');
	});

	/** 挂载条目经 declareToolTiers 声明的 approvalTier 被设备档位管线识别 */
	it('自声明 approvalTier 参与设备档位解析', () => {
		const debugTier = resolveDeviceApprovalTier('debug', {
			approvalTier: resolveDebugDeviceApprovalTier,
		});
		expect(debugTier({ action: 'variables' })).toBe('read');
		expect(debugTier({ action: 'launch' })).toBe('exec');
		const lspTier = resolveDeviceApprovalTier('lsp', {
			approvalTier: resolveLspDeviceApprovalTier,
		});
		expect(lspTier({ action: 'hover' })).toBe('read');
		expect(lspTier({ action: 'rename' })).toBe('exec');
	});
});

describe('buildIdeXdevRuntime 设备档位装配', () => {
	afterEach(() => {
		IdeUrlRouter.resetForTests();
	});

	it('挂载设备编译后携带真实档位函数（自声明/族兜底）', () => {
		const runtime = buildIdeXdevRuntime(
			{
				plain_read: { description: 'r', execute: async () => '' },
				mcp__srv__tool: { description: 'm', execute: async () => '' },
				gated_tool: { description: 'g', execute: async () => '', needsApproval: true },
				approved_tool: {
					description: 'a',
					execute: async () => '',
					approvalTier: () => 'exec' as UrlToolTier,
				},
			},
			{ threadId: 't-tier' },
		);
		expect(runtime).not.toBeNull();
		const tools = runtime?.state.tools;
		// info 未知名默认 discoverable 挂载（adapter 边界兜底语义）
		expect(tools?.get('plain_read')?.approvalTier?.({})).toBe('read');
		expect(tools?.get('mcp__srv__tool')?.approvalTier?.({})).toBe('write');
		expect(tools?.get('gated_tool')?.approvalTier?.({})).toBe('write');
		expect(tools?.get('approved_tool')?.approvalTier?.({})).toBe('exec');
	});
});
