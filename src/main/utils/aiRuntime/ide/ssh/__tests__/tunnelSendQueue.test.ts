/**
 * 隧道发送队列单测（有界、顺序、控制帧优先、分片、暂停恢复、取消清理）
 *
 * @jest-environment node
 */
import {
	createTunnelSendQueue,
	type TunnelSendQueue,
	type TunnelWriteSink,
} from '../tunnelSendQueue';

/** 底层可写汇替身：记录写入并支持阻塞/放行 */
class FakeSink implements TunnelWriteSink {
	/** 已写入分片 */
	readonly chunks: Buffer[] = [];
	/** 是否阻塞（write 返回 false） */
	blocked = false;
	/** 底层是否销毁 */
	destroyed = false;
	/** 排空监听器 */
	readonly listeners = new Set<() => void>();

	write(chunk: Buffer): boolean {
		this.chunks.push(Buffer.from(chunk));
		return !this.blocked;
	}

	onDrain(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}

	/** 放行底层并触发 drain */
	release(): void {
		this.blocked = false;
		const pending = [...this.listeners];
		this.listeners.clear();
		for (const listener of pending) {
			listener();
		}
	}

	/** 已写入文本 */
	get text(): string {
		return Buffer.concat(this.chunks).toString('utf8');
	}
}

/** 等待一轮事件循环（让队列刷新落地） */
function tick(): Promise<void> {
	return new Promise<void>((resolve) => setImmediate(resolve));
}

/** 创建测试队列 */
function makeQueue(sink: FakeSink, options: { maxQueuedBytes?: number; maxFrameBytes?: number } = {}): TunnelSendQueue {
	return createTunnelSendQueue({
		sink,
		maxQueuedBytes: options.maxQueuedBytes,
		maxFrameBytes: options.maxFrameBytes,
	});
}

describe('createTunnelSendQueue', () => {
	it('大 payload 按帧上限分片且保持顺序', async () => {
		const sink = new FakeSink();
		const queue = makeQueue(sink, { maxFrameBytes: 3, maxQueuedBytes: 1024 });
		expect(queue.send('data', 'abcdef')).toBe(true);
		await queue.drained();
		expect(sink.chunks.map((chunk) => chunk.toString('utf8'))).toEqual(['abc', 'def']);
	});

	it('写满时拒绝入队且不丢数据，排空后可重试', async () => {
		const sink = new FakeSink();
		sink.blocked = true;
		const queue = makeQueue(sink, { maxFrameBytes: 2, maxQueuedBytes: 4 });
		// info 两帧填满有界队列
		expect(queue.send('data', 'ab')).toBe(true);
		expect(queue.send('data', 'cd')).toBe(true);
		expect(queue.queuedBytes).toBe(4);
		// info 超出上限的帧被拒绝（调用方保留该帧，等待 drained 后重试）
		expect(queue.send('data', 'ef')).toBe(false);
		expect(queue.queuedBytes).toBe(4);
		sink.release();
		await queue.drained();
		expect(sink.text).toBe('abcd');
		// info 重试被拒的帧，数据不丢
		expect(queue.send('data', 'ef')).toBe(true);
		await queue.drained();
		expect(sink.text).toBe('abcdef');
	});

	it('空队列允许超限单帧（避免大 payload 永久入队失败）', async () => {
		const sink = new FakeSink();
		const queue = makeQueue(sink, { maxFrameBytes: 2, maxQueuedBytes: 4 });
		expect(queue.send('data', 'abcdef')).toBe(true);
		await queue.drained();
		expect(sink.text).toBe('abcdef');
	});

	it('控制帧优先于已排队的数据帧', async () => {
		const sink = new FakeSink();
		const queue = makeQueue(sink, { maxFrameBytes: 4, maxQueuedBytes: 1024 });
		// info 数据帧先入队，控制帧随后入队，排空时控制帧仍先写出
		queue.send('data', 'd1');
		queue.send('data', 'd2');
		queue.send('data', 'd3');
		queue.send('control', 'c1');
		await queue.drained();
		expect(sink.text).toBe('c1d1d2d3');
	});

	it('暂停期间不写底层，恢复后继续排空', async () => {
		const sink = new FakeSink();
		const queue = makeQueue(sink, { maxFrameBytes: 64, maxQueuedBytes: 1024 });
		queue.pause();
		queue.send('data', 'hello');
		await tick();
		expect(sink.chunks).toHaveLength(0);
		queue.resume();
		await queue.drained();
		expect(sink.text).toBe('hello');
	});

	it('取消时清空队列并以错误释放等待者', async () => {
		const sink = new FakeSink();
		sink.blocked = true;
		const queue = makeQueue(sink, { maxFrameBytes: 4, maxQueuedBytes: 1024 });
		queue.send('data', 'a');
		queue.send('data', 'b');
		const waiting = queue.drained();
		const failure = new Error('隧道已取消');
		queue.cancel(failure);
		await expect(waiting).rejects.toBe(failure);
		expect(queue.queuedBytes).toBe(0);
		expect(queue.queuedFrames).toBe(0);
		expect(queue.closed).toBe(true);
		expect(queue.send('data', 'c')).toBe(false);
		// info 取消后解除底层 drain 监听，避免悬挂
		expect(sink.listeners.size).toBe(0);
	});

	it('优雅关闭释放等待者并尽力排空', async () => {
		const sink = new FakeSink();
		sink.blocked = true;
		const queue = makeQueue(sink, { maxFrameBytes: 4, maxQueuedBytes: 1024 });
		queue.send('data', 'a');
		queue.send('data', 'b');
		const waiting = queue.drained();
		queue.close();
		await expect(waiting).resolves.toBeUndefined();
		expect(queue.closed).toBe(true);
		sink.release();
		await tick();
		expect(sink.text).toBe('ab');
	});

	it('空帧直接接受且不产生写入', async () => {
		const sink = new FakeSink();
		const queue = makeQueue(sink);
		expect(queue.send('data', '')).toBe(true);
		await queue.drained();
		expect(sink.chunks).toHaveLength(0);
	});
});
