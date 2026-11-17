import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { IdeUrlRouter } from './ideUrlRouterCore';
import { IdeLocalUrlHandler } from './ideLocalUrlCore';
import { IdeXdevProtocolHandler } from './ideXdevProtocol';
import { makeXdevTool } from './ideXdevCore.testHelpers';
import type { XdevState } from './ideXdevCore';
import { executeInternalUrlRead, executeInternalUrlWrite, executeInternalUrlWriteContent, isIdeUrlTarget, parseIdeUrlFileWriteTarget, resolveUrlWriteGateAction } from './ideUrlDispatch';
import type { InternalUrl, ProtocolHandler, ResolveContext, UrlToolSession } from './ideUrlRouterTypes';
import { parseInternalUrl } from './ideUrlParseCore';
import type { InteractionSafetySettings } from './toolPermissionRuleEngine';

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

	it('writeContent：设备图片块保留在结构化结果中（文本视图仍只回文本）', async () => {
		const env = await makeEnv();
		try {
			// 覆盖设备执行结果：文本 + 图片块
			const tool = env.state.tools.get('memory_search');
			if (tool) {
				tool.execute = async () => ({
					text: 'shot',
					images: [{ data: 'AAAA', mimeType: 'image/png' }],
				});
			}
			const options = {
				enabled: true,
				context: env.context,
				writeContext: { session: env.session, toolCall: { id: 'c7' } },
			};
			// 结构化结果保留图片块
			const structured = await executeInternalUrlWriteContent('xd://memory_search', '{"filename":"a.md"}', options);
			expect(structured?.content).toEqual([
				{ type: 'text', text: 'shot' },
				{ type: 'image', data: 'AAAA', mimeType: 'image/png' },
			]);
			// 文本视图包装器保持既有契约（仅文本）
			const text = await executeInternalUrlWrite('xd://memory_search', '{"filename":"a.md"}', options);
			expect(text).toBe('shot');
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
			// info 打标必须携带规范设备键，供内层按目标匹配
			expect(toolCall.context.xdevPolicyKey).toBe('memory_search');
			expect(parseInternalUrl('xd://memory_search').protocol).toBe('xd:');
		} finally {
			await fs.rm(env.root, { recursive: true, force: true });
		}
	});

	it('write：未挂载的顶层激活设备不由外层打标（内层自行审批）', async () => {
		const env = await makeEnv();
		try {
			// info 未挂载设备的内层审批未被外层代劳，不得预先打标
			const tool = env.state.tools.get('memory_search');
			if (tool) tool.approvalTier = () => 'write';
			env.state.mountedNames.delete('memory_search');
			(env.state as { isActive: (name: string) => boolean }).isActive = (name) => name === 'memory_search';
			const toolCall = { id: 'c-active', context: {} as Record<string, unknown> };
			const out = await executeInternalUrlWrite('xd://memory_search', '{"filename":"a.md"}', {
				enabled: true,
				context: env.context,
				writeContext: { session: env.session, toolCall },
			});
			expect(out).toContain('read memory: a.md');
			expect(toolCall.context.xdevApproved).toBeUndefined();
			expect(toolCall.context.xdevPolicyKey).toBeUndefined();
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

	it('write：cancels 目标只读模式放行；非 cancels 的 workspace 写仍拒', async () => {
		const env = await makeEnv();
		const router = IdeUrlRouter.instance();
		// info 声明一个 workspace 类别的可写 scheme：cancels 命中时只读模式放行，否则拒
		const cancelHandler: ProtocolHandler = {
			scheme: 'demojob',
			spec: {
				backing: 'device',
				selectors: 'none',
				immutable: true,
				write: {
					via: 'handler',
					payload: 'verbatim',
					scope: 'workspace',
					// info tier=read：本用例只验证 cancels 只读放行门，审批门（exec/write）由 resolveUrlWriteGateAction 套件覆盖
					tier: () => 'read',
					cancels: (url: InternalUrl) => (url.rawPathname ?? '').endsWith('/kill'),
				},
			},
			async resolve(url) {
				return { url: url.href, content: '', contentType: 'text/plain' };
			},
			async write() {
				return { content: [{ type: 'text', text: 'cancelled' }] };
			},
		};
		router.register(cancelHandler);
		try {
			const cancelled = await executeInternalUrlWrite('demojob://job-1/kill', '', {
				enabled: true,
				context: env.context,
				readonlyMode: true,
				writeContext: { session: env.session, toolCall: { id: 'cancels-1' } },
			});
			expect(cancelled).toBe('cancelled');
			const mutated = await executeInternalUrlWrite('demojob://job-1/start', 'go', {
				enabled: true,
				context: env.context,
				readonlyMode: true,
				writeContext: { session: env.session, toolCall: { id: 'cancels-2' } },
			});
			expect(mutated).toContain('error: 当前会话为只读模式');
		} finally {
			await fs.rm(env.root, { recursive: true, force: true });
		}
	});

	it('write：只读模式仅 xd 挂载设备放行，非 xd 设备 scheme 与 workspace 档均拒', async () => {
		const env = await makeEnv();
		const router = IdeUrlRouter.instance();
		// info 构造可写 scheme 工厂：scope 决定只读模式下放行/拒绝
		const makeHandler = (scheme: string, scope: 'device' | 'workspace'): ProtocolHandler => ({
			scheme,
			spec: {
				backing: 'device',
				selectors: 'none',
				immutable: true,
				write: {
					via: 'handler',
					payload: 'verbatim',
					scope,
					// info tier=read：本用例只验证只读 scope 门，审批分档由设备档位用例覆盖
					tier: () => 'read',
				},
			},
			async resolve(url) {
				return { url: url.href, content: '', contentType: 'text/plain' };
			},
			async write() {
				return { content: [{ type: 'text', text: `${scope}-ok` }] };
			},
		});
		router.register(makeHandler('demodev', 'device'));
		router.register(makeHandler('demows', 'workspace'));
		try {
			// info 非 xd 的设备承载 scheme 无档位治理：只读模式按失败关闭拒绝
			const deviceWrite = await executeInternalUrlWrite('demodev://x', 'go', {
				enabled: true,
				context: env.context,
				readonlyMode: true,
				writeContext: { session: env.session, toolCall: { id: 'dev-1' } },
			});
			expect(deviceWrite).toContain('error: 当前会话为只读模式');
			// info 非只读会话：非 xd device scheme 保持既有放行语义
			const deviceWriteFull = await executeInternalUrlWrite('demodev://x', 'go', {
				enabled: true,
				context: env.context,
				writeContext: { session: env.session, toolCall: { id: 'dev-3' } },
			});
			expect(deviceWriteFull).toBe('device-ok');
			// info workspace 档在只读模式仍拒（只有 device 档开口，其余 scope 语义不变）
			const workspaceWrite = await executeInternalUrlWrite('demows://x', 'go', {
				enabled: true,
				context: env.context,
				readonlyMode: true,
				writeContext: { session: env.session, toolCall: { id: 'dev-2' } },
			});
			expect(workspaceWrite).toContain('error: 当前会话为只读模式');
		} finally {
			await fs.rm(env.root, { recursive: true, force: true });
		}
	});

	it('write：只读模式 xd:// 仅挂载设备放行（激活未挂载工具拒绝）', async () => {
		const env = await makeEnv();
		try {
			// info 已挂载的只读设备：只读模式放行
			const mounted = await executeInternalUrlWrite('xd://memory_search', '{"filename":"a.md"}', {
				enabled: true,
				context: env.context,
				readonlyMode: true,
				writeContext: { session: env.session, toolCall: { id: 'ro-m' } },
			});
			expect(mounted).toContain('read memory: a.md');
			// info 激活但未挂载的副作用工具：只读会话拒绝，防止经设备面绕过顶层只读剥离
			const mutable = env.state as unknown as {
				isActive: (name: string) => boolean;
				tools: Map<string, unknown>;
			};
			mutable.isActive = (name) => name === 'run_command';
			mutable.tools.set('run_command', {
				...makeXdevTool({ name: 'run_command' }),
				approvalTier: () => 'exec',
			});
			const blocked = await executeInternalUrlWrite('xd://run_command', '{"command":"x"}', {
				enabled: true,
				context: env.context,
				readonlyMode: true,
				writeContext: { session: env.session, toolCall: { id: 'ro-r' } },
			});
			expect(blocked).toContain('仅挂载设备');
		} finally {
			await fs.rm(env.root, { recursive: true, force: true });
		}
	});
});

/** 构造安全设置快照（fail-closed 门测试用；缺省无规则 + rules 档） */
function makeSafety(overrides?: Partial<InteractionSafetySettings>): InteractionSafetySettings {
	return {
		confirmWrites: false,
		mistakeLimitEnabled: false,
		mistakeThreshold: 3,
		shellPermissionMode: 'rules',
		skipSafeShellCommandsConfirm: false,
		shouldAvoidPermissionPrompts: false,
		toolPermissionRules: [],
		...overrides,
	};
}

describe('resolveUrlWriteGateAction（URL 写审批门 fail-closed）', () => {
	it('规则无命中：rules 档 ask（不落兜底 pass）', () => {
		expect(resolveUrlWriteGateAction({ safety: makeSafety(), policyKey: 'xd://memory_search' })).toBe('ask');
		expect(resolveUrlWriteGateAction({ safety: makeSafety(), policyKey: 'proc' })).toBe('ask');
	});

	it('allow 规则命中：pass；deny 规则命中：reject', () => {
		const allow = makeSafety({
			toolPermissionRules: [{ behavior: 'allow', toolName: 'xd://memory_search' }],
		});
		expect(resolveUrlWriteGateAction({ safety: allow, policyKey: 'xd://memory_search' })).toBe('pass');
		const deny = makeSafety({
			toolPermissionRules: [{ behavior: 'deny', toolName: 'xd://memory_search' }],
		});
		expect(resolveUrlWriteGateAction({ safety: deny, policyKey: 'xd://memory_search' })).toBe('reject');
	});

	it('always 档无 ask 规则：pass；显式 ask 规则优先于 always 档', () => {
		const always = makeSafety({ shellPermissionMode: 'always' });
		expect(resolveUrlWriteGateAction({ safety: always, policyKey: 'xd://shell' })).toBe('pass');
		const alwaysAsk = makeSafety({
			shellPermissionMode: 'always',
			toolPermissionRules: [{ behavior: 'ask', toolName: 'xd://shell' }],
		});
		expect(resolveUrlWriteGateAction({ safety: alwaysAsk, policyKey: 'xd://shell' })).toBe('ask');
	});

	it('url 入规则引擎匹配字段：ruleContent 命中目标 URL 时 deny 生效；无 url 时不命中', () => {
		const denyByPath = makeSafety({
			toolPermissionRules: [{ behavior: 'deny', toolName: 'local', ruleContent: 'local://secrets' }],
		});
		// info 带 url：归一 path 进匹配字段，ruleContent 子串命中 → reject
		expect(
			resolveUrlWriteGateAction({ safety: denyByPath, policyKey: 'local', url: 'local://secrets/keys.txt' }),
		).toBe('reject');
		// info 不带 url：匹配字段为空，规则不命中 → fail-closed ask
		expect(resolveUrlWriteGateAction({ safety: denyByPath, policyKey: 'local' })).toBe('ask');
		// info url 与规则目标无关：不命中 → ask（不误伤）
		expect(
			resolveUrlWriteGateAction({ safety: denyByPath, policyKey: 'local', url: 'local://notes/draft.md' }),
		).toBe('ask');
	});

	it('url 入规则引擎匹配字段：allow 规则按目标 URL 命中时 pass', () => {
		const allowByPath = makeSafety({
			shellPermissionMode: 'rules',
			toolPermissionRules: [{ behavior: 'allow', toolName: 'local', ruleContent: 'local://notes' }],
		});
		expect(
			resolveUrlWriteGateAction({ safety: allowByPath, policyKey: 'local', url: 'local://notes/a.md' }),
		).toBe('pass');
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
