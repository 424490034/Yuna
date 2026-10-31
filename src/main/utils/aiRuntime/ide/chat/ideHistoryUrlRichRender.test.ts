/**
 * history:// 富转录与协议自洽测试（Entry 级渲染 / 磁盘格式化 / 索引五列 /
 * 补全缓存 / locate 磁盘回退 / 运行中占位 / spec 与错误文案）。
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
	IdeHistoryUrlHandler,
	resetHistoryCompletionCacheForTests,
	setHistoryRecordProvider,
	type HistoryRecordProvider,
	type IdeHistoryMessage,
	type IdeHistoryThread,
} from './ideHistoryUrlCore';
import {
	registerArtifactsDir,
	resetRegisteredArtifactDirsForTests,
} from '../registry/registryHelpersCore';
import { AgentRegistryCore } from '../registry/agentRegistryCore';
import { writeSessionFile } from '../session/sessionJsonlCore';
import type { SessionEntry } from '../session/sessionEntriesCore';
import type { InternalUrl, ResolveContext } from './ideUrlRouterTypes';

/** provider 可选入参（线程/消息/富转录/会话文件按测试按需注入） */
interface ProviderOptions {
	/** 线程列表（缺省内存线程 mem-1） */
	threads?: IdeHistoryThread[];
	/** 消息投影读取器（缺省无消息） */
	messages?: (threadId: string) => IdeHistoryMessage[] | undefined;
	/** 富转录 entry（存在即优先于消息投影） */
	entries?: SessionEntry[];
	/** 会话文件路径读取器 */
	sessionFile?: (id: string) => string | undefined;
}

/** 最小 InternalUrl 桩（rawHref 由 href 供给，供 current 路由校验） */
function makeUrl(host: string): InternalUrl {
	return {
		rawHost: host,
		hostname: host,
		href: `history://${host}`,
		rawHref: `history://${host}`,
	} as unknown as InternalUrl;
}

/** 任意 history URL 桩（保留 rawHref/pathname，供子路由形态测试） */
function makeHrefUrl(href: string): InternalUrl {
	const afterScheme = href.slice('history://'.length);
	const [host = '', rest = ''] = afterScheme.split('/');
	return {
		rawHost: host,
		hostname: host,
		href,
		rawHref: href,
		pathname: rest ? `/${rest}` : '/',
	} as unknown as InternalUrl;
}

/** 构造 provider（数据源按测试按需注入） */
function makeProvider(options?: ProviderOptions): HistoryRecordProvider {
	return {
		listThreads: () => options?.threads ?? [{ id: 'mem-1', title: '内存线程', createdAt: 1, updatedAt: 2 }],
		getMessages: options?.messages ?? (() => undefined),
		getCurrentThreadId: () => 'mem-1',
		...(options?.sessionFile ? { getSessionFile: options.sessionFile } : {}),
		...(options?.entries ? { getTranscriptEntries: () => options.entries } : {}),
	};
}

/** 富转录 fixture：线性分支上的结构化消息 + 压缩边界 + 分叉摘要 + 重置边界 + marker 条目 */
function richEntries(): SessionEntry[] {
	return [
		{
			id: 'm1',
			parentId: null,
			timestamp: 1,
			kind: 'message',
			role: 'assistant',
			content: '已调用工具',
			blocks: [
				{ type: 'text', text: '已调用工具' },
				{ type: 'thinking', text: '先读文件' },
				{ type: 'tool-call', toolCallId: 'c1', toolName: 'read_file', input: { relPath: 'a.ts' } },
				{ type: 'image', mediaType: 'image/png', data: 'abc123' },
			],
		},
		{ id: 'm2', parentId: 'm1', timestamp: 2, kind: 'message', role: 'user', content: '再改一下' },
		{
			id: 'cp1',
			parentId: 'm2',
			timestamp: 3,
			kind: 'compaction',
			summary: '压缩摘要正文',
			firstKeptEntryId: 'm2',
			tokensBefore: 12000,
		},
		{ id: 'bs1', parentId: 'cp1', timestamp: 4, kind: 'branch_summary', summary: '分叉摘要正文' },
		{ id: 'rb1', parentId: 'bs1', timestamp: 5, kind: 'reset_boundary' },
		{ id: 'lb1', parentId: 'rb1', timestamp: 6, kind: 'label', label: '检查点' },
	];
}

describe('history:// 富转录渲染', () => {
	afterEach(() => {
		setHistoryRecordProvider(undefined);
	});

	it('entry 级渲染：Entry 标头 + Parent/Timestamp + 结构化块 + 压缩与分叉边界', async () => {
		setHistoryRecordProvider(makeProvider({ entries: richEntries() }));
		const resource = await new IdeHistoryUrlHandler().resolve(makeUrl('mem-1'));
		// info Entry 标头与元数据
		expect(resource.content).toContain('## Entry m1 · message');
		expect(resource.content).toContain('Parent: root');
		expect(resource.content).toContain('Timestamp: 1');
		// info 结构化块（tool-call 围栏 / thinking / 图片元数据）
		expect(resource.content).toContain('#### tool call: read_file (c1)');
		expect(resource.content).toContain('"relPath": "a.ts"');
		expect(resource.content).toContain('<thinking>');
		expect(resource.content).toContain('先读文件');
		expect(resource.content).toContain('[image: image/png, 6 base64 chars omitted]');
		// info 压缩边界（firstKept/tokensBefore）与分叉摘要
		expect(resource.content).toContain('> Context window boundary: compaction');
		expect(resource.content).toContain('First kept entry: m2');
		expect(resource.content).toContain('Tokens before: 12000');
		expect(resource.content).toContain('压缩摘要正文');
		expect(resource.content).toContain('## Entry bs1 · branch_summary');
		expect(resource.content).toContain('From entry: cp1');
		expect(resource.content).toContain('> Context window boundary: reset');
		// info marker kind 以紧凑 JSON 围栏保真呈现
		expect(resource.content).toContain('"kind":"label"');
	});

	it('执行类消息与超联合块形态保真渲染（状态行 / 加密思考标记 / 服务端工具 / 回退）', async () => {
		// info 外部导入的会话可能携带本数据模型不产生的角色与块形态，按读盘容错渲染且不丢载荷
		const foreignEntries = [
			{
				id: 'x1',
				parentId: null,
				timestamp: 1,
				kind: 'message',
				role: 'bashExecution',
				command: 'ls -la',
				output: 'file1\nfile2',
				exitCode: 0,
				meta: { cancelled: false },
			},
			{
				id: 'x2',
				parentId: 'x1',
				timestamp: 2,
				kind: 'message',
				role: 'pythonExecution',
				code: 'print(1)',
				output: '1',
				exitCode: 2,
			},
			{
				id: 'x3',
				parentId: 'x2',
				timestamp: 3,
				kind: 'message',
				role: 'assistant',
				content: 'ok',
				blocks: [
					{ type: 'text', text: 'ok' },
					{ type: 'redactedThinking', data: 'abcdef' },
					{ type: 'anthropicServerTool', block: { type: 'web_search', query: 'x' } },
					{ type: 'fallback', from: { model: 'm1' }, to: { model: 'm2' } },
				],
			},
		] as unknown as SessionEntry[];
		setHistoryRecordProvider(makeProvider({ entries: foreignEntries }));
		const resource = await new IdeHistoryUrlHandler().resolve(makeUrl('mem-1'));
		expect(resource.content).toContain('→ bashExecution! ls -la ⇒ ok');
		expect(resource.content).toContain('file1');
		expect(resource.content).toContain('#### meta');
		expect(resource.content).toContain('"cancelled":false');
		expect(resource.content).toContain('→ pythonExecution! print(1) ⇒ error · exit 2');
		expect(resource.content).toContain('[redacted thinking: 6 chars omitted]');
		expect(resource.content).toContain('#### server tool: web_search');
		expect(resource.content).toContain('[provider fallback: m1 to m2]');
	});

	it('provider 仅给消息投影时仍按结构化块渲染（无 Entry 元数据退角色级标题）', async () => {
		setHistoryRecordProvider(
			makeProvider({
				messages: () => [
					{
						role: 'assistant',
						content: 'done',
						blocks: [
							{ type: 'tool-result', toolCallId: 'c1', toolName: 'read_file', output: 'ok' },
							{ type: 'text', text: 'done' },
						],
						thinking: '考虑中',
					},
				],
			}),
		);
		const resource = await new IdeHistoryUrlHandler().resolve(makeUrl('mem-1'));
		expect(resource.content).toContain('## assistant');
		expect(resource.content).toContain('#### tool result: read_file (c1)');
		expect(resource.content).toContain('ok');
		expect(resource.content).toContain('考虑中');
		expect(resource.content).not.toContain('## Entry');
	});

	it('异步 provider 富转录为首选数据源（带来源说明）', async () => {
		setHistoryRecordProvider({
			...makeProvider(),
			getTranscriptEntries: () => Promise.resolve(richEntries()),
		});
		const resource = await new IdeHistoryUrlHandler().resolve(makeUrl('mem-1'));
		expect(resource.content).toContain('## Entry m1 · message');
		expect(resource.notes).toContain('Source: session transcript (entries)');
	});

	it('provider 无富转录时回落调用上下文分支读取器', async () => {
		setHistoryRecordProvider(makeProvider());
		const context = {
			session: { threadId: 'mem-1' },
			getSessionBranch: () => richEntries(),
		} as unknown as ResolveContext;
		const resource = await new IdeHistoryUrlHandler().resolve(makeUrl('mem-1'), context);
		expect(resource.content).toContain('## Entry m1 · message');
		expect(resource.content).toContain('Tokens before: 12000');
	});
});

describe('history:// 磁盘回退格式化', () => {
	let dir = '';

	beforeEach(() => {
		AgentRegistryCore.resetGlobalForTests();
		resetRegisteredArtifactDirsForTests();
		resetHistoryCompletionCacheForTests();
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-history-rich-'));
		registerArtifactsDir(dir);
	});

	afterEach(() => {
		setHistoryRecordProvider(undefined);
		resetRegisteredArtifactDirsForTests();
		resetHistoryCompletionCacheForTests();
		fs.rmSync(dir, { recursive: true, force: true });
	});

	it('磁盘 .jsonl 命中走格式化 markdown（不倾倒原始 JSONL）', async () => {
		const sessionFile = path.join(dir, 'disk-jsonl.jsonl');
		await writeSessionFile(
			sessionFile,
			{ threadId: 'disk-jsonl', workspaceKey: 'w', title: '磁盘线程', createdAt: 1 },
			[{ id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'jsonl body' }],
		);
		setHistoryRecordProvider(makeProvider());
		const rawFirstLine = fs.readFileSync(sessionFile, 'utf-8').split('\n')[0] ?? '';
		const resource = await new IdeHistoryUrlHandler().resolve(makeUrl('disk-jsonl'));
		expect(resource.content).toContain('jsonl body');
		expect(resource.content).toContain('## Entry m1 · message');
		// info 原始 header 行不得出现在渲染结果中
		expect(resource.content).not.toContain(rawFirstLine.slice(0, 40));
		expect((resource.notes ?? []).join('\n')).toContain('Source: session file (read-only');
	});

	it('会话文件数据源（provider.getSessionFile）同样走格式化 markdown', async () => {
		const sessionFile = path.join(dir, 'sess-rich.jsonl');
		await writeSessionFile(
			sessionFile,
			{ threadId: 'sess-rich', workspaceKey: 'w', title: '会话', createdAt: 1 },
			[{ id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'file body' }],
		);
		setHistoryRecordProvider(
			makeProvider({
				threads: [{ id: 'sess-rich', title: '会话', createdAt: 1, updatedAt: 2 }],
				sessionFile: (id) => (id === 'sess-rich' ? sessionFile : undefined),
			}),
		);
		const resource = await new IdeHistoryUrlHandler().resolve(makeUrl('sess-rich'));
		expect(resource.content).toContain('file body');
		expect(resource.content).toContain('## Entry m1 · message');
		expect(resource.notes).toContain('Source: session file (read-only)');
	});

	it('磁盘 .md 产物仍按原文呈现并标注来源', async () => {
		fs.writeFileSync(path.join(dir, 'plain-1.md'), 'markdown body', 'utf-8');
		setHistoryRecordProvider(makeProvider());
		const resource = await new IdeHistoryUrlHandler().resolve(makeUrl('plain-1'));
		expect(resource.content).toContain('markdown body');
		expect(resource.content).toContain('磁盘转录');
		expect(resource.sourcePath).toBe(path.join(dir, 'plain-1.md'));
	});
});

describe('history:// 索引、补全与 locate', () => {
	let dir = '';

	beforeEach(() => {
		AgentRegistryCore.resetGlobalForTests();
		resetRegisteredArtifactDirsForTests();
		resetHistoryCompletionCacheForTests();
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-history-idx-'));
		registerArtifactsDir(dir);
		setHistoryRecordProvider(
			makeProvider({
				threads: [
					{
						id: 'mem-1',
						title: '内存线程',
						createdAt: 1,
						updatedAt: Date.now(),
						status: 'idle',
						kind: 'main',
						parentId: 'root-thread',
					},
				],
				messages: () => [{ role: 'user', content: 'hello' }],
			}),
		);
		fs.writeFileSync(path.join(dir, 'disk-1.md'), 'disk body', 'utf-8');
	});

	afterEach(() => {
		jest.restoreAllMocks();
		setHistoryRecordProvider(undefined);
		resetRegisteredArtifactDirsForTests();
		resetHistoryCompletionCacheForTests();
		fs.rmSync(dir, { recursive: true, force: true });
	});

	it('索引给 id/status/kind/parent/最近活动五列，磁盘态并入', async () => {
		const handler = new IdeHistoryUrlHandler();
		const resource = await handler.resolve(makeUrl(''));
		expect(resource.content).toContain('| id | status | kind | parent | last activity |');
		expect(resource.content).toContain('history://mem-1 — 内存线程（当前）');
		expect(resource.content).toContain('| idle | main | root-thread |');
		expect(resource.content).toContain('history://disk-1 — disk-1（磁盘转录）');
		expect(resource.content).toContain('使用 `read history://<id>` 读取单会话转录。');
	});

	it('spec：immutable=false 且 linkable=true，资源不再自带 immutable=true', async () => {
		const handler = new IdeHistoryUrlHandler();
		expect(handler.spec.immutable).toBe(false);
		expect(handler.spec.linkable).toBe(true);
		const index = await handler.resolve(makeUrl(''));
		const transcript = await handler.resolve(makeUrl('mem-1'));
		expect(index.immutable).not.toBe(true);
		expect(transcript.immutable).not.toBe(true);
	});

	it('complete 描述带 status · kind · parent，磁盘候选 2 秒复用', async () => {
		const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
		const handler = new IdeHistoryUrlHandler();
		const first = await handler.complete();
		expect(first.find((option) => option.value === 'mem-1')?.description).toBe('idle · main · parent root-thread');
		expect(first.map((option) => option.value)).toContain('disk-1');
		// info 复用窗内新增磁盘产物不重复扫描
		fs.writeFileSync(path.join(dir, 'disk-late.md'), 'late', 'utf-8');
		const cached = await handler.complete();
		expect(cached.map((option) => option.value)).not.toContain('disk-late');
		// info 越过复用窗后重新扫描
		nowSpy.mockReturnValue(1_000_000 + 2100);
		const refreshed = await handler.complete();
		expect(refreshed.map((option) => option.value)).toContain('disk-late');
	});

	it('locate：磁盘转录兜底命中，内存线程（无会话文件）返 null，索引返 null', async () => {
		const handler = new IdeHistoryUrlHandler();
		expect(await handler.locate(makeUrl('disk-1'))).toBe(path.join(dir, 'disk-1.md'));
		expect(await handler.locate(makeUrl('mem-1'))).toBeNull();
		expect(await handler.locate(makeUrl(''))).toBeNull();
	});
});

describe('history:// 运行中占位与错误引导', () => {
	afterEach(() => {
		AgentRegistryCore.resetGlobalForTests();
		resetRegisteredArtifactDirsForTests();
		setHistoryRecordProvider(undefined);
	});

	it('运行中且尚无转录：给起始时间占位而非报错', async () => {
		AgentRegistryCore.resetGlobalForTests();
		resetRegisteredArtifactDirsForTests();
		setHistoryRecordProvider(
			makeProvider({
				threads: [
					{
						id: 'run-1',
						title: '运行线程',
						createdAt: Date.now() - 5000,
						updatedAt: Date.now(),
						status: 'running',
					},
				],
				messages: () => undefined,
			}),
		);
		const resource = await new IdeHistoryUrlHandler().resolve(makeUrl('run-1'));
		expect(resource.content).toContain('No transcript has been written yet.');
		expect(resource.content).toMatch(/Started \d+s ago\./);
	});

	it('未知线程错误列已知线程 id 并给 history:// 索引导航', async () => {
		setHistoryRecordProvider(makeProvider());
		await expect(new IdeHistoryUrlHandler().resolve(makeUrl('nope'))).rejects.toThrow(
			/Unknown history thread: nope[\s\S]*Known threads: mem-1[\s\S]*List all with history:\/\//,
		);
	});

	it('线程 id 大小写不敏感命中内存查找', async () => {
		setHistoryRecordProvider(
			makeProvider({
				threads: [{ id: 'Case-1', title: '大小写线程', createdAt: 1, updatedAt: 2 }],
				messages: () => [{ role: 'user', content: 'case body' }],
			}),
		);
		const resource = await new IdeHistoryUrlHandler().resolve(makeUrl('case-1'));
		expect(resource.content).toContain('case body');
		expect(resource.content).toContain('- id: Case-1');
	});

	it('非法 current 子路由报错并引导精确入口', async () => {
		setHistoryRecordProvider(makeProvider());
		await expect(new IdeHistoryUrlHandler().resolve(makeHrefUrl('history://current/other'))).rejects.toThrow(
			/use exactly history:\/\/current\/full/,
		);
		await expect(new IdeHistoryUrlHandler().resolve(makeHrefUrl('history://current/full?x=1'))).rejects.toThrow(
			/use exactly history:\/\/current\/full/,
		);
	});
});

describe('history://current/full entry 级渲染', () => {
	afterEach(() => {
		setHistoryRecordProvider(undefined);
	});

	it('全量视图含 Entry 标头与压缩边界（压缩前原文不折叠）', async () => {
		const branch: SessionEntry[] = [
			{ id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'pre-compaction-payload' },
			{ id: 'm2', parentId: 'm1', timestamp: 2, kind: 'message', role: 'assistant', content: 'kept-answer' },
			{
				id: 'c1',
				parentId: 'm2',
				timestamp: 3,
				kind: 'compaction',
				summary: '摘要文本',
				firstKeptEntryId: 'm2',
				tokensBefore: 10,
			},
		];
		const context = {
			session: { threadId: 't1' },
			getSessionBranch: () => branch,
			experimentalContextManagement: true,
		} as unknown as ResolveContext;
		const resource = await new IdeHistoryUrlHandler().resolve(makeHrefUrl('history://current/full'), context);
		expect(resource.content).toContain('pre-compaction-payload');
		expect(resource.content).toContain('## Entry m1 · message');
		expect(resource.content).toContain('Parent: root');
		expect(resource.content).toContain('Timestamp: 1');
		expect(resource.content).toContain('> Context window boundary: compaction');
		expect(resource.content).toContain('First kept entry: m2');
		expect(resource.content).toContain('Tokens before: 10');
		expect(resource.content).toContain('摘要文本');
	});
});
