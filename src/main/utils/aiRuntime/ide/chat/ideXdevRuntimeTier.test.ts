import { buildIdeXdevRuntime, resolveDeviceApprovalTier } from './ideXdevRuntimeCore';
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
