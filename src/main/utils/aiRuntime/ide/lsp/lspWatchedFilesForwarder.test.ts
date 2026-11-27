import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { FileEvent } from 'vscode-languageserver-protocol';
import { LspWatchedFilesForwarder } from './lspWatchedFilesForwarder';
import type {
	LspDirectoryEntry,
	LspWatchedFilesForwarderOptions,
	LspWatchFactory,
} from './lspWatchedFilesForwarder';

/** 工作区根 */
const ROOT = path.resolve('/ws');
/** 文件绝对路径 */
const TS_FILE = path.join(ROOT, 'src/a.ts');
/** 文件 uri */
const TS_URI = pathToFileURL(TS_FILE).toString();

/** watcher 替身：记录监听目录并暴露触发入口 */
class FakeWatchers {
	/** 监听目录 → 回调 */
	readonly listeners = new Map<string, (eventType: string, filename: string | null) => void>();
	/** 监听目录 → 异常回调 */
	readonly errorListeners = new Map<string, (error: unknown) => void>();
	/** 监听目录 → 是否递归 */
	readonly recursiveFlags = new Map<string, boolean | undefined>();
	/** 当前存活 watcher 数 */
	alive = 0;
	/** 接下来需要同步抛错的启动次数 */
	failStarts = 0;
	/** 递归监听是否触发句柄超限 */
	failRecursive = false;

	/** watcher 工厂 */
	readonly factory: LspWatchFactory = (dir, listener, onError, options) => {
		if (this.failStarts > 0) {
			this.failStarts -= 1;
			throw new Error('start-failed');
		}
		if (this.failRecursive && options?.recursive) {
			const error = new Error('ENOSPC: watch limit reached') as NodeJS.ErrnoException;
			error.code = 'ENOSPC';
			throw error;
		}
		this.listeners.set(dir, listener);
		this.recursiveFlags.set(dir, options?.recursive);
		if (onError) {
			this.errorListeners.set(dir, onError);
		}
		this.alive += 1;
		let closed = false;
		return {
			close: () => {
				if (!closed) {
					closed = true;
					this.alive -= 1;
				}
			},
		};
	};

	/** 触发某根下的事件 */
	emit(root: string, eventType: string, filename: string | null): void {
		this.listeners.get(root)?.(eventType, filename);
	}

	/** 触发某根下的 watcher 异常 */
	emitError(root: string, error: unknown): void {
		this.errorListeners.get(root)?.(error);
	}
}

/** 搭建转发器与桩 */
function setup(
	exists: (filePath: string) => boolean = () => true,
	overrides: Partial<LspWatchedFilesForwarderOptions> = {},
) {
	const watchers = new FakeWatchers();
	const sent: Array<{ serverId: string; changes: FileEvent[] }> = [];
	const logs: Array<{ message: string; error?: unknown }> = [];
	const changes: string[][] = [];
	const forwarder = new LspWatchedFilesForwarder({
		roots: () => [ROOT],
		send: (serverId, changed) => {
			sent.push({ serverId, changes: changed });
		},
		watch: watchers.factory,
		stat: exists,
		flushMs: 50,
		retryMs: 100,
		log: (message, error) => {
			logs.push({ message, error });
		},
		onChanges: (items) => {
			changes.push(items.map((item) => item.filePath));
		},
		...overrides,
	});
	return { forwarder, watchers, sent, logs, changes };
}

describe('LspWatchedFilesForwarder', () => {
	beforeEach(() => {
		jest.useFakeTimers();
	});
	afterEach(() => {
		jest.useRealTimers();
	});

	it('注册后按 glob 与事件类型投递变更通知', () => {
		const { forwarder, watchers, sent } = setup();
		forwarder.register({
			serverId: 'ts',
			registrationId: 'r1',
			options: { watchers: [{ globPattern: '**/*.ts', kind: 7 }] },
		});
		expect(watchers.listeners.has(ROOT)).toBe(true);
		watchers.emit(ROOT, 'change', 'src/a.ts');
		jest.advanceTimersByTime(50);
		expect(sent).toEqual([{ serverId: 'ts', changes: [{ uri: TS_URI, type: 2 }] }]);
	});

	it('多服务器按各自 WatchKind 与模式分别投递', () => {
		const existing = new Set<string>([TS_FILE]);
		const { forwarder, watchers, sent } = setup((filePath) => existing.has(filePath));
		forwarder.register({ serverId: 'creator', registrationId: 'r1', options: { watchers: [{ globPattern: '**/*.ts', kind: 1 }] } });
		forwarder.register({ serverId: 'deleter', registrationId: 'r1', options: { watchers: [{ globPattern: '**/*.ts', kind: 4 }] } });
		watchers.emit(ROOT, 'rename', 'src/a.ts');
		jest.advanceTimersByTime(50);
		expect(sent).toEqual([{ serverId: 'creator', changes: [{ uri: TS_URI, type: 1 }] }]);
		sent.length = 0;
		existing.delete(TS_FILE);
		watchers.emit(ROOT, 'rename', 'src/a.ts');
		jest.advanceTimersByTime(50);
		expect(sent).toEqual([{ serverId: 'deleter', changes: [{ uri: TS_URI, type: 3 }] }]);
	});

	it('事件在窗口内聚合去重', () => {
		const { forwarder, watchers, sent } = setup();
		forwarder.register({ serverId: 'ts', registrationId: 'r1', options: { watchers: [{ globPattern: '**/*.ts' }] } });
		watchers.emit(ROOT, 'change', 'src/a.ts');
		watchers.emit(ROOT, 'change', 'src/a.ts');
		jest.advanceTimersByTime(50);
		expect(sent[0]!.changes).toHaveLength(1);
	});

	it('注销后不再投递，close 关闭全部 watcher', () => {
		const { forwarder, watchers, sent } = setup();
		forwarder.register({ serverId: 'ts', registrationId: 'r1', options: { watchers: [{ globPattern: '**/*.ts' }] } });
		forwarder.unregister('ts', 'r1');
		watchers.emit(ROOT, 'change', 'src/a.ts');
		jest.advanceTimersByTime(50);
		expect(sent).toEqual([]);
		forwarder.close();
		expect(watchers.alive).toBe(0);
	});

	it('依赖与版本库目录事件被内建排除', () => {
		const { forwarder, watchers, sent, logs } = setup();
		forwarder.register({ serverId: 'ts', registrationId: 'r1', options: { watchers: [{ globPattern: '**/*' }] } });
		watchers.emit(ROOT, 'change', 'node_modules/pkg/a.ts');
		watchers.emit(ROOT, 'change', '.git/objects/pack.idx');
		watchers.emit(ROOT, 'change', 'dist/app.js');
		jest.advanceTimersByTime(50);
		expect(sent).toEqual([]);
		expect(logs).toEqual([]);
	});

	it('filename 为 null 时安全忽略并记录调试日志', () => {
		const { forwarder, watchers, sent, logs } = setup();
		forwarder.register({ serverId: 'ts', registrationId: 'r1', options: { watchers: [{ globPattern: '**/*.ts' }] } });
		watchers.emit(ROOT, 'change', null);
		jest.advanceTimersByTime(50);
		expect(sent).toEqual([]);
		expect(logs.some((entry) => entry.message.includes('缺少文件名'))).toBe(true);
	});

	it('watcher 异常被记录并在降级窗口后重建', () => {
		const { forwarder, watchers, logs } = setup();
		forwarder.register({ serverId: 'ts', registrationId: 'r1', options: { watchers: [{ globPattern: '**/*.ts' }] } });
		watchers.emitError(ROOT, new Error('EPERM'));
		expect(watchers.alive).toBe(0);
		expect(logs.some((entry) => entry.error instanceof Error)).toBe(true);
		jest.advanceTimersByTime(100);
		expect(watchers.listeners.has(ROOT)).toBe(true);
		expect(watchers.alive).toBe(1);
	});

	it('watcher 同步启动失败不向外抛错并重试', () => {
		const { forwarder, watchers, logs } = setup();
		watchers.failStarts = 1;
		expect(() =>
			forwarder.register({ serverId: 'ts', registrationId: 'r1', options: { watchers: [{ globPattern: '**/*.ts' }] } })
		).not.toThrow();
		expect(logs.some((entry) => entry.error instanceof Error)).toBe(true);
		jest.advanceTimersByTime(100);
		expect(watchers.alive).toBe(1);
	});

	it('连续重建失败达到上限后停止监听', () => {
		const { forwarder, watchers, logs } = setup();
		watchers.failStarts = 4;
		expect(() =>
			forwarder.register({ serverId: 'ts', registrationId: 'r1', options: { watchers: [{ globPattern: '**/*.ts' }] } })
		).not.toThrow();
		// info 指数退避：100 + 200 + 400 毫秒，需覆盖完整退避序列
		jest.advanceTimersByTime(1000);
		expect(watchers.alive).toBe(0);
		expect(logs.some((entry) => entry.message.includes('耗尽'))).toBe(true);
	});

	it('多个注册共享基准目录时只打开一个 watcher', () => {
		const { forwarder, watchers } = setup();
		forwarder.register({ serverId: 'ts', registrationId: 'r1', options: { watchers: [{ globPattern: '**/*.ts' }] } });
		forwarder.register({ serverId: 'eslint', registrationId: 'r1', options: { watchers: [{ globPattern: '**/*.ts' }] } });
		forwarder.register({ serverId: 'ts', registrationId: 'r2', options: { watchers: [{ globPattern: 'src/**/*.ts' }] } });
		expect(watchers.listeners.size).toBe(1);
		expect(watchers.alive).toBe(1);
		expect(watchers.recursiveFlags.get(ROOT)).toBe(true);
		forwarder.unregisterServer('eslint');
		forwarder.unregister('ts', 'r1');
		forwarder.unregister('ts', 'r2');
		expect(watchers.alive).toBe(0);
	});

	it('缺失基准目录等待最近已存在祖先，目录出现后转为递归监听', () => {
		const later = path.join(ROOT, 'later');
		const dirs = new Set<string>([ROOT]);
		const { forwarder, watchers, sent } = setup(() => true, {
			isDirectory: (dir) => dirs.has(path.normalize(dir)),
		});
		forwarder.register({
			serverId: 'ts',
			registrationId: 'r1',
			options: { watchers: [{ globPattern: `${later}/**/*.ts` }] },
		});
		expect(watchers.listeners.has(ROOT)).toBe(true);
		expect(watchers.recursiveFlags.get(ROOT)).toBe(false);
		dirs.add(path.normalize(later));
		watchers.emit(ROOT, 'rename', 'later');
		jest.advanceTimersByTime(100);
		expect(watchers.listeners.has(later)).toBe(true);
		expect(watchers.recursiveFlags.get(later)).toBe(true);
		watchers.emit(later, 'change', 'a.ts');
		jest.advanceTimersByTime(50);
		expect(sent[0]?.changes.map((event) => event.uri)).toContain(pathToFileURL(path.join(later, 'a.ts')).toString());
	});

	it('句柄超限时降级逐目录监听并跳过依赖/版本库目录', async () => {
		const readdir = async (dir: string): Promise<LspDirectoryEntry[]> => {
			if (path.normalize(dir) !== path.normalize(ROOT)) {
				return [];
			}
			return [
				{ name: 'src', isDirectory: true },
				{ name: 'node_modules', isDirectory: true },
				{ name: '.git', isDirectory: true },
			];
		};
		const { forwarder, watchers, sent } = setup(() => true, { readdir });
		watchers.failRecursive = true;
		forwarder.register({ serverId: 'ts', registrationId: 'r1', options: { watchers: [{ globPattern: '**/*.ts' }] } });
		await new Promise<void>((resolve) => setImmediate(resolve));
		const src = path.join(ROOT, 'src');
		expect(watchers.listeners.has(ROOT)).toBe(true);
		expect(watchers.listeners.has(src)).toBe(true);
		expect(watchers.listeners.has(path.join(ROOT, 'node_modules'))).toBe(false);
		expect(watchers.listeners.has(path.join(ROOT, '.git'))).toBe(false);
		watchers.emit(ROOT, 'change', 'src/a.ts');
		watchers.emit(ROOT, 'change', 'node_modules/pkg/a.ts');
		jest.advanceTimersByTime(50);
		expect(sent[0]?.changes.map((event) => event.uri)).toEqual([
			pathToFileURL(path.join(src, 'a.ts')).toString(),
		]);
	});

	it('Linux 主动逐目录监听：树根保留，依赖/版本库目录跳过', async () => {
		const readdir = async (dir: string): Promise<LspDirectoryEntry[]> => {
			if (path.normalize(dir) !== path.normalize(ROOT)) {
				return [];
			}
			return [
				{ name: 'src', isDirectory: true },
				{ name: 'node_modules', isDirectory: true },
				{ name: '.git', isDirectory: true },
			];
		};
		const { forwarder, watchers } = setup(() => true, {
			readdir,
			platform: 'linux',
			inotifyLimit: 8,
		});
		forwarder.register({ serverId: 'ts', registrationId: 'r1', options: { watchers: [{ globPattern: '**/*.ts' }] } });
		await new Promise<void>((resolve) => setImmediate(resolve));
		const src = path.join(ROOT, 'src');
		expect(watchers.recursiveFlags.get(ROOT)).toBe(false);
		expect(watchers.listeners.has(src)).toBe(true);
		expect(watchers.recursiveFlags.get(src)).toBe(false);
		expect(watchers.listeners.has(path.join(ROOT, 'node_modules'))).toBe(false);
		expect(watchers.listeners.has(path.join(ROOT, '.git'))).toBe(false);
	});

	it('预算仅剩树根时子目录不监听', async () => {
		const readdir = async (dir: string): Promise<LspDirectoryEntry[]> =>
			path.normalize(dir) === path.normalize(ROOT) ? [{ name: 'src', isDirectory: true }] : [];
		const { forwarder, watchers } = setup(() => true, {
			readdir,
			platform: 'linux',
			inotifyLimit: 1,
		});
		forwarder.register({ serverId: 'ts', registrationId: 'r1', options: { watchers: [{ globPattern: '**/*.ts' }] } });
		await new Promise<void>((resolve) => setImmediate(resolve));
		expect(watchers.listeners.has(ROOT)).toBe(true);
		expect(watchers.listeners.has(path.join(ROOT, 'src'))).toBe(false);
	});

	it('聚合后把受影响的文件路径交给缓存失效回调', () => {
		const { forwarder, watchers, changes } = setup();
		forwarder.register({ serverId: 'ts', registrationId: 'r1', options: { watchers: [{ globPattern: '**/*.ts' }] } });
		watchers.emit(ROOT, 'change', 'node_modules/pkg/a.ts');
		watchers.emit(ROOT, 'change', 'src/a.ts');
		jest.advanceTimersByTime(50);
		expect(changes).toEqual([[TS_FILE]]);
	});
});
