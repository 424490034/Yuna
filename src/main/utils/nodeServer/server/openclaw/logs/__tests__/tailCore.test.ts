// info 日志尾部读取测试：按 64KB 分块回读，不整文件读取

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
	LOG_TAIL_CHUNK_BYTES,
	readTailText,
} from '../tailCore';

// info 每个用例独立临时目录
function makeLogPath(): string {
	return join(mkdtempSync(join(tmpdir(), 'openclaw-log-tail-')), 'main.log');
}

describe('readTailText', () => {
	let logPath: string;

	beforeEach(() => {
		logPath = makeLogPath();
	});

	afterEach(() => {
		rmSync(join(logPath, '..'), { recursive: true, force: true });
	});

	// info 返回最后 N 行
	it('返回最后 N 行', async () => {
		writeFileSync(logPath, 'line1\nline2\nline3\nline4', 'utf-8');
		await expect(readTailText(logPath, 2)).resolves.toBe('line3\nline4');
	});

	// info 大文件只回读尾部窗口，仍能取到末尾行
	it('大文件回读尾部窗口', async () => {
		const padding = `${'x'.repeat(LOG_TAIL_CHUNK_BYTES)}\n`;
		writeFileSync(logPath, `${padding}tail-a\ntail-b`, 'utf-8');
		await expect(readTailText(logPath, 2)).resolves.toBe('tail-a\ntail-b');
	});

	// info 空文件返回空串
	it('空文件返回空串', async () => {
		writeFileSync(logPath, '', 'utf-8');
		await expect(readTailText(logPath, 10)).resolves.toBe('');
	});
});
