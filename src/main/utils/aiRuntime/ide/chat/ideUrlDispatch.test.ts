import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { IdeUrlRouter } from './ideUrlRouterCore';
import { IdeLocalUrlHandler } from './ideLocalUrlCore';
import { IdeXdevProtocolHandler } from './ideXdevProtocol';
import { makeXdevTool } from './ideXdevCore.testHelpers';
import type { XdevState } from './ideXdevCore';
import { executeInternalUrlRead, executeInternalUrlWrite, isIdeUrlTarget, parseIdeUrlFileWriteTarget } from './ideUrlDispatch';
import type { ResolveContext, UrlToolSession } from './ideUrlRouterTypes';
import { parseInternalUrl } from './ideUrlParseCore';

/** 构建路由环境（local + xd handler 注册；返回会话上下文） */
async function makeEnv(): Promise<{ context: ResolveContext; session: UrlToolSession; root: string; state: XdevState }> {
	IdeUrlRouter.resetForTests();
	const router = IdeUrlRouter.instance();
	const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-dispatch-'));
	router.register(new IdeLocalUrlHandler());
	const state: XdevState = {
		tools: new Map([['memory_search', makeXdevTool({ name: 'memory_search' })]]),
		mountedNames: new Set(['memory_search']),
		builtInNames: new Set(['memory_search']),
		isActive: () => false,
	};
	router.register(new IdeXdevProtocolHandler());
	const session: UrlToolSession = { threadId: 't1', xdevState: state as unknown as UrlToolSession['xdevState'] };
	return { context: { cwd: root, localProtocolOptions: { sessionId: 't1', overrideRoot: root }, session }, session, root, state };
}

describe('read/write 协议路由分流', () => {
	it('isIdeUrlTarget：URL 识别守卫', () => {
		expect(isIdeUrlTarget('xd://memory_search')).toBe(true);
		expect(isIdeUrlTarget('local://a.md')).toBe(true);
		expect(isIdeUrlTarget('src/a.ts')).toBe(false);
		expect(isIdeUrlTarget('C:\\repo\\file.ts')).toBe(false);
	});

	it('read：xd:// 列表 + 设备文档', async () => {
		const env = await makeEnv();
		try {
			const listing = await executeInternalUrlRead('xd://', { context: env.context });
			expect(listing).toContain('1 mounted tool devices.');
			const docs = await executeInternalUrlRead('xd://memory_search', { context: env.context });
			expect(docs).toContain('# memory_search');
		} finally {
			await fs.rm(env.root, { recursive: true, force: true });
		}
	});

	it('read：非 URL 返回 null（走原管道）；未注册 scheme 返回 null', async () => {
		const env = await makeEnv();
		try {
			expect(await executeInternalUrlRead('src/a.ts', { context: env.context })).toBeNull();
			// info 未注册 scheme 且无 MCP 兜底：canResolve false → null 走原管道
			expect(await executeInternalUrlRead('custom://x', { context: env.context })).toBeNull();
		} finally {
			await fs.rm(env.root, { recursive: true, force: true });
		}
	});

	it('read：skill:// 经进程级技能注册路由（读分流不设开关门）', async () => {
		IdeUrlRouter.resetForTests();
		const { IdeSkillUrlHandler, setProcessSkills } = await import('./ideSkillUrlCore');
		const skillRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-skill-'));
		const skillDir = path.join(skillRoot, 'demo');
		await fs.mkdir(skillDir, { recursive: true });
		await fs.writeFile(path.join(skillDir, 'SKILL.md'), '# demo skill body', 'utf8');
		setProcessSkills([
			{
				name: 'demo',
				filePath: `${skillDir.replace(/\\/g, '/')}/SKILL.md`,
				baseDir: skillDir.replace(/\\/g, '/'),
			},
		]);
		IdeUrlRouter.instance().register(new IdeSkillUrlHandler());
		try {
			// info 无会话技能清单：进程级注册兜底（开关关闭时读分流的技能数据源）
			const out = await executeInternalUrlRead('skill://demo', {});
			expect(out).toContain('[read from skill://demo]');
			expect(out).toContain('# demo skill body');
		} finally {
			setProcessSkills([]);
			IdeUrlRouter.resetForTests();
			await fs.rm(skillRoot, { recursive: true, force: true });
		}
	});

	it('write：enabled=false 恒返回 null（写分流保持开关门控）', async () => {
		const env = await makeEnv();
		try {
			const result = await executeInternalUrlWrite('local://x.md', 'x', {
				enabled: false,
				context: env.context,
				writeContext: { session: env.session, toolCall: { id: 'c6' } },
			});
			expect(result).toBeNull();
		} finally {
			await fs.rm(env.root, { recursive: true, force: true });
		}
	});

	it('write：设备执行成功；tier=read 免审直执行', async () => {
		const env = await makeEnv();
		try {
			// info 只读设备（approvalTier=read）：免审直执行
			const readonly = await executeInternalUrlWrite('xd://memory_search', '{"filename":"a.md"}', {
				enabled: true,
				context: env.context,
				writeContext: { session: env.session, toolCall: { id: 'c1' } },
			});
			expect(readonly).toContain('read memory: a.md');
		} finally {
			await fs.rm(env.root, { recursive: true, force: true });
		}
	});

	it('write：审批回调拒绝返回 error；批准后执行并打标 xdevApproved', async () => {
		const env = await makeEnv();
		try {
			// info 升级设备档位为 write 以触发审批链
			const tool = env.state.tools.get('memory_search');
			if (tool) tool.approvalTier = () => 'write';
			const toolCall = { id: 'c3', context: {} as Record<string, unknown> };
			const rejected = await executeInternalUrlWrite('xd://memory_search', '{"filename":"a.md"}', {
				enabled: true,
				context: env.context,
				writeContext: { session: env.session, toolCall },
				requestApproval: async () => false,
			});
			expect(rejected).toContain('error: 用户未批准');
			expect(toolCall.context.xdevApproved).toBeUndefined();
			const approved = await executeInternalUrlWrite('xd://memory_search', '{"filename":"a.md"}', {
				enabled: true,
				context: env.context,
				writeContext: { session: env.session, toolCall },
				requestApproval: async (decision) => decision.tier === 'write',
			});
			expect(approved).toContain('read memory: a.md');
			expect(toolCall.context.xdevApproved).toBe(true);
			expect(parseInternalUrl('xd://memory_search').protocol).toBe('xd:');
		} finally {
			await fs.rm(env.root, { recursive: true, force: true });
		}
	});

	it('write：local:// via=file 返回落盘路径标记（调用方走文件管道）', async () => {
		const env = await makeEnv();
		try {
			// info local:// spec.write tier=read：免审；via=file：返回结构化落盘路径标记
			const result = await executeInternalUrlWrite('local://plan.md', '# 计划', {
				enabled: true,
				context: env.context,
				writeContext: { session: env.session, toolCall: { id: 'c4' } },
			});
			const target = parseIdeUrlFileWriteTarget(result ?? '');
			expect(target).toBe(path.join(env.root, 'plan.md'));
		} finally {
			await fs.rm(env.root, { recursive: true, force: true });
		}
	});

	it('write：只读模式 sandbox 放行（走到文件写标记）', async () => {
		const env = await makeEnv();
		try {
			// info local:// 是 sandbox：只读模式放行（返回文件写标记）
			const sandbox = await executeInternalUrlWrite('local://x.md', 'x', {
				enabled: true,
				context: env.context,
				readonlyMode: true,
				writeContext: { session: env.session, toolCall: { id: 'c5' } },
			});
			expect(parseIdeUrlFileWriteTarget(sandbox ?? '')).toBe(path.join(env.root, 'x.md'));
		} finally {
			await fs.rm(env.root, { recursive: true, force: true });
		}
	});
});

describe('edit URL 目标解析', () => {
	it('非 URL 目标返回双 null（走原管道）', async () => {
		const { resolveInternalUrlEditTarget } = await import('./ideUrlDispatch');
		const resolution = await resolveInternalUrlEditTarget('src/a.ts');
		expect(resolution.error).toBeNull();
		expect(resolution.path).toBeNull();
	});

	it('local:// file-backed 目标解析为落盘路径（含 create）', async () => {
		const env = await makeEnv();
		try {
			const { resolveInternalUrlEditTarget } = await import('./ideUrlDispatch');
			const resolution = await resolveInternalUrlEditTarget('local://notes.md', {
				cwd: env.root,
				sessionId: 't1',
				session: env.session,
				localProtocolOptions: { sessionId: 't1', overrideRoot: env.root },
			});
			expect(resolution.error).toBeNull();
			expect(resolution.path).toBe(path.join(env.root, 'notes.md'));
		} finally {
			await fs.rm(env.root, { recursive: true, force: true });
		}
	});

	it('行选择器拒绝（edit 面向整文件）', async () => {
		const env = await makeEnv();
		try {
			const { resolveInternalUrlEditTarget } = await import('./ideUrlDispatch');
			const resolution = await resolveInternalUrlEditTarget('local://notes.md:1-20', {
				cwd: env.root,
				sessionId: 't1',
				session: env.session,
				localProtocolOptions: { sessionId: 't1', overrideRoot: env.root },
			});
			expect(resolution.error).toContain('does not accept the trailing selector');
			expect(resolution.path).toBeNull();
		} finally {
			await fs.rm(env.root, { recursive: true, force: true });
		}
	});
});

describe('URL 作用域搜索', () => {
	it('非 URL 目标返回 null（走原管道）', async () => {
		const { searchInternalUrlScope } = await import('./ideUrlDispatch');
		expect(await searchInternalUrlScope('src/a.ts', () => true)).toBeNull();
	});

	it('未注册 scheme 返回 null（走原管道诊断）', async () => {
		const { searchInternalUrlScope } = await import('./ideUrlDispatch');
		expect(await searchInternalUrlScope('custom://x', () => true)).toBeNull();
	});

	it('ide:// 可枚举作用域：内容匹配命中并返回 URL+正文', async () => {
		IdeUrlRouter.resetForTests();
		const { IdeBuiltinDocsUrlHandler } = await import('./ideBuiltinDocsUrlCore');
		IdeUrlRouter.instance().register(new IdeBuiltinDocsUrlHandler());
		try {
			const { searchInternalUrlScope } = await import('./ideUrlDispatch');
			const result = await searchInternalUrlScope('ide://', (url, content) => {
				expect(typeof url).toBe('string');
				return content.includes('skill://');
			});
			expect(result).not.toBeNull();
			expect(result).toContain('ide://');
		} finally {
			IdeUrlRouter.resetForTests();
		}
	});

	it('ide:// 无命中返回统计文案', async () => {
		IdeUrlRouter.resetForTests();
		const { IdeBuiltinDocsUrlHandler } = await import('./ideBuiltinDocsUrlCore');
		IdeUrlRouter.instance().register(new IdeBuiltinDocsUrlHandler());
		try {
			const { searchInternalUrlScope } = await import('./ideUrlDispatch');
			const result = await searchInternalUrlScope('ide://', () => false);
			expect(result).toContain('No matches in ide://');
		} finally {
			IdeUrlRouter.resetForTests();
		}
	});
});
