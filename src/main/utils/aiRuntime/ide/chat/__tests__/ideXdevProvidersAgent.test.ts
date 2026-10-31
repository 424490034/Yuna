/**
 * agent/history 提供方适配器测试：
 * 线程读取隔离、取代态与墓碑态分立、进度转录透传、
 * 线程索引三列补全与富转录透传。
 */
import { AgentRegistryCore } from '../../registry/agentRegistryCore';
import { createSubAgentRegistry } from '../subAgentCore';
import {
	createHistoryRecordProvider,
	createSubAgentRecordProvider,
	type IdeHistorySnapshotAccessor,
} from '../ideXdevProvidersCore';
import type { SessionEntry } from '../../session/sessionEntriesCore';

describe('createSubAgentRecordProvider 线程作用域', () => {
	afterEach(() => {
		AgentRegistryCore.resetGlobalForTests();
	});

	it('列表与单查同一线程隔离：跨线程任务不可读', () => {
		const registry = createSubAgentRegistry();
		const taskA = registry.create('thread-a', 'A 线程任务');
		const taskB = registry.create('thread-b', 'B 线程任务');
		const provider = createSubAgentRecordProvider(registry, 'thread-a');
		// info 索引仅含本线程任务
		expect(provider.listTasks().map((task) => task.id)).toEqual([taskA.id]);
		// info 读取与索引同作用域：B 线程任务在 A 视角不可达
		expect(provider.getTask(taskA.id)?.id).toBe(taskA.id);
		expect(provider.getTask(taskB.id)).toBeUndefined();
		// info 另一线程视角同样只读自身任务
		const other = createSubAgentRecordProvider(registry, 'thread-b');
		expect(other.listTasks().map((task) => task.id)).toEqual([taskB.id]);
		expect(other.getTask(taskA.id)).toBeUndefined();
	});
});

describe('createSubAgentRecordProvider 状态语义', () => {
	afterEach(() => {
		AgentRegistryCore.resetGlobalForTests();
	});

	it('活跃且已持有上一轮发布结果才判被取代；已停止只是墓碑', () => {
		const registry = createSubAgentRegistry();
		const running = registry.create('thread-x', '运行任务');
		// info 活跃任务无发布结果：非取代态
		const provider = createSubAgentRecordProvider(registry, 'thread-x');
		expect(provider.getTask(running.id)?.superseded).toBeUndefined();
		// info 活跃任务持有上一轮发布结果：取代态
		running.result = '上一轮输出';
		expect(provider.getTask(running.id)?.superseded).toBe(true);
		// info 显式终止：墓碑态而非取代态
		registry.stopThread('thread-x', '被用户终止');
		const stopped = provider.getTask(running.id);
		expect(stopped?.status).toBe('stopped');
		expect(stopped?.superseded).toBeUndefined();
	});

	it('正常终态任务不携带取代标记', () => {
		const registry = createSubAgentRegistry();
		const task = registry.create('thread-y', '正常任务');
		registry.finish(task.id, 'completed', 'done');
		const view = createSubAgentRecordProvider(registry, 'thread-y').getTask(task.id);
		expect(view?.status).toBe('completed');
		expect(view?.superseded).toBeUndefined();
	});
});

describe('createSubAgentRecordProvider 进度转录透传', () => {
	afterEach(() => {
		AgentRegistryCore.resetGlobalForTests();
	});

	it('对话骨架转录非空时透出 transcript，空骨架不制造键', () => {
		const registry = createSubAgentRegistry();
		const provider = createSubAgentRecordProvider(registry, 'thread-t');
		const fresh = registry.create('thread-t', '转录任务');
		// info 初始骨架含派发 prompt，透出为 transcript
		expect(provider.getTask(fresh.id)?.transcript).toEqual([
			{ role: 'user', content: '转录任务' },
		]);
		fresh.messages = [];
		expect(Object.prototype.hasOwnProperty.call(provider.getTask(fresh.id), 'transcript')).toBe(false);
	});
});

describe('createHistoryRecordProvider 索引三列与富转录', () => {
	afterEach(() => {
		AgentRegistryCore.resetGlobalForTests();
	});

	/** 构造快照访问器（线程元数据与富转录按需注入） */
	function makeAccessor(options?: {
		threads?: Array<{ id: string; title: string; createdAt: number; updatedAt: number }>;
		entries?: readonly SessionEntry[];
	}): IdeHistorySnapshotAccessor {
		return {
			listThreads: () =>
				options?.threads ?? [{ id: 'thread-1', title: '主线程', createdAt: 1, updatedAt: 2 }],
			getMessages: () => undefined,
			getCurrentThreadId: () => 'thread-1',
			...(options?.entries ? { getTranscriptEntries: () => options.entries } : {}),
		};
	}

	it('线程条目补注册表 status/kind/parent 三列', () => {
		AgentRegistryCore.global().register({
			id: 'thread-1',
			displayName: '主线程',
			kind: 'main',
			parentId: 'root-anchor',
			status: 'idle',
		});
		const provider = createHistoryRecordProvider(makeAccessor());
		expect(provider.listThreads()[0]).toMatchObject({
			id: 'thread-1',
			status: 'idle',
			kind: 'main',
			parentId: 'root-anchor',
		});
	});

	it('注册表无记录或旁注 agent 时保持线程原样', () => {
		AgentRegistryCore.global().register({ id: 'adv-thread', displayName: '旁注', kind: 'advisor', status: 'idle' });
		const provider = createHistoryRecordProvider(
			makeAccessor({
				threads: [
					{ id: 'thread-2', title: '无线程记录', createdAt: 1, updatedAt: 2 },
					{ id: 'adv-thread', title: '旁注线程', createdAt: 1, updatedAt: 2 },
				],
			}),
		);
		const rows = provider.listThreads();
		expect(rows[0]).not.toHaveProperty('status');
		expect(rows[1]).not.toHaveProperty('status');
	});

	it('富转录 entry 透传；访问器未实现时返回 undefined', async () => {
		const entries: SessionEntry[] = [
			{ id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'hi' },
		];
		const withEntries = createHistoryRecordProvider(makeAccessor({ entries }));
		expect(await withEntries.getTranscriptEntries?.('thread-1')).toBe(entries);
		const withoutEntries = createHistoryRecordProvider(makeAccessor());
		expect(await withoutEntries.getTranscriptEntries?.('thread-1')).toBeUndefined();
	});
});
