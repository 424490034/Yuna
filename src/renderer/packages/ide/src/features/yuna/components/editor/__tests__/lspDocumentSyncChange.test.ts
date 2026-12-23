/**
 * lspDocumentSync 变更合并单测：窗口内多次输入只发一次 didChange、保留最终正文，
 * 以及持续输入时按最长等待上限强制刷新。
 */
import type * as Monaco from 'monaco-editor';
import type { YunaShellAPI } from '../../../../../../../agent-chat/src/types/yunaShell';
import type { YunaFolder } from '../../../../../../../agent-chat/src/utils/workspaceFolders';
import { attachDocumentSync, detachDocumentSync } from '../lspDocumentSync';

/** 测试工作区 folder（主根） */
const FOLDERS: YunaFolder[] = [{ rootKey: 'main', absPath: 'd:/ws', name: 'ws', exists: true } as YunaFolder];

/** 让已排队的微任务全部执行 */
async function flushMicrotasks(): Promise<void> {
	for (let index = 0; index < 10; index += 1) {
		await Promise.resolve();
	}
}

/** 构造可驱动内容变更的同步环境 */
function createHarness() {
	let text = 'x = 0';
	let changeHandler: (() => void) | null = null;
	const model = {
		uri: { toString: () => 'file:///d:/ws/a.py' },
		getLanguageId: () => 'python',
		getValue: () => text,
		isDisposed: () => false,
		onDidChangeContent: (handler: () => void) => {
			changeHandler = handler;
			return { dispose: () => undefined };
		},
	};
	const monaco = {
		editor: {
			onDidCreateModel: () => ({ dispose: () => undefined }),
			onWillDisposeModel: () => ({ dispose: () => undefined }),
			getModels: () => [model],
			setModelMarkers: () => undefined,
		},
		MarkerSeverity: { Error: 8, Warning: 4, Info: 2 },
	};
	const invoke = jest.fn(async (_channel: unknown, _payload?: unknown): Promise<unknown> => {
		void _payload;
		return { ok: true, handled: true };
	});
	const shell = { invoke } as unknown as YunaShellAPI;
	return {
		monaco: monaco as unknown as typeof Monaco,
		shell,
		invoke,
		/** 更新正文并触发内容变更事件 */
		edit: (next: string) => {
			text = next;
			changeHandler?.();
		},
	};
}

/** 统计指定 op 的调用 */
function callsOf(invoke: jest.Mock, op: string) {
	return invoke.mock.calls.filter((call) => (call[1] as { op?: string }).op === op);
}

/** 可手动完成的延迟对象 */
function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((done) => {
		resolve = done;
	});
	return { promise, resolve };
}

describe('lspDocumentSync 变更合并', () => {
	beforeEach(() => {
		jest.useFakeTimers();
	});

	afterEach(() => {
		detachDocumentSync();
		jest.useRealTimers();
	});

	it('窗口内连续输入只发一次 didChange 且正文为最终值', async () => {
		const harness = createHarness();
		attachDocumentSync({
			shell: harness.shell,
			monaco: harness.monaco,
			getWorkspaceRoot: () => 'd:/ws',
			getFolders: () => FOLDERS,
		});
		await flushMicrotasks();
		harness.invoke.mockClear();

		harness.edit('x = 1');
		harness.edit('x = 2');
		harness.edit('x = 3');
		expect(callsOf(harness.invoke, 'docChange')).toHaveLength(0);

		jest.advanceTimersByTime(120);
		await flushMicrotasks();
		const changes = callsOf(harness.invoke, 'docChange');
		expect(changes).toHaveLength(1);
		expect(changes[0]![1]).toMatchObject({ op: 'docChange', text: 'x = 3' });
	});

	it('打开未就绪时变更挂起，打开完成后补发最终正文（不阻塞输入同步链路）', async () => {
		const harness = createHarness();
		const openGate = deferred<unknown>();
		harness.invoke.mockImplementation(async (_channel: unknown, payload: unknown) => {
			const op = (payload as { op?: string }).op;
			return op === 'docOpen' ? openGate.promise : { ok: true, handled: true };
		});
		attachDocumentSync({
			shell: harness.shell,
			monaco: harness.monaco,
			getWorkspaceRoot: () => 'd:/ws',
			getFolders: () => FOLDERS,
		});
		await flushMicrotasks();

		harness.edit('x = 1');
		jest.advanceTimersByTime(120);
		await flushMicrotasks();
		expect(callsOf(harness.invoke, 'docChange')).toHaveLength(0);

		openGate.resolve({ ok: true, handled: true });
		await flushMicrotasks();
		const changes = callsOf(harness.invoke, 'docChange');
		expect(changes).toHaveLength(1);
		expect(changes[0]![1]).toMatchObject({ text: 'x = 1' });
	});

	it('打开失败后按有界退避重试，就绪后补发挂起的变更', async () => {
		const harness = createHarness();
		const firstOpen = deferred<unknown>();
		const secondOpen = deferred<unknown>();
		let openCalls = 0;
		harness.invoke.mockImplementation(async (_channel: unknown, payload: unknown) => {
			const op = (payload as { op?: string }).op;
			if (op !== 'docOpen') {
				return { ok: true, handled: true };
			}
			openCalls += 1;
			return openCalls === 1 ? firstOpen.promise : secondOpen.promise;
		});
		attachDocumentSync({
			shell: harness.shell,
			monaco: harness.monaco,
			getWorkspaceRoot: () => 'd:/ws',
			getFolders: () => FOLDERS,
		});
		await flushMicrotasks();

		harness.edit('x = 2');
		jest.advanceTimersByTime(120);
		await flushMicrotasks();
		firstOpen.resolve(null);
		await flushMicrotasks();

		jest.advanceTimersByTime(500);
		await flushMicrotasks();
		expect(openCalls).toBe(2);

		secondOpen.resolve({ ok: true, handled: true });
		await flushMicrotasks();
		expect(callsOf(harness.invoke, 'docChange')).toHaveLength(1);
	});

	it('持续输入时按最长等待上限刷新，不被无限推迟', async () => {
		const harness = createHarness();
		attachDocumentSync({
			shell: harness.shell,
			monaco: harness.monaco,
			getWorkspaceRoot: () => 'd:/ws',
			getFolders: () => FOLDERS,
		});
		await flushMicrotasks();
		harness.invoke.mockClear();

		harness.edit('x = 1');
		jest.advanceTimersByTime(100);
		harness.edit('x = 2');
		jest.advanceTimersByTime(49);
		await flushMicrotasks();
		expect(callsOf(harness.invoke, 'docChange')).toHaveLength(0);

		jest.advanceTimersByTime(1);
		await flushMicrotasks();
		const changes = callsOf(harness.invoke, 'docChange');
		expect(changes).toHaveLength(1);
		expect(changes[0]![1]).toMatchObject({ text: 'x = 2' });
	});
});
