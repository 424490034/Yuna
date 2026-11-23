/**
 * sseEventBatcher 测试：时间窗批量合并、背压暂停/恢复、终态强制 flush。
 */
import { createSseEventBatcher, type SseWriteSink } from '../sseEventBatcher';

/** 手动调度器（注入定时器，避免依赖真实时钟） */
function makeScheduler() {
	let callback: (() => void) | null = null;
	return {
		setTimer: (fn: () => void): unknown => {
			callback = fn;
			return Symbol('timer');
		},
		clearTimer: (): void => {
			callback = null;
		},
		run(): void {
			const fn = callback;
			callback = null;
			fn?.();
		},
		hasPending(): boolean {
			return callback !== null;
		},
	};
}

/** 可切换背压的写出目标 */
function makeSink(initialAccept: boolean) {
	const chunks: string[] = [];
	let accept = initialAccept;
	let drainListener: (() => void) | null = null;
	const sink: SseWriteSink = {
		write(chunk: string): boolean {
			chunks.push(chunk);
			return accept;
		},
		onDrain(listener: () => void): void {
			drainListener = listener;
		},
	};
	return {
		sink,
		chunks,
		accept(value: boolean): void {
			accept = value;
		},
		drain(): void {
			const listener = drainListener;
			drainListener = null;
			listener?.();
		},
	};
}

describe('createSseEventBatcher', () => {
	it('同一时间窗内多次入队合并为一次物理 write', () => {
		const scheduler = makeScheduler();
		const target = makeSink(true);
		const batcher = createSseEventBatcher(target.sink, {
			batchMs: 12,
			setTimer: scheduler.setTimer,
			clearTimer: scheduler.clearTimer,
		});

		for (let index = 0; index < 1000; index += 1) {
			batcher.push(`event-${index}\n\n`);
		}
		// info 窗口未到：只入队不写，证明不会逐条写
		expect(target.chunks).toHaveLength(0);
		expect(batcher.pending()).toBe(1000);

		scheduler.run();
		expect(batcher.writeCount()).toBe(1);
		expect(target.chunks).toHaveLength(1);
		expect(target.chunks[0]?.startsWith('event-0')).toBe(true);
		expect(target.chunks[0]?.includes('event-999')).toBe(true);
		expect(batcher.pending()).toBe(0);
	});

	it('write 返回 false 时暂停写出，drain 后恢复批量', () => {
		const scheduler = makeScheduler();
		const target = makeSink(false);
		const batcher = createSseEventBatcher(target.sink, {
			batchMs: 8,
			setTimer: scheduler.setTimer,
			clearTimer: scheduler.clearTimer,
		});

		batcher.push('first\n\n');
		scheduler.run();
		expect(target.chunks).toHaveLength(1);
		expect(batcher.writeCount()).toBe(1);

		// info 背压期间继续入队但不产生新写，且不排定定时器
		batcher.push('second\n\n');
		expect(scheduler.hasPending()).toBe(false);
		scheduler.run();
		expect(target.chunks).toHaveLength(1);

		// info drain 解除背压后恢复批量写出
		target.accept(true);
		target.drain();
		expect(scheduler.hasPending()).toBe(true);
		scheduler.run();
		expect(target.chunks).toHaveLength(2);
		expect(target.chunks[1]).toContain('second');
	});

	it('finish 强制写出窗口内剩余事件（背压下也不丢）', () => {
		const scheduler = makeScheduler();
		const target = makeSink(false);
		const batcher = createSseEventBatcher(target.sink, {
			batchMs: 16,
			setTimer: scheduler.setTimer,
			clearTimer: scheduler.clearTimer,
		});

		batcher.push('a\n\n');
		scheduler.run();
		// info 进入背压；此时入队的 b 尚未写出
		batcher.push('b\n\n');
		expect(target.chunks).toHaveLength(1);

		batcher.finish();
		expect(target.chunks).toHaveLength(2);
		expect(target.chunks[1]).toContain('b');
		expect(batcher.pending()).toBe(0);

		// info 终态后的入队被忽略
		batcher.push('c\n\n');
		expect(batcher.pending()).toBe(0);
	});
});
