// info 无头事件外发单测：落库先行、订阅分发、游标回放、日志裁剪、异常隔离

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openSuperAgentStore } from './storeCore';
import {
  EVENT_LOG_KEEP,
  createHeadlessEventBus,
  createHeadlessEventLog,
  type HeadlessEvent,
} from './eventsCore';

describe('无头事件外发', () => {
	let dir: string;
	let store: ReturnType<typeof openSuperAgentStore>;

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), 'sa-events-'));
		store = openSuperAgentStore(dir);
	});

	afterEach(() => {
		store.close();
		rmSync(dir, { recursive: true, force: true });
	});

	it('发布事件后可按游标回放（没有窗口也能拿到）', () => {
		const log = createHeadlessEventLog(store.db);
		const bus = createHeadlessEventBus({ log, now: () => 1000 });
		const event = bus.publish({ kind: 'ticket-created', subject: 'T-1', payload: { title: '修登录' } });

		expect(event.seq).toBe(1);
		expect(event.kind).toBe('ticket-created');
		expect(event.payload).toEqual({ title: '修登录' });
		expect(bus.cursor()).toBe(1);
		expect(bus.replay(0)).toEqual([event]);
		// info 回放到最新序号之后没有新事件
		expect(bus.replay(event.seq)).toEqual([]);
	});

	it('订阅者按发布顺序收到事件', () => {
		const log = createHeadlessEventLog(store.db);
		const bus = createHeadlessEventBus({ log, now: () => 1 });
		const seen: string[] = [];
		const off = bus.subscribe((item) => seen.push(`${item.seq}:${item.kind}`));
		bus.publish({ kind: 'ticket-updated', subject: 'T-1' });
		bus.publish({ kind: 'ticket-ended', subject: 'T-1' });
		off();
		bus.publish({ kind: 'ticket-updated', subject: 'T-2' });

		expect(seen).toEqual(['1:ticket-updated', '2:ticket-ended']);
	});

	it('单个订阅者抛错不影响其它订阅者与落库', () => {
		const log = createHeadlessEventLog(store.db);
		const bus = createHeadlessEventBus({ log, now: () => 1 });
		const seen: HeadlessEvent[] = [];
		bus.subscribe(() => {
			throw new Error('subscriber boom');
		});
		bus.subscribe((item) => seen.push(item));

		const event = bus.publish({ kind: 'runtime-error', subject: 'worker', payload: { detail: 'x' } });
		expect(seen).toEqual([event]);
		expect(bus.replay(0)).toHaveLength(1);
	});

	it('重启后可从库内游标继续回放（不依赖内存）', () => {
		const first = createHeadlessEventBus({
			log: createHeadlessEventLog(store.db),
			now: () => 1,
		});
		first.publish({ kind: 'decision-recorded', subject: 'D-1' });
		first.publish({ kind: 'decision-recorded', subject: 'D-2' });

		// info 模拟新进程：新日志与新总线，只剩库内数据
		const second = createHeadlessEventBus({
			log: createHeadlessEventLog(store.db),
			now: () => 2,
		});
		expect(second.cursor()).toBe(2);
		expect(second.replay(1).map((item) => item.subject)).toEqual(['D-2']);
	});

	it('超出保留条数后裁剪最老事件', () => {
		const log = createHeadlessEventLog(store.db);
		const bus = createHeadlessEventBus({ log, now: () => 1, keep: 3 });
		for (let index = 0; index < 6; index += 1) {
			bus.publish({ kind: 'ticket-updated', subject: `T-${index}` });
		}
		const remaining = bus.replay(0, 100).map((item) => item.subject);
		expect(remaining).toEqual(['T-3', 'T-4', 'T-5']);
	});

	it('默认保留条数为 500', () => {
		expect(EVENT_LOG_KEEP).toBe(500);
	});

	it('载荷损坏时事件仍可读（载荷退化为空对象）', () => {
		const log = createHeadlessEventLog(store.db);
		const bus = createHeadlessEventBus({ log, now: () => 1 });
		bus.publish({ kind: 'source-health', subject: 'im' });
		store.db.prepare('UPDATE headless_event SET payload_json = ? WHERE seq = 1').run('{bad json');

		expect(bus.replay(0)).toEqual([
			{ seq: 1, kind: 'source-health', subject: 'im', payload: {}, at: 1 },
		]);
	});
});
