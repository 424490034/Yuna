import { buildIdeXdevRuntime } from './ideXdevRuntimeCore';
import { IdeUrlRouter } from './ideUrlRouterCore';

/** 断言：装配后全量 scheme 注册到路由器（防装配侧漏注册） */
describe('协议 handler 注册完整性', () => {
	it('buildIdeXdevRuntime 装配后 23 scheme 全部注册（含 help 与 security/issue/pr/mr/vault/out/git）', async () => {
		IdeUrlRouter.resetForTests();
		// info xdev 开启才装配注册
		const runtime = buildIdeXdevRuntime(
			{ read: { description: 'r', execute: async () => '' }, write: { description: 'w', execute: async () => '' } },
			{ threadId: 't-reg' },
		);
		expect(runtime).not.toBeNull();
		const router = IdeUrlRouter.instance();
		const schemes = [...router.specs().keys()].sort();
		expect(schemes).toEqual(
			[
				'agent', 'artifact', 'attachment', 'cfg', 'conflict', 'git', 'help', 'history', 'ide', 'issue', 'local',
				'mcp', 'memory', 'mr', 'out', 'proc', 'pr', 'rule', 'security', 'skill', 'ssh', 'vault', 'xd',
			].sort(),
		);
		// info 每 scheme 均可判定可路由（isBuiltin = 已注册）
		for (const scheme of schemes) {
			expect(router.isBuiltin(scheme)).toBe(true);
		}
	});
});