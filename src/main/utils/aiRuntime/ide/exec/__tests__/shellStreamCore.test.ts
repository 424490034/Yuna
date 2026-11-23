/**
 * shellStreamCore 单测：行缓冲、节流、超量丢弃、取消与超大输出尾部保留。
 */

import { ShellOutputStream, type ShellStreamUpdate } from '../shellStreamCore';

/** 采集投递批次的辅助器 */
function collector() {
	const updates: ShellStreamUpdate[] = [];
	const onUpdate = (update: ShellStreamUpdate): void => {
		updates.push(update);
	};
	return { updates, onUpdate };
}

describe('ShellOutputStream 行缓冲与节流', () => {
	it('跨块半行拼接后才投递完整行', () => {
		const { updates, onUpdate } = collector();
		const stream = new ShellOutputStream({ stream: 'stdout', onUpdate, flushIntervalMs: 0 });
		stream.push(Buffer.from('hel'));
		expect(updates).toHaveLength(0);
		stream.push(Buffer.from('lo\nworld\n'));
		expect(updates).toHaveLength(1);
		expect(updates[0]?.text).toBe('hello\nworld\n');
		expect(updates[0]?.lineCount).toBe(2);
	});

	it('flush 交出未换行尾行', () => {
		const { updates, onUpdate } = collector();
		const stream = new ShellOutputStream({ stream: 'stderr', onUpdate, flushIntervalMs: 0 });
		stream.push(Buffer.from('tail-without-newline'));
		stream.flush();
		expect(updates).toHaveLength(1);
		expect(updates[0]?.stream).toBe('stderr');
		expect(updates[0]?.text).toBe('tail-without-newline\n');
	});

	it('CRLF 行尾不残留回车符', () => {
		const { updates, onUpdate } = collector();
		const stream = new ShellOutputStream({ stream: 'stdout', onUpdate, flushIntervalMs: 0 });
		stream.push(Buffer.from('a\r\nb\r\n'));
		expect(updates[0]?.text).toBe('a\nb\n');
	});

	it('取消后不再投递', () => {
		const { updates, onUpdate } = collector();
		const stream = new ShellOutputStream({ stream: 'stdout', onUpdate, flushIntervalMs: 0 });
		stream.cancel();
		stream.push(Buffer.from('ignored\n'));
		stream.flush();
		expect(updates).toHaveLength(0);
		expect(stream.stats().cancelled).toBe(true);
	});

	it('单批容量达到上限即投递并限制单批行数', () => {
		const { updates, onUpdate } = collector();
		const stream = new ShellOutputStream({
			stream: 'stdout',
			onUpdate,
			flushIntervalMs: 60_000,
			maxLinesPerUpdate: 3,
		});
		stream.push(Buffer.from('1\n2\n3\n4\n5\n'));
		expect(updates.length).toBeGreaterThanOrEqual(1);
		expect(updates[0]?.lineCount).toBe(3);
		expect(updates[0]?.text).toBe('1\n2\n3\n');
	});

	it('超长单行被裁剪并标记 truncated', () => {
		const { updates, onUpdate } = collector();
		const stream = new ShellOutputStream({
			stream: 'stdout',
			onUpdate,
			flushIntervalMs: 0,
			maxLineChars: 16,
		});
		stream.push(Buffer.from('x'.repeat(400) + '\n'));
		expect(updates[0]?.truncated).toBe(true);
		expect(updates[0]?.text.length).toBeLessThanOrEqual(17);
	});
});

describe('ShellOutputStream 超量输出与尾部保留', () => {
	it('1MB 模拟输出分多批投递且不丢尾部', () => {
		const { updates, onUpdate } = collector();
		const stream = new ShellOutputStream({
			stream: 'stdout',
			onUpdate,
			flushIntervalMs: 0,
		});
		const line = `${'a'.repeat(1023)}\n`;
		stream.push(Buffer.from(line.repeat(1024), 'utf8'));
		stream.flush();
		expect(updates.length).toBeGreaterThan(1);
		expect(updates.at(-1)?.text.endsWith('a'.repeat(1000) + '\n')).toBe(true);
		expect(stream.stats().deliveredLines).toBe(1024);
	});

	it('100MB 风格连续输出内存有界且保留最后一行', () => {
		const { updates, onUpdate } = collector();
		const stream = new ShellOutputStream({
			stream: 'stdout',
			onUpdate,
			flushIntervalMs: 0,
			maxPendingChars: 1024,
			maxCharsPerUpdate: 4 * 1024,
			maxLinesPerUpdate: 32,
			maxLineChars: 512,
		});
		for (let chunk = 0; chunk < 100; chunk += 1) {
			const body = `${'y'.repeat(1023)}\n`.repeat(1024);
			stream.push(Buffer.from(`[chunk-${chunk}]\n${body}`, 'utf8'));
		}
		stream.push(Buffer.from('[LAST-LINE]\n'));
		stream.flush();
		const stats = stream.stats();
		expect(stats.updates).toBeGreaterThan(0);
		expect(stats.droppedLines).toBeGreaterThan(0);
		expect(updates.at(-1)?.text).toContain('[LAST-LINE]');
	});
});
