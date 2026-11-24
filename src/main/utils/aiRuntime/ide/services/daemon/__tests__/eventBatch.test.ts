/**
 * eventBatch 单测 — 微任务合批、顺序保持与断开清理。
 */

import { EventBatchQueue } from '../unified/eventBatch';

/** 等待本轮微任务执行完毕 */
async function flushMicrotasks(): Promise<void> {
	await Promise.resolve();
	await Promise.resolve();
}

describe('EventBatchQueue', () => {
	it('同一微任务内的事件按入队顺序合并为一次写出', async () => {
		const writes: string[][] = [];
		const queue = new EventBatchQueue<string>((items) => writes.push(items));

		queue.push('unit-1');
		queue.push('completed-1');
		queue.push('notify-1');
		expect(writes).toHaveLength(0);

		await flushMicrotasks();
		expect(writes).toEqual([['unit-1', 'completed-1', 'notify-1']]);
		expect(queue.size).toBe(0);
	});

	it('写出后新事件开启新批次且不丢失', async () => {
		const writes: string[][] = [];
		const queue = new EventBatchQueue<string>((items) => writes.push(items));

		queue.push('unit-1');
		await flushMicrotasks();
		queue.push('completed-2');
		queue.push('notify-2');
		await flushMicrotasks();

		expect(writes).toEqual([['unit-1'], ['completed-2', 'notify-2']]);
	});

	it('清空队列会丢弃尚未写出的事件（订阅断开清理）', async () => {
		const writes: string[][] = [];
		const queue = new EventBatchQueue<string>((items) => writes.push(items));

		queue.push('completed-1');
		queue.clear();
		await flushMicrotasks();

		expect(writes).toHaveLength(0);
		expect(queue.size).toBe(0);
	});

	it('显式 flush 立即写出当前批次', () => {
		const writes: string[][] = [];
		const queue = new EventBatchQueue<string>((items) => writes.push(items));

		queue.push('notify-1');
		queue.flush();
		expect(writes).toEqual([['notify-1']]);
	});
});
