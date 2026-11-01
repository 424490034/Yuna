import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { parseInternalUrl } from './ideUrlParseCore';
import { IdeHistoryUrlHandler, setHistoryRecordProvider, type HistoryRecordProvider } from './ideHistoryUrlCore';
import { IdeAgentUrlHandler, setSubAgentRecordProvider, type SubAgentRecordProvider } from './ideAgentUrlCore';
import { IdeProcUrlHandler, setAsyncJobControlProvider, type AsyncJobControlProvider } from './ideProcUrlCore';
import { IdeAttachmentUrlHandler } from './ideAttachmentUrlCore';
import { IdeLocalUrlHandler } from './ideLocalUrlCore';
import type { ResolveContext } from './ideUrlRouterTypes';

describe('history:// handler', () => {
	const handler = new IdeHistoryUrlHandler();

	afterEach(() => {
		setHistoryRecordProvider(undefined);
	});

	/** 测试提供方（两线程，t1 当前） */
	function makeProvider(): HistoryRecordProvider {
		return {
			listThreads: () => [
				{ id: 't1', title: '第一会话', createdAt: 1, updatedAt: 100 },
				{ id: 't2', title: '第二会话', createdAt: 2, updatedAt: 50 },
			],
			getMessages: (id) =>
				id === 't1'
					? [
							{ role: 'user', content: '帮我修 bug' },
							{ role: 'assistant', content: '已修复' },
						]
					: undefined,
			getCurrentThreadId: () => 't1',
		};
	}

	it('索引：全线程 + 当前标记；单线程：转录 markdown', async () => {
		setHistoryRecordProvider(makeProvider());
		const index = await handler.resolve(parseInternalUrl('history://'));
		expect(index.content).toContain('history://t1 — 第一会话（当前）');
		const transcript = await handler.resolve(parseInternalUrl('history://t1'));
		expect(transcript.content).toContain('# 第一会话');
		expect(transcript.content).toContain('## user');
		expect(transcript.content).toContain('已修复');
	});

	it('未知线程报错引导索引；provider 未注入诚实报错', async () => {
		setHistoryRecordProvider(makeProvider());
		await expect(handler.resolve(parseInternalUrl('history://nope'))).rejects.toThrow(/Unknown history thread/);
		setHistoryRecordProvider(undefined);
		await expect(handler.resolve(parseInternalUrl('history://'))).rejects.toThrow(/提供方未注入/);
	});
});

describe('agent:// handler', () => {
	const handler = new IdeAgentUrlHandler();

	afterEach(() => {
		setSubAgentRecordProvider(undefined);
	});

	/** 测试提供方（运行中 + 终态 JSON + superseded） */
	function makeProvider(): SubAgentRecordProvider {
		const tasks = [
			{ id: 'ta-1', title: '探索任务', status: 'running', liveOutput: '正在扫描 src/' },
			{ id: 'ta-2', title: '分析任务', status: 'finished', result: '{"result":{"files":3,"ok":true}}' },
			{ id: 'ta-3', title: '旧任务', status: 'finished', result: '历史输出', superseded: true },
		];
		return {
			listTasks: () => tasks,
			getTask: (id) => tasks.find((task) => task.id === id),
		};
	}

	it('索引 + 运行中进度视图（明确非最终结果）', async () => {
		setSubAgentRecordProvider(makeProvider());
		const index = await handler.resolve(parseInternalUrl('agent://'));
		expect(index.content).toContain('agent://ta-1 — 探索任务（running）');
		const progress = await handler.resolve(parseInternalUrl('agent://ta-1'));
		expect(progress.content).toContain('运行中输出为实时进度');
		expect(progress.content).toContain('正在扫描 src/');
	});

	it('终态输出 + JSON 路径提取（value 形态）+ superseded 横幅', async () => {
		setSubAgentRecordProvider(makeProvider());
		const done = await handler.resolve(parseInternalUrl('agent://ta-2'));
		expect(done.content).toContain('分析任务');
		const extracted = await handler.resolve(parseInternalUrl('agent://ta-2/result.files'));
		expect(extracted.shape).toBe('value');
		expect(extracted.content).toBe('3');
		const superseded = await handler.resolve(parseInternalUrl('agent://ta-3'));
		expect(superseded.content).toContain('已被取代');
	});

	it('非 JSON 结果按路径提取报错；未知任务报错', async () => {
		setSubAgentRecordProvider(makeProvider());
		await expect(handler.resolve(parseInternalUrl('agent://ta-2/result.deeper'))).rejects.toThrow(/不存在路径/);
		await expect(handler.resolve(parseInternalUrl('agent://nope'))).rejects.toThrow(/Unknown agent task/);
	});
});

describe('proc:// handler', () => {
	const handler = new IdeProcUrlHandler();
	/** 测试会话（session.threadId 为归属 ownerId） */
	const session = { threadId: 't-proc' };

	afterEach(() => {
		setAsyncJobControlProvider(undefined);
	});

	/** 测试提供方（一台运行中任务 + kill 记录） */
	function makeProvider(): AsyncJobControlProvider & { killed: string[] } {
		const provider = {
			killed: [] as string[],
			listJobs: (ownerId?: string) =>
				ownerId === 't-proc'
					? [
							{
								id: 'job-1',
								title: '测试任务',
								status: 'running',
								resultText: 'listening on 3000',
								type: 'bash',
								startTime: Date.now() - 125_000,
							},
						]
					: [],
			getJob: (id: string, ownerId?: string) =>
				ownerId === 't-proc' && id === 'job-1'
					? {
							id,
							title: '测试任务',
							status: 'running',
							resultText: 'listening on 3000',
							type: 'bash',
							startTime: Date.now() - 125_000,
						}
					: undefined,
			killJob: async (id: string) => {
				provider.killed.push(id);
				return true;
			},
		};
		return provider;
	}

	it('列表 + 单任务状态（会话归属过滤）', async () => {
		setAsyncJobControlProvider(makeProvider());
		const list = await handler.resolve(parseInternalUrl('proc://'), { session });
		expect(list.content).toContain('proc://job-1 [bash] running');
		expect(list.isDirectory).toBe(true);
		const job = await handler.resolve(parseInternalUrl('proc://job-1'), { session });
		expect(job.content).toContain('listening on 3000');
		// info 跨会话（不同 ownerId）不可见
		const other = await handler.resolve(parseInternalUrl('proc://'), { session: { threadId: 't-other' } });
		expect(other.content).toContain('（无后台任务');
	});

	it('kill 写（cancels 语义 + contentOptional）', async () => {
		const provider = makeProvider();
		setAsyncJobControlProvider(provider);
		const result = await handler.write(parseInternalUrl('proc://job-1/kill'), '', { session });
		expect(result.content[0]).toMatchObject({ type: 'text' });
		expect((result.content[0] as { text: string }).text).toContain('已终止');
		expect(result.details?.proc?.action).toBe('kill');
		// info spec.contentOptional 仅 kill 生效
		expect(handler.spec.write?.contentOptional?.(parseInternalUrl('proc://job-1/kill'))).toBe(true);
		expect(handler.spec.write?.contentOptional?.(parseInternalUrl('proc://job-1'))).toBe(false);
		expect(handler.spec.write?.cancels?.(parseInternalUrl('proc://job-1/kill'))).toBe(true);
	});

	it('非法动作拒绝；未知任务拒绝；stdin/mode 被拒绝并引导', async () => {
		const provider = makeProvider();
		setAsyncJobControlProvider(provider);
		await expect(
			handler.write(parseInternalUrl('proc://job-1/nope'), 'x', { session }),
		).rejects.toThrow(/可用形态/);
		await expect(
			handler.write(parseInternalUrl('proc://nope/kill'), '', { session }),
		).rejects.toThrow(/未找到/);
		// info 进程内任务 stdin 被精准拒绝并引导 kill
		await expect(
			handler.write(parseInternalUrl('proc://job-1'), 'quit\n', { session }),
		).rejects.toThrow(/进程内任务.*stdin/);
		// info 读 /kill /mode 只读保护
		await expect(handler.resolve(parseInternalUrl('proc://job-1/kill'), { session })).rejects.toThrow(
			/只可写入/,
		);
		await expect(handler.resolve(parseInternalUrl('proc://job-1/mode'), { session })).rejects.toThrow(
			/只可写入/,
		);
	});
});

describe('attachment:// handler', () => {
	const handler = new IdeAttachmentUrlHandler();

	it('编号全等匹配：命中返回说明 + locate 源路径', async () => {
		const context: ResolveContext = {
			attachments: [{ uri: 'attachment://1', mimeType: 'image/png', sourcePath: 'D:/img/a.png', label: '截图1' }],
		};
		const resource = await handler.resolve(parseInternalUrl('attachment://1'), context);
		expect(resource.content).toContain('截图1');
		expect(resource.content).toContain('image/png');
		expect(resource.sourcePath).toBe('D:/img/a.png');
		expect(await handler.locate(parseInternalUrl('attachment://1'), context)).toBe('D:/img/a.png');
	});

	it('未命中报错列全部可用 URI；无附件提示先挂图', async () => {
		const context: ResolveContext = {
			attachments: [{ uri: 'attachment://2', mimeType: 'image/jpeg' }],
		};
		await expect(handler.resolve(parseInternalUrl('attachment://1'), context)).rejects.toThrow(
			/attachment:\/\/2/,
		);
		await expect(handler.resolve(parseInternalUrl('attachment://1'), {})).rejects.toThrow(/attach an image first/);
	});
});

describe('local:// handler', () => {
	const handler = new IdeLocalUrlHandler();

	it('根列表 + 写落盘读回（locate create + 文件管道）', async () => {
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-local-'));
		try {
			const context: ResolveContext = { cwd: root, localProtocolOptions: { sessionId: 't1', overrideRoot: root } };
			// info locate create 返回词法路径（写管道落点）
			const target = await handler.locate(parseInternalUrl('local://notes/plan.md'), context, { create: true });
			expect(target).toBe(path.join(root, 'notes', 'plan.md'));
			await fs.mkdir(path.dirname(target ?? ''), { recursive: true });
			await fs.writeFile(target ?? '', '# 计划正文\n', 'utf8');
			// info 读回：文件内容 + notes 携带写入指引
			const resource = await handler.resolve(parseInternalUrl('local://notes/plan.md'), context);
			expect(resource.content).toContain('计划正文');
			expect(resource.notes?.[0]).toContain('write path local://');
			// info 根列表
			const listing = await handler.resolve(parseInternalUrl('local://'), context);
			expect(listing.content).toContain('notes/plan.md');
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	it('遍历拒绝；非文本文件给指引资源；根 URL 未带会话报错', async () => {
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-local2-'));
		try {
			const context: ResolveContext = { cwd: root, localProtocolOptions: { sessionId: 't1', overrideRoot: root } };
			await expect(handler.resolve(parseInternalUrl('local://../escape'), context)).rejects.toThrow(
				/traversal|escapes/,
			);
			await fs.writeFile(path.join(root, 'img.png'), Buffer.from([0x89, 0x50]));
			const binary = await handler.resolve(parseInternalUrl('local://img.png'), context);
			expect(binary.content).toContain('Cannot read binary');
			await expect(handler.resolve(parseInternalUrl('local://x.md'))).rejects.toThrow(/No session/);
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	it('spec：sandbox 写 via=file + read 档 + 单斜杠别名', () => {
		expect(handler.spec.write?.via).toBe('file');
		expect(handler.spec.write?.scope).toBe('sandbox');
		expect(handler.spec.write?.tier(parseInternalUrl('local://x'), 'x', undefined)).toBe('read');
		expect(handler.spec.singleSlashAlias).toBe(true);
	});
});
