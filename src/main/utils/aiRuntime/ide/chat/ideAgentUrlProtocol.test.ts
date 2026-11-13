/**
 * agent:// 协议补齐测试（locate/linkable、JSON 路径双语法与 sidecar、
 * 进度视图分节、未知任务引导、seance 作用域与来源说明、状态横幅、
 * 补全自洽、写投递校验与回执）。
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
	IdeAgentUrlHandler,
	setIrcSendProvider,
	setSubAgentRecordProvider,
	type IdeAgentTaskView,
	type IrcSendOptions,
	type IrcSendProvider,
	type SubAgentRecordProvider,
} from './ideAgentUrlCore';
import {
	registerArtifactsDir,
	resetRegisteredArtifactDirsForTests,
} from '../registry/registryHelpersCore';
import { AgentRegistryCore } from '../registry/agentRegistryCore';
import type { IrcDeliveryReceipt } from '../irc/ircBusCore';
import type { InternalUrl, InternalWriteResult, ResolveContext, WriteContext } from './ideUrlRouterTypes';

/** 构造 agent URL 桩（pathname/search 按 URL 形态补齐） */
function makeUrl(host: string, pathname = '/', search = ''): InternalUrl {
	const pathPart = pathname === '/' ? '' : pathname;
	const queryPart = search ? `?${search}` : '';
	return {
		rawHost: host,
		hostname: host,
		href: `agent://${host}${pathPart}${queryPart}`,
		rawPathname: pathname,
		pathname,
		searchParams: new URLSearchParams(search),
	} as unknown as InternalUrl;
}

/** 构造任务提供方（按 id 精确查） */
function makeProvider(tasks: IdeAgentTaskView[]): SubAgentRecordProvider {
	return {
		listTasks: () => tasks,
		getTask: (taskId) => tasks.find((task) => task.id === taskId),
	};
}

/** 取写结果首段文本（void 结果返回空串） */
function writeText(result: InternalWriteResult | void): string {
	if (!result) {
		return '';
	}
	const first = result.content[0];
	return first && first.type === 'text' ? first.text : '';
}

/** IRC 发送提供方桩（记录投递调用与回执） */
function makeIrcProvider(options?: {
	targets?: string[];
	outcome?: IrcDeliveryReceipt['outcome'];
	error?: string;
	broadcastDenied?: string;
}): { provider: IrcSendProvider; calls: Array<{ to: string; options?: IrcSendOptions }> } {
	const calls: Array<{ to: string; options?: IrcSendOptions }> = [];
	const outcome = options?.outcome ?? 'injected';
	return {
		calls,
		provider: {
			resolveSenderId: () => 'main',
			canSend: () => ({ ok: true }),
			canBroadcast: () =>
				options?.broadcastDenied ? { ok: false, error: options.broadcastDenied } : { ok: true },
			send: async (_from, to, _body, sendOptions) => {
				calls.push({ to, ...(sendOptions ? { options: sendOptions } : {}) });
				return {
					to,
					outcome,
					...(options?.error ? { error: options.error } : {}),
				};
			},
			broadcastTargets: () => options?.targets ?? [],
		},
	};
}

describe('agent:// locate 与 spec', () => {
	let dir = '';

	beforeEach(() => {
		AgentRegistryCore.resetGlobalForTests();
		resetRegisteredArtifactDirsForTests();
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-agent-locate-'));
		registerArtifactsDir(dir);
		fs.writeFileSync(path.join(dir, 'disk-1.md'), 'disk body', 'utf-8');
		setSubAgentRecordProvider(
			makeProvider([{ id: 'mem-1', title: '内存任务', status: 'completed', result: 'done' }]),
		);
	});

	afterEach(() => {
		setSubAgentRecordProvider(undefined);
		resetRegisteredArtifactDirsForTests();
		fs.rmSync(dir, { recursive: true, force: true });
	});

	it('spec 声明 linkable，locate 定位磁盘产物', async () => {
		const handler = new IdeAgentUrlHandler();
		expect(handler.spec.linkable).toBe(true);
		expect(await handler.locate(makeUrl('disk-1'))).toBe(path.join(dir, 'disk-1.md'));
	});

	it('locate 返 null：all / JSON 提取段 / 被取代任务 / 缺失 id；裸 agent:// 报错', async () => {
		const handler = new IdeAgentUrlHandler();
		setSubAgentRecordProvider(
			makeProvider([{ id: 'old-1', title: '旧任务', status: 'running', superseded: true, result: 'prev' }]),
		);
		expect(await handler.locate(makeUrl('all'))).toBeNull();
		expect(await handler.locate(makeUrl('mem-1', '/reports/0/data'))).toBeNull();
		expect(await handler.locate(makeUrl('old-1'))).toBeNull();
		expect(await handler.locate(makeUrl('nope'))).toBeNull();
		await expect(handler.locate(makeUrl(''))).rejects.toThrow(/requires an output ID/);
	});
});

describe('agent:// JSON 路径提取', () => {
	let dir = '';

	beforeEach(() => {
		AgentRegistryCore.resetGlobalForTests();
		resetRegisteredArtifactDirsForTests();
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-agent-json-'));
		registerArtifactsDir(dir);
	});

	afterEach(() => {
		setSubAgentRecordProvider(undefined);
		resetRegisteredArtifactDirsForTests();
		fs.rmSync(dir, { recursive: true, force: true });
	});

	it('斜杠分段与点分段两种形态均可提取（字符串按散文返回）', async () => {
		setSubAgentRecordProvider(
			makeProvider([
				{
					id: 'mem-1',
					title: '任务',
					status: 'completed',
					result: JSON.stringify({ reports: [{ data: 'ok-data' }], items: [{ name: 'alpha' }] }),
				},
			]),
		);
		const handler = new IdeAgentUrlHandler();
		const slash = await handler.resolve(makeUrl('mem-1', '/reports/0/data'));
		expect(slash.content).toBe('ok-data');
		expect(slash.shape).toBe('value');
		expect(slash.contentType).toBe('text/markdown');
		expect(slash.notes).toContain('Extracted: /reports/0/data');
		const dotted = await handler.resolve(makeUrl('mem-1', '/items.0.name'));
		expect(dotted.content).toBe('alpha');
	});

	it('非字符串值按 application/json 返回', async () => {
		setSubAgentRecordProvider(
			makeProvider([{ id: 'mem-1', title: '任务', status: 'completed', result: '{"reports":[{"data":"x"}]}' }]),
		);
		const resource = await new IdeAgentUrlHandler().resolve(makeUrl('mem-1', '/reports'));
		expect(resource.contentType).toBe('application/json');
		expect(resource.content).toContain('"data": "x"');
		expect(resource.shape).toBe('value');
	});

	it('同目录 sidecar 优先作提取源，损坏时回落产物正文', async () => {
		setSubAgentRecordProvider(makeProvider([]));
		fs.writeFileSync(path.join(dir, 'side-1.md'), '# 产物', 'utf-8');
		fs.writeFileSync(path.join(dir, 'side-1.json'), JSON.stringify({ reports: [{ data: 'side' }] }), 'utf-8');
		fs.writeFileSync(path.join(dir, 'side-2.md'), JSON.stringify({ deep: { v: 'md-wins' } }), 'utf-8');
		fs.writeFileSync(path.join(dir, 'side-2.json'), 'not-json', 'utf-8');
		const handler = new IdeAgentUrlHandler();
		const fromSidecar = await handler.resolve(makeUrl('side-1', '/reports/0/data'));
		expect(fromSidecar.content).toBe('side');
		expect(fromSidecar.sourcePath).toBe(path.join(dir, 'side-1.json'));
		expect(fromSidecar.notes).toContain('Source: side-1.json');
		const fromMarkdown = await handler.resolve(makeUrl('side-2', '/deep/v'));
		expect(fromMarkdown.content).toBe('md-wins');
		expect(fromMarkdown.sourcePath).toBe(path.join(dir, 'side-2.md'));
	});

	it('运行中任务提取报未发布，终态非 JSON 报结果不合规', async () => {
		setSubAgentRecordProvider(
			makeProvider([
				{ id: 'run-1', title: '运行', status: 'running', liveOutput: 'x' },
				{ id: 'done-1', title: '终态', status: 'completed', result: 'plain text' },
			]),
		);
		const handler = new IdeAgentUrlHandler();
		await expect(handler.resolve(makeUrl('run-1', '/a/b'))).rejects.toThrow(/is not published yet/);
		await expect(handler.resolve(makeUrl('done-1', '/a/b'))).rejects.toThrow(/结果不是 JSON/);
	});
});

describe('agent:// 运行中进度视图', () => {
	afterEach(() => {
		setSubAgentRecordProvider(undefined);
	});

	it('转录分节 + 最新 assistant 文本 + 实时输出同屏', async () => {
		setSubAgentRecordProvider(
			makeProvider([
				{
					id: 'run-1',
					title: '探索任务',
					status: 'running',
					liveOutput: '正在扫描 src/',
					transcript: [
						{ role: 'user', content: '扫描仓库' },
						{ role: 'assistant', content: '第一轮分节产出' },
						{ role: 'assistant', content: '第二轮最新文本' },
					],
				},
			]),
		);
		const resource = await new IdeAgentUrlHandler().resolve(makeUrl('run-1'));
		expect(resource.content).toContain('状态：running（运行中输出为实时进度，非最终结果）');
		expect(resource.content).toContain('## 实时输出');
		expect(resource.content).toContain('正在扫描 src/');
		expect(resource.content).toContain('## 转录分节');
		expect(resource.content).toContain('### 分节 1');
		expect(resource.content).toContain('第一轮分节产出');
		expect(resource.content).toContain('## 最新 assistant 文本');
		expect(resource.content).toContain('第二轮最新文本');
		expect(resource.notes).toContain('No published output; progress from transcript (running)');
	});

	it('既无转录也无实时输出时给尚无产出占位', async () => {
		setSubAgentRecordProvider(makeProvider([{ id: 'run-2', title: '空任务', status: 'running' }]));
		const resource = await new IdeAgentUrlHandler().resolve(makeUrl('run-2'));
		expect(resource.content).toContain('（尚无产出）');
	});
});

describe('agent:// 未知任务引导与 seance 作用域', () => {
	let dirA = '';
	let dirB = '';

	beforeEach(() => {
		AgentRegistryCore.resetGlobalForTests();
		resetRegisteredArtifactDirsForTests();
		dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-agent-a-'));
		dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-agent-b-'));
		registerArtifactsDir(dirA);
		fs.writeFileSync(path.join(dirA, 'out-a.md'), 'A 会话产物', 'utf-8');
		fs.writeFileSync(path.join(dirB, 'out-b.md'), 'B 会话产物', 'utf-8');
		setSubAgentRecordProvider(makeProvider([{ id: 'mem-1', title: '内存任务', status: 'completed', result: 'x' }]));
	});

	afterEach(() => {
		setSubAgentRecordProvider(undefined);
		resetRegisteredArtifactDirsForTests();
		fs.rmSync(dirA, { recursive: true, force: true });
		fs.rmSync(dirB, { recursive: true, force: true });
	});

	it('未知任务给模糊候选建议与双索引导航', async () => {
		const handler = new IdeAgentUrlHandler();
		await expect(handler.resolve(makeUrl('mem'))).rejects.toThrow(
			/Unknown agent task: mem[\s\S]*Did you mean: mem-1[\s\S]*List agents with agent:\/\/ or history:\/\//,
		);
		await expect(handler.resolve(makeUrl('zzzzzz'))).rejects.toThrow(
			/Unknown agent task: zzzzzz[\s\S]*List agents with agent:\/\/ or history:\/\//,
		);
	});

	it('磁盘产物读取带 sourcePath 与来源说明', async () => {
		const resource = await new IdeAgentUrlHandler().resolve(makeUrl('out-a'));
		expect(resource.content).toContain('A 会话产物');
		expect(resource.sourcePath).toBe(path.join(dirA, 'out-a.md'));
		expect(resource.notes).toContain('Source: on-disk transcript (read-only)');
	});

	it('seance 作用域内只读被咨询会话自己的产物树', async () => {
		const handler = new IdeAgentUrlHandler();
		const context = { seanceSourceArtifactsDir: dirB } as ResolveContext;
		// info 作用域外产物（注册表目录）不可读
		await expect(handler.resolve(makeUrl('out-a'), context)).rejects.toThrow(/Unknown agent task/);
		// info 作用域内产物可读并给源文件定位
		const inside = await handler.resolve(makeUrl('out-b'), context);
		expect(inside.content).toContain('B 会话产物');
		expect(inside.sourcePath).toBe(path.join(dirB, 'out-b.md'));
	});
});

describe('agent:// 状态横幅与补全', () => {
	let dir = '';

	beforeEach(() => {
		AgentRegistryCore.resetGlobalForTests();
		resetRegisteredArtifactDirsForTests();
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-agent-banner-'));
		registerArtifactsDir(dir);
	});

	afterEach(() => {
		setSubAgentRecordProvider(undefined);
		resetRegisteredArtifactDirsForTests();
		fs.rmSync(dir, { recursive: true, force: true });
	});

	it('被新轮取代给取代横幅，已停止给墓碑横幅，两者文案分立', async () => {
		setSubAgentRecordProvider(
			makeProvider([
				{ id: 'old-1', title: '旧任务', status: 'running', superseded: true, result: '上一轮输出' },
				{ id: 'stop-1', title: '停止任务', status: 'stopped', result: '停止前输出' },
				{ id: 'done-1', title: '完成任务', status: 'completed', result: '正常输出' },
			]),
		);
		const handler = new IdeAgentUrlHandler();
		const superseded = await handler.resolve(makeUrl('old-1'));
		expect(superseded.content).toContain('已被取代');
		expect(superseded.content).toContain('上一轮输出');
		expect(superseded.notes).toContain('Superseded: old-1 is running a newer turn');
		const stopped = await handler.resolve(makeUrl('stop-1'));
		expect(stopped.content).toContain('已停止（墓碑）');
		expect(stopped.content).not.toContain('已被取代');
		const done = await handler.resolve(makeUrl('done-1'));
		expect(done.content).not.toContain('已被取代');
		expect(done.content).not.toContain('已停止');
	});

	it('complete 合并内存任务与磁盘产物（与 resolve 同源）', async () => {
		setSubAgentRecordProvider(makeProvider([{ id: 'mem-1', title: '内存任务', status: 'completed', result: 'x' }]));
		fs.writeFileSync(path.join(dir, 'disk-1.md'), 'disk', 'utf-8');
		const options = await new IdeAgentUrlHandler().complete();
		expect(options.map((option) => option.value).sort()).toEqual(['disk-1', 'mem-1']);
		expect(options.find((option) => option.value === 'mem-1')?.description).toBe('内存任务（completed）');
	});
});

describe('agent:// 写投递', () => {
	afterEach(() => {
		setIrcSendProvider(undefined);
		setSubAgentRecordProvider(undefined);
	});

	it('单目标投递给可读回执，?progress 标记透传', async () => {
		const stub = makeIrcProvider();
		setIrcSendProvider(stub.provider);
		const handler = new IdeAgentUrlHandler();
		const plain = await handler.write(makeUrl('sub-1'), 'hello', {} as WriteContext);
		expect(writeText(plain)).toContain('已投递至 sub-1（injected）');
		expect(stub.calls[0]?.options).toBeUndefined();
		const progress = await handler.write(makeUrl('sub-1', '/', 'progress'), 'hi', {} as WriteContext);
		expect(writeText(progress)).toContain('已投递至 sub-1（injected）');
		expect(stub.calls[1]?.options?.progress).toBe(true);
	});

	it('写前校验：空正文 / JSON 路径后缀 / 广播带 ?progress', async () => {
		setIrcSendProvider(makeIrcProvider().provider);
		const handler = new IdeAgentUrlHandler();
		await expect(handler.write(makeUrl('sub-1'), '   ', {} as WriteContext)).rejects.toThrow(
			/non-empty content/,
		);
		await expect(handler.write(makeUrl('sub-1', '/a/b'), 'x', {} as WriteContext)).rejects.toThrow(
			/JSON-path suffix/,
		);
		await expect(handler.write(makeUrl('all', '/', 'progress'), 'x', {} as WriteContext)).rejects.toThrow(
			/broadcasts cannot be \?progress/,
		);
	});

	it('广播回执人类可读，全部失败才置错误', async () => {
		const ok = makeIrcProvider({ targets: ['a', 'b'], outcome: 'injected' });
		setIrcSendProvider(ok.provider);
		const handler = new IdeAgentUrlHandler();
		const success = await handler.write(makeUrl('all'), 'hi', {} as WriteContext);
		expect(writeText(success)).toContain('Broadcast delivered to 2 of 2 peer(s).');
		expect(writeText(success)).toContain('- a: injected');
		expect(writeText(success)).not.toContain('{"to"');
		expect(success?.isError).toBe(false);
		const failed = makeIrcProvider({ targets: ['a', 'b'], outcome: 'failed', error: 'not running' });
		setIrcSendProvider(failed.provider);
		const failure = await handler.write(makeUrl('all'), 'hi', {} as WriteContext);
		expect(failure?.isError).toBe(true);
		expect(writeText(failure)).toContain('- a: failed → not running');
		const empty = makeIrcProvider({ targets: [] });
		setIrcSendProvider(empty.provider);
		const none = await handler.write(makeUrl('all'), 'hi', {} as WriteContext);
		expect(writeText(none)).toBe('No live peers to broadcast to.');
		expect(none?.isError).toBe(false);
	});

	it('单目标失败给失败文案并置错误', async () => {
		setIrcSendProvider(makeIrcProvider({ outcome: 'failed', error: 'not running' }).provider);
		const handler = new IdeAgentUrlHandler();
		const result = await handler.write(makeUrl('sub-1'), 'x', {} as WriteContext);
		expect(result?.isError).toBe(true);
		expect(writeText(result)).toContain('Failed: sub-1');
		expect(writeText(result)).toContain('not running');
	});

	it('越权广播被拒绝且零投递，单目标消息不受影响', async () => {
		const stub = makeIrcProvider({
			targets: ['a', 'b'],
			broadcastDenied: 'Only the main agent can broadcast (agent://all). Send agent://<id> to one peer instead.',
		});
		setIrcSendProvider(stub.provider);
		const handler = new IdeAgentUrlHandler();
		const refused = await handler.write(makeUrl('all'), 'editing auth.ts', {} as WriteContext);
		// info 拒绝必须可辨识，且不得产生任何广播投递
		expect(refused?.isError).toBe(true);
		expect(writeText(refused)).toContain('Only the main agent can broadcast');
		expect(stub.calls).toEqual([]);
		const direct = await handler.write(makeUrl('b'), 'who owns auth.ts?', {} as WriteContext);
		expect(direct?.isError).toBe(false);
		expect(stub.calls.map((call) => call.to)).toEqual(['b']);
	});

	it('agent://all 读取给只写引导', async () => {
		setSubAgentRecordProvider(makeProvider([]));
		await expect(new IdeAgentUrlHandler().resolve(makeUrl('all'))).rejects.toThrow(
			/agent:\/\/all is write-only/,
		);
	});
});
