import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { FileEvent } from 'vscode-languageserver-protocol';
import { LspWatchedFilesForwarder } from './lspWatchedFilesForwarder';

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
	/** 当前存活 watcher 数 */
	alive = 0;

	/** watcher 工厂 */
	readonly factory = (dir: string, listener: (eventType: string, filename: string | null) => void) => {
		this.listeners.set(dir, listener);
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
}

/** 搭建转发器与桩 */
function setup(exists: (filePath: string) => boolean = () => true) {
	const watchers = new FakeWatchers();
	const sent: Array<{ serverId: string; changes: FileEvent[] }> = [];
	const forwarder = new LspWatchedFilesForwarder({
		roots: () => [ROOT],
		send: (serverId, changes) => {
			sent.push({ serverId, changes });
		},
		watch: watchers.factory,
		stat: exists,
		flushMs: 50,
	});
	return { forwarder, watchers, sent };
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
});
