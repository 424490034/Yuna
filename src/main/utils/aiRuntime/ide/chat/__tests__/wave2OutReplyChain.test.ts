/**
 * @jest-environment node
 */
// info 波次2 A/G：out:// 用户可见回复链（write 详情回填 + 线程注入缝 + shell 重定向投递）
// info 与 dispatch 层结构化日志（scheme/operation/error + 目标与 query 脱敏）
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

// info 结构化日志断言数据源（jest 下 electron-log 走 mock，warn 为 jest.fn）
import { aiLogger } from '../../../../logger';
import { IdeUrlRouter } from '../ideUrlRouterCore';
import { IdeOutUrlHandler, setOutRepliesActive } from '../ideOutUrlCore';
import {
	deliverOutReply,
	executeInternalUrlRead,
	executeInternalUrlWrite,
	hasOutReplyInjector,
	releaseOutReplyInjector,
	setOutReplyInjector,
} from '../ideUrlDispatch';
import { createOutReplyDeliverer, IdeUrlShellFsSession } from '../ideUrlShellFs';
import type { ProtocolHandler, ResolveContext, UrlToolSession } from '../ideUrlRouterTypes';

/** aiLogger.warn 的 jest mock 形态（jest 环境 electron-log 为 mock 实现） */
const warnMock = aiLogger.warn as unknown as jest.Mock;

/** 构建会话上下文（out:// 写分流用） */
function makeContext(threadId: string, cwd: string): { context: ResolveContext; session: UrlToolSession } {
	return { context: { cwd, session: { threadId } }, session: { threadId } };
}

describe('out:// 用户可见回复链（write 详情 + 线程注入缝）', () => {
	beforeEach(() => {
		IdeUrlRouter.resetForTests();
		IdeUrlRouter.instance().register(new IdeOutUrlHandler());
		setOutRepliesActive(true);
		warnMock.mockClear();
	});

	afterEach(() => {
		setOutReplyInjector('t1', undefined);
		setOutRepliesActive(false);
		IdeUrlRouter.resetForTests();
	});

	it('write out://：结果文本不变，详情回填 reply 正文与 useless 标记', async () => {
		const { context, session } = makeContext('t1', os.tmpdir());
		const details: { reply?: string; useless?: boolean } = {};
		const result = await executeInternalUrlWrite('out://', '回合中回复 **正文**', {
			enabled: true,
			context,
			writeContext: { session, toolCall: { id: 'c1' } },
			details,
		});
		// info 模型侧文案保持既有形态（Shown to the user.），回复正文不再被丢弃
		expect(result).toBe('Shown to the user.');
		expect(details.reply).toBe('回合中回复 **正文**');
		expect(details.useless).toBe(true);
	});

	it('write out://：线程注入缝收到回复正文（转录注入的唯一来源）', async () => {
		const { context, session } = makeContext('t1', os.tmpdir());
		const delivered: string[] = [];
		setOutReplyInjector('t1', (reply) => void delivered.push(reply));
		expect(hasOutReplyInjector('t1')).toBe(true);
		await executeInternalUrlWrite('out://', '注入正文', {
			enabled: true,
			context,
			writeContext: { session, toolCall: { id: 'c2' } },
		});
		expect(delivered).toEqual(['注入正文']);
	});

	it('write out://：线程未登记注入器时不投递（装配缺失即丢弃，不静默错投）', async () => {
		const { context, session } = makeContext('t2', os.tmpdir());
		const delivered: string[] = [];
		setOutReplyInjector('t1', (reply) => void delivered.push(reply));
		await executeInternalUrlWrite('out://', '别的线程的回复', {
			enabled: true,
			context,
			writeContext: { session, toolCall: { id: 'c3' } },
		});
		expect(delivered).toEqual([]);
		expect(hasOutReplyInjector('t2')).toBe(false);
		// info deliverOutReply 对空白文本恒不投递
		expect(deliverOutReply('t1', '   ')).toBe(false);
		expect(delivered).toEqual([]);
	});

	it('write out://：空白内容被 handler 拒绝（详情与注入缝均不产生）', async () => {
		const { context, session } = makeContext('t1', os.tmpdir());
		const delivered: string[] = [];
		setOutReplyInjector('t1', (reply) => void delivered.push(reply));
		const details: { reply?: string } = {};
		const result = await executeInternalUrlWrite('out://', '   ', {
			enabled: true,
			context,
			writeContext: { session, toolCall: { id: 'c4' } },
			details,
		});
		expect(result).toContain('error:');
		expect(details.reply).toBeUndefined();
		expect(delivered).toEqual([]);
	});

	it('write out://：子代理（taskDepth>0）拒绝且不投递', async () => {
		const { context } = makeContext('t1', os.tmpdir());
		const delivered: string[] = [];
		setOutReplyInjector('t1', (reply) => void delivered.push(reply));
		const result = await executeInternalUrlWrite('out://', '子代理回复', {
			enabled: true,
			context,
			writeContext: {
				session: { threadId: 't1' },
				toolCall: { id: 'c5' },
				taskDepth: 1,
			},
		});
		expect(result).toContain('error:');
		expect(result).toContain('Subagents cannot reply');
		expect(delivered).toEqual([]);
	});

	it('releaseOutReplyInjector：仅摘除本轮登记（回退重跑轮在途注册不被误摘）', () => {
		const first = (): void => undefined;
		const second = (): void => undefined;
		setOutReplyInjector('t1', first);
		// info 重跑轮覆盖登记后，上一轮按引用注销不生效
		setOutReplyInjector('t1', second);
		releaseOutReplyInjector('t1', first);
		expect(hasOutReplyInjector('t1')).toBe(true);
		// info 本轮自己的引用注销才真正摘除
		releaseOutReplyInjector('t1', second);
		expect(hasOutReplyInjector('t1')).toBe(false);
	});
});

describe('shell 重定向回复投递（onReply 走同一注入缝）', () => {
	/** 命令改写产物落槽（替代真实 shell 写重定向） */
	async function writeSink(prepared: { replySinks: readonly { tempPath: string }[] }, text: string): Promise<void> {
		const sink = prepared.replySinks[0];
		if (!sink) throw new Error('missing reply sink');
		await fs.writeFile(sink.tempPath, text, 'utf8');
	}

	beforeEach(() => {
		IdeUrlRouter.resetForTests();
		IdeUrlRouter.instance().register(new IdeOutUrlHandler());
		setOutRepliesActive(true);
		warnMock.mockClear();
	});

	afterEach(() => {
		setOutReplyInjector('t1', undefined);
		setOutRepliesActive(false);
		IdeUrlRouter.resetForTests();
	});

	it('finalize 投递：deliver 经 createOutReplyDeliverer 注入转录，回复同时留在 finalize 结果', async () => {
		const delivered: string[] = [];
		setOutReplyInjector('t1', (reply) => void delivered.push(reply));
		const session = new IdeUrlShellFsSession({
			context: { cwd: os.tmpdir(), session: { threadId: 't1' } },
			tier: 'exec',
			// info 与 run_command 装配相同：deliver 回调走线程注入缝
			onReply: createOutReplyDeliverer((text) => {
				deliverOutReply('t1', text);
			}),
		});
		try {
			const shellFamily = process.platform === 'win32' ? ('cmd' as const) : ('posix' as const);
			const prepared = await session.prepareCommand(
				shellFamily === 'cmd' ? 'echo mid-turn reply> out://' : 'echo mid-turn reply > out://',
			);
			expect(prepared.replySinks).toHaveLength(1);
			await writeSink(prepared, 'mid-turn reply');
			const finalized = await session.finalize(prepared);
			expect(finalized.replies.join('\n')).toContain('mid-turn reply');
			expect(delivered).toEqual(['mid-turn reply']);
		} finally {
			await session.dispose();
		}
	});

	it('finalize：空白槽不投递（注入缝不触发）', async () => {
		const delivered: string[] = [];
		setOutReplyInjector('t1', (reply) => void delivered.push(reply));
		const session = new IdeUrlShellFsSession({
			context: { cwd: os.tmpdir(), session: { threadId: 't1' } },
			tier: 'exec',
			onReply: createOutReplyDeliverer((text) => {
				deliverOutReply('t1', text);
			}),
		});
		try {
			const shellFamily = process.platform === 'win32' ? ('cmd' as const) : ('posix' as const);
			const prepared = await session.prepareCommand(
				shellFamily === 'cmd' ? 'echo pad> out://' : 'echo pad > out://',
			);
			await writeSink(prepared, '   \n');
			const finalized = await session.finalize(prepared);
			expect(finalized.replies).toEqual([]);
			expect(delivered).toEqual([]);
		} finally {
			await session.dispose();
		}
	});

	it('finalize：轮次中止不投递（cancelled 语义）', async () => {
		const delivered: string[] = [];
		setOutReplyInjector('t1', (reply) => void delivered.push(reply));
		const session = new IdeUrlShellFsSession({
			context: { cwd: os.tmpdir(), session: { threadId: 't1' } },
			tier: 'exec',
			onReply: createOutReplyDeliverer((text) => {
				deliverOutReply('t1', text);
			}),
		});
		try {
			const shellFamily = process.platform === 'win32' ? ('cmd' as const) : ('posix' as const);
			const prepared = await session.prepareCommand(
				shellFamily === 'cmd' ? 'echo aborted> out://' : 'echo aborted > out://',
			);
			await writeSink(prepared, 'aborted reply');
			const finalized = await session.finalize(prepared, { cancelled: true });
			expect(finalized.replies).toEqual([]);
			expect(delivered).toEqual([]);
		} finally {
			await session.dispose();
		}
	});
});

/** 只读即抛的探测 handler（read 错误路径日志用；正文带敏感 query） */
const leakingHandler: ProtocolHandler = {
	scheme: 'leak',
	spec: { backing: 'virtual', selectors: 'none', immutable: true },
	async resolve() {
		throw new Error('upstream rejected leak://x?token=SUPER_SECRET');
	},
};

/** 需审批的写 handler（write 档位触发审批链；用于审批拒绝日志断言） */
const gatedHandler: ProtocolHandler = {
	scheme: 'gated',
	spec: {
		backing: 'virtual',
		selectors: 'none',
		immutable: true,
		write: {
			via: 'handler',
			payload: 'verbatim',
			scope: 'coordination',
			tier: () => 'write',
		},
	},
	async resolve(url) {
		return { url: url.href, content: 'gated', contentType: 'text/plain' };
	},
	async write() {
		return { content: [{ type: 'text', text: 'written' }] };
	},
};

describe('dispatch 层结构化日志（scheme/operation/error + 脱敏）', () => {
	beforeEach(() => {
		IdeUrlRouter.resetForTests();
		warnMock.mockClear();
	});

	afterEach(() => {
		setOutRepliesActive(false);
		IdeUrlRouter.resetForTests();
	});

	/** 取最近一次 dispatch failure 日志载荷 */
	function lastFailurePayload(): Record<string, unknown> {
		const call = warnMock.mock.calls.find((args) => args[0] === '[ide-url] dispatch failure');
		expect(call).toBeDefined();
		expect(typeof call?.[1]).toBe('object');
		return (call?.[1] ?? {}) as Record<string, unknown>;
	}

	it('read 失败：载荷带 scheme/operation/error，URL query 不落日志', async () => {
		IdeUrlRouter.instance().register(leakingHandler);
		const result = await executeInternalUrlRead('leak://x?token=SUPER_SECRET', {});
		expect(result).toContain('error:');
		const payload = lastFailurePayload();
		expect(payload.scheme).toBe('leak');
		expect(payload.operation).toBe('read');
		expect(typeof payload.error).toBe('string');
		// info 目标串与错误文本都不携带 query 敏感值
		expect(payload.target).toBe('leak://x');
		expect(JSON.stringify(payload)).not.toContain('SUPER_SECRET');
	});

	it('write 审批拒绝：载荷带 scheme/operation/error', async () => {
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-w2-approve-'));
		try {
			IdeUrlRouter.instance().register(gatedHandler);
			setOutRepliesActive(true);
			const decision = await executeInternalUrlWrite('gated://target', 'payload', {
				enabled: true,
				context: { cwd: root, session: { threadId: 't1' } },
				writeContext: { session: { threadId: 't1' }, toolCall: { id: 'c9' } },
				requestApproval: async () => false,
			});
			expect(decision).toContain('error: 用户未批准');
			const payload = lastFailurePayload();
			expect(payload.scheme).toBe('gated');
			expect(payload.operation).toBe('write');
			expect(payload.target).toBe('gated://target');
			expect(typeof payload.error).toBe('string');
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	it('write handler 抛错：载荷带 scheme/operation/error', async () => {
		const failingHandler: ProtocolHandler = {
			scheme: 'boom',
			spec: {
				backing: 'virtual',
				selectors: 'none',
				immutable: true,
				write: { via: 'handler', payload: 'verbatim', scope: 'reply', tier: () => 'read' },
			},
			async resolve(url) {
				return { url: url.href, content: '', contentType: 'text/plain' };
			},
			async write() {
				throw new Error('handler exploded');
			},
		};
		IdeUrlRouter.instance().register(failingHandler);
		const result = await executeInternalUrlWrite('boom://x', 'payload', {
			enabled: true,
			context: { cwd: os.tmpdir(), session: { threadId: 't1' } },
			writeContext: { session: { threadId: 't1' }, toolCall: { id: 'c10' } },
		});
		expect(result).toContain('error:');
		const payload = lastFailurePayload();
		expect(payload.scheme).toBe('boom');
		expect(payload.operation).toBe('write');
		expect(payload.error).toBe('handler exploded');
	});
});
