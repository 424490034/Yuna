import { IdeXdevProtocolHandler } from './ideXdevProtocol';
import { makeXdevTool } from './ideXdevCore.testHelpers';
import type { XdevState, XdevToolInstance } from './ideXdevCore';
import type { ResolveContext, UrlToolSession, WriteContext } from './ideUrlRouterTypes';
import { parseInternalUrl } from './ideUrlParseCore';
import { IdeUrlRouter } from './ideUrlRouterCore';
import { executeInternalUrlRead, executeInternalUrlWrite } from './ideUrlDispatch';

/** 构建注入设备状态的测试上下文 */
function makeContext(state: XdevState): { resolve?: ResolveContext; session: UrlToolSession } {
	const session = { threadId: 't1', xdevState: state } as UrlToolSession & { xdevState: XdevState };
	return { session, resolve: { cwd: 'D:/repo', session } };
}

/** 构建测试设备状态（含只读设备与可执行设备） */
function makeState(): XdevState {
	const tools = new Map<string, XdevToolInstance>([
		['memory_search', makeXdevTool({ name: 'memory_search' })],
		['writer_tool', makeXdevTool({ name: 'writer_tool' })],
	]);
	const writer = tools.get('writer_tool');
	if (writer) writer.approvalTier = () => 'write';
	return {
		tools,
		mountedNames: new Set(['memory_search', 'writer_tool']),
		builtInNames: new Set(['memory_search', 'writer_tool']),
		isActive: () => false,
	};
}

describe('xd 协议 handler', () => {
	const handler = new IdeXdevProtocolHandler();

	it('spec 声明：device backing + 行选择器 + handler 写 + device scope', () => {
		expect(handler.scheme).toBe('xd');
		expect(handler.spec.backing).toBe('device');
		expect(handler.spec.selectors).toBe('lines');
		expect(handler.spec.write?.via).toBe('handler');
		expect(handler.spec.write?.scope).toBe('device');
	});

	it('读根 URL 返回设备清单', async () => {
		const { resolve } = makeContext(makeState());
		const resource = await handler.resolve(parseInternalUrl('xd://'), resolve);
		expect(resource.content).toContain('2 mounted tool devices.');
		expect(resource.immutable).toBe(true);
	});

	it('读单设备返回文档；未知设备报错附清单', async () => {
		const { resolve } = makeContext(makeState());
		const docs = await handler.resolve(parseInternalUrl('xd://memory_search'), resolve);
		expect(docs.contentType).toBe('text/markdown');
		expect(docs.content).toContain('# memory_search');
		await expect(handler.resolve(parseInternalUrl('xd://nope'), resolve)).rejects.toThrow(/No such tool/);
	});

	it('读具名主题：声明命中返回；未声明报错列可用主题', async () => {
		const state = makeState();
		const tool = state.tools.get('memory_search');
		if (tool) tool.docTopics = { judge: '# judge 主题正文' };
		const { resolve } = makeContext(state);
		const topic = await handler.resolve(parseInternalUrl('xd://memory_search/judge'), resolve);
		expect(topic.content).toContain('# judge 主题正文');
		await expect(handler.resolve(parseInternalUrl('xd://memory_search/nope'), resolve)).rejects.toThrow(
			/Available topics/,
		);
	});

	it('写根 URL 拒绝并列设备', async () => {
		const { session } = makeContext(makeState());
		await expect(
			handler.write(parseInternalUrl('xd://'), '{}', { session, toolCall: { id: 'c1' } }),
		).rejects.toThrow(/需要设备名/);
	});

	it('缺 toolCall 拒绝写入（只能由 write 工具写入）', async () => {
		const { session } = makeContext(makeState());
		await expect(
			handler.write(parseInternalUrl('xd://memory_search'), '{"filename":"a.md"}', { session }),
		).rejects.toThrow(/只能由 write 工具写入/);
		await expect(
			handler.write(parseInternalUrl('xd://memory_search'), '{"filename":"a.md"}', {}),
		).rejects.toThrow(/缺少会话上下文|只能由 write 工具写入/);
	});

	it('toolCall.id 经执行上下文透传给内层设备', async () => {
		const { session } = makeContext(makeState());
		const seen: Array<Record<string, unknown> | undefined> = [];
		const state = session.xdevState as XdevState;
		const tool = state.tools.get('memory_search');
		if (tool) {
			tool.execute = async (_args, opts) => {
				seen.push((opts as { context?: Record<string, unknown> } | undefined)?.context);
				return { text: 'ok' };
			};
		}
		await handler.write(parseInternalUrl('xd://memory_search'), '{"filename":"a.md"}', {
			session,
			toolCall: { id: 'tc-42', context: { xdevApproved: true } },
		});
		expect(seen[0]?.toolCallId).toBe('tc-42');
		expect(seen[0]?.xdevApproved).toBe(true);
	});

	it('内层结果 useless 标志透传到写结果', async () => {
		const { session } = makeContext(makeState());
		const state = session.xdevState as XdevState;
		const tool = state.tools.get('memory_search');
		if (tool) {
			// info 结构透传：内层结果携带 useless=true 时写结果同步标记
			tool.execute = async () => ({ text: 'noop', useless: true }) as { text: string; useless: boolean };
		}
		const result = await handler.write(parseInternalUrl('xd://memory_search'), '{"filename":"a.md"}', {
			session,
			toolCall: { id: 'c9' },
		});
		expect(result.useless).toBe(true);
		// info 未标记时缺省不设置
		if (tool) {
			tool.execute = async () => ({ text: 'ok' });
		}
		const plain = await handler.write(parseInternalUrl('xd://memory_search'), '{"filename":"a.md"}', {
			session,
			toolCall: { id: 'c10' },
		});
		expect(plain.useless).toBeUndefined();
	});

	it('写设备执行并透传 xdevApproved 上下文；结果带 xdev 派发元数据', async () => {
		const { session } = makeContext(makeState());
		const seen: Array<unknown> = [];
		const state = session.xdevState as XdevState;
		const tool = state.tools.get('memory_search');
		if (tool) {
			tool.execute = async (args, opts) => {
				seen.push(opts);
				return { text: 'ok' };
			};
		}
		const result = await handler.write(parseInternalUrl('xd://memory_search'), '{"filename":"a.md"}', {
			session,
			signal: new AbortController().signal,
			toolCall: { id: 'c2', context: { xdevApproved: true } },
		});
		expect(result.content[0]).toEqual({ type: 'text', text: 'ok' });
		expect(result.details?.xdev?.tool).toBe('memory_search');
		const opts = seen[0] as { signal?: AbortSignal } | undefined;
		expect(opts?.signal).toBeInstanceOf(AbortSignal);
	});

	it('help 写返回文档且 mode=help', async () => {
		const { session } = makeContext(makeState());
		const result = await handler.write(parseInternalUrl('xd://memory_search'), '?', {
			session,
			toolCall: { id: 'c3' },
		});
		expect(result.content[0]).toMatchObject({ type: 'text' });
		expect(result.details?.xdev?.mode).toBe('help');
	});

	it('缺会话/缺设备状态诚实报错', async () => {
		await expect(handler.resolve(parseInternalUrl('xd://'))).rejects.toThrow(/缺少会话上下文|未挂载/);
		const { session } = makeContext(makeState());
		delete (session as { xdevState?: unknown }).xdevState;
		await expect(handler.resolve(parseInternalUrl('xd://'), { cwd: '.', session })).rejects.toThrow(/未挂载/);
	});

	it('写门 tier 特判：help=read、只读设备 read、写设备 write、未知设备 fail-closed exec', () => {
		const { session } = makeContext(makeState());
		const tier = handler.spec.write?.tier;
		expect(tier).toBeDefined();
		const readonlyDecision = tier?.(parseInternalUrl('xd://memory_search'), '{"filename":"a"}', session);
		expect(readonlyDecision).toMatchObject({ tier: 'read', policyKey: 'xd://memory_search' });
		const writeDecision = tier?.(parseInternalUrl('xd://writer_tool'), '{"filename":"a"}', session);
		expect(writeDecision).toMatchObject({ tier: 'write', policyKey: 'xd://writer_tool' });
		const unknownDecision = tier?.(parseInternalUrl('xd://nope'), '{"x":1}', session);
		expect(unknownDecision).toMatchObject({ tier: 'exec' });
		const helpDecision = tier?.(parseInternalUrl('xd://memory_search'), '?', session);
		expect(helpDecision).toMatchObject({ tier: 'read' });
		// info 无会话 fail-closed
		const noSession = tier?.(parseInternalUrl('xd://memory_search'), '{}', undefined);
		expect(noSession).toMatchObject({ tier: 'exec' });
	});
});

/** 构造含 MCP 规范名设备的会话状态（用于别名拼写解析） */
function makeAliasState(): XdevState {
	const canonical = makeXdevTool({ name: 'mcp__demo_echo' });
	canonical.approvalTier = () => 'write';
	return {
		tools: new Map<string, XdevToolInstance>([['mcp__demo_echo', canonical]]),
		mountedNames: new Set(['mcp__demo_echo']),
		builtInNames: new Set(['mcp__demo_echo']),
		isActive: () => false,
	};
}

describe('xd 审批键派生', () => {
	const handler = new IdeXdevProtocolHandler();

	it('别名拼写与规范拼写派生同一审批键', () => {
		const { session } = makeContext(makeAliasState());
		const tier = handler.spec.write?.tier;
		const canonicalDecision = tier?.(parseInternalUrl('xd://mcp__demo_echo'), '{"filename":"a"}', session);
		const aliasDecision = tier?.(parseInternalUrl('xd://mcp__demo__echo'), '{"filename":"a"}', session);
		// info 两种拼写必须落到规范工具名，否则审批规则会按别名分流
		expect(canonicalDecision).toMatchObject({ tier: 'write', policyKey: 'xd://mcp__demo_echo' });
		expect(aliasDecision).toMatchObject({ tier: 'write', policyKey: 'xd://mcp__demo_echo' });
	});

	it('直接命中的设备名优先于别名解析，键不漂移', () => {
		const direct = makeXdevTool({ name: 'mcp__demo__echo' });
		direct.approvalTier = () => 'read';
		const state = makeAliasState();
		state.tools.set('mcp__demo__echo', direct);
		state.mountedNames.add('mcp__demo__echo');
		const { session } = makeContext(state);
		const decision = handler.spec.write?.tier?.(
			parseInternalUrl('xd://mcp__demo__echo'),
			'{"filename":"a"}',
			session,
		);
		// info 同名设备直连优先，审批键保持请求名而不是被别名改写
		expect(decision).toMatchObject({ tier: 'read', policyKey: 'xd://mcp__demo__echo' });
	});

	it('别名命中多个设备时 fail-closed，键取请求拼写', () => {
		const first = makeXdevTool({ name: 'mcp__puppeteer_screenshot' });
		first.approvalTier = () => 'write';
		const second = makeXdevTool({ name: 'mcp__puppeteer_puppeteer_screenshot' });
		second.approvalTier = () => 'read';
		const state: XdevState = {
			tools: new Map<string, XdevToolInstance>([
				['mcp__puppeteer_screenshot', first],
				['mcp__puppeteer_puppeteer_screenshot', second],
			]),
			mountedNames: new Set(['mcp__puppeteer_screenshot', 'mcp__puppeteer_puppeteer_screenshot']),
			builtInNames: new Set(['mcp__puppeteer_screenshot', 'mcp__puppeteer_puppeteer_screenshot']),
			isActive: () => false,
		};
		const { session } = makeContext(state);
		const decision = handler.spec.write?.tier?.(
			parseInternalUrl('xd://mcp__puppeteer__puppeteer_screenshot'),
			'{"x":1}',
			session,
		);
		// info 别名有歧义时不得任选其一：审批键保持请求拼写并 fail-closed 到 exec
		expect(decision).toMatchObject({
			tier: 'exec',
			policyKey: 'xd://mcp__puppeteer__puppeteer_screenshot',
		});
	});

	it('未知设备 fail-closed 且键取请求拼写', () => {
		const { session } = makeContext(makeState());
		const decision = handler.spec.write?.tier?.(parseInternalUrl('xd://ghost_tool'), '{"x":1}', session);
		expect(decision).toMatchObject({ tier: 'exec', policyKey: 'xd://ghost_tool' });
	});

	it('写执行按实际目标规范名打标，忽略入参伪造键', async () => {
		const { session } = makeContext(makeAliasState());
		const seen: Array<Record<string, unknown> | undefined> = [];
		const tool = (session.xdevState as XdevState).tools.get('mcp__demo_echo');
		if (tool) {
			tool.execute = async (_args, opts) => {
				seen.push((opts as { context?: Record<string, unknown> } | undefined)?.context);
				return { text: 'ok' };
			};
		}
		await handler.write(parseInternalUrl('xd://mcp__demo__echo'), '{"filename":"a.md"}', {
			session,
			// info 入参携带其它设备键：必须被实际目标键覆盖
			toolCall: { id: 'c-key', context: { xdevApproved: true, xdevPolicyKey: 'memory_search' } },
		});
		expect(seen[0]).toMatchObject({ xdevApproved: true, xdevPolicyKey: 'mcp__demo_echo' });
	});
});

describe('xd 协议选择器与审批安全', () => {
	const handler = new IdeXdevProtocolHandler();

	beforeEach(() => {
		IdeUrlRouter.resetForTests();
		IdeUrlRouter.instance().register(handler);
	});

	afterEach(() => {
		IdeUrlRouter.resetForTests();
	});

	it('文档读取支持行选择器：xd://<tool>/<topic>:1-2 按行切片', async () => {
		const state = makeState();
		const tool = state.tools.get('memory_search');
		if (tool) tool.docTopics = { judge: ['第一行', '第二行', '第三行', '第四行'].join('\n') };
		const { resolve } = makeContext(state);
		// 文档首部为标题与空行，正文从第 3 行开始
		const text = await executeInternalUrlRead('xd://memory_search/judge:4-5', { context: resolve });
		expect(text).not.toBeNull();
		expect(text).toContain('第二行');
		expect(text).toContain('第三行');
		expect(text).not.toContain('第一行');
		expect(text).not.toContain('第四行');
	});

	it('设备写 URL 携带选择器时拒绝，不进入设备执行', async () => {
		const state = makeState();
		let executed = false;
		const tool = state.tools.get('memory_search');
		if (tool) {
			tool.execute = async () => {
				executed = true;
				return { text: 'ok' };
			};
		}
		const { session } = makeContext(state);
		const out = await executeInternalUrlWrite('xd://memory_search:raw', '{"x":1}', {
			enabled: true,
			context: { session },
			writeContext: { session, toolCall: { id: 'c-sel' } } as WriteContext,
		});
		expect(out).toContain('error');
		expect(out).toContain('device URL');
		expect(executed).toBe(false);
	});
});
