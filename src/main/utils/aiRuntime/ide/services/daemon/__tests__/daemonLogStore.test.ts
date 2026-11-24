// info 服务日志存储测试：按 offset 增量读取、尾窗读取、截断与轮转处理

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
	createDaemonLogStore,
	readPreviousLog,
} from '../daemonLogStore';
import { serviceLogPath } from '../serviceLogCore';

// info 每个用例独立临时目录，避免日志文件串扰
function makeServiceDir(): string {
	return mkdtempSync(join(tmpdir(), 'daemon-log-store-'));
}

describe('daemonLogStore', () => {
	let serviceDir: string;

	beforeEach(() => {
		serviceDir = makeServiceDir();
	});

	afterEach(() => {
		rmSync(serviceDir, { recursive: true, force: true });
	});

	// info 从 0 读取返回全部内容并推进 cursor
	it('readFrom 从头读取全部内容并返回新游标', () => {
		const store = createDaemonLogStore(serviceDir);
		store.append('hello world');
		const result = store.readFrom(0);
		expect(result.text).toBe('hello world');
		expect(result.cursor).toBe(11);
		store.close();
	});

	// info 从既有游标继续读取，只返回增量
	it('readFrom 从游标继续读取仅返回增量', () => {
		const store = createDaemonLogStore(serviceDir);
		store.append('hello');
		store.append(' world');
		const first = store.readFrom(0, 5);
		expect(first.text).toBe('hello');
		expect(first.cursor).toBe(5);
		const second = store.readFrom(first.cursor);
		expect(second.text).toBe(' world');
		expect(second.cursor).toBe(11);
		store.close();
	});

	// info 单次读取按分块上限推进，不一次吞掉大文件
	it('readFrom 按分块上限返回并保留后续增量', () => {
		const store = createDaemonLogStore(serviceDir);
		const chunkSize = 64 * 1024;
		const total = chunkSize + 1024;
		store.append('a'.repeat(total));
		const first = store.readFrom(0, chunkSize);
		expect(first.text).toHaveLength(chunkSize);
		expect(first.cursor).toBe(chunkSize);
		const second = store.readFrom(first.cursor, chunkSize);
		expect(second.text).toHaveLength(1024);
		expect(second.cursor).toBe(total);
		store.close();
	});

	// info 尾窗读取只返回文件末尾窗口
	it('readTail 只读取文件尾部窗口', () => {
		const store = createDaemonLogStore(serviceDir);
		store.append('x'.repeat(100 * 1024));
		const tail = store.readTail(32 * 1024);
		expect(tail).toHaveLength(32 * 1024);
		store.close();
	});

	// info 文件被截断时游标越界，重新从头读取
	it('readFrom 在文件截断后从头读取', () => {
		const store = createDaemonLogStore(serviceDir);
		store.append('abcdef');
		const first = store.readFrom(0);
		expect(first.cursor).toBe(6);
		store.close();
		writeFileSync(serviceLogPath(serviceDir), 'xy', 'utf-8');
		const reopened = createDaemonLogStore(serviceDir);
		const afterTruncate = reopened.readFrom(first.cursor);
		expect(afterTruncate.text).toBe('xy');
		expect(afterTruncate.cursor).toBe(2);
		reopened.close();
	});

	// info 轮转后旧游标大于新文件大小，从新文件头读取
	it('readFrom 在轮转后从新文件头读取', () => {
		const store = createDaemonLogStore(serviceDir);
		store.append('older');
		const before = store.readFrom(0);
		store.rotate();
		store.append('new');
		const afterRotate = store.readFrom(before.cursor);
		expect(afterRotate.text).toBe('new');
		expect(readPreviousLog(serviceDir)).toBe('older');
		store.close();
	});
});
