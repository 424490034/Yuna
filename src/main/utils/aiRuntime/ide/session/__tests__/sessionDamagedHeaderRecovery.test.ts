/**
 * 损坏 header 的端到端恢复：装载可读、写路径不中断、坏文件不被迁移重写。
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { readEntries } from '../sessionJsonlCore';
import {
	appendCompactionEntry,
	loadSession,
	sessionFilePath,
	type SessionThreadMeta,
} from '../sessionStoreCore';

jest.mock('../../../../logger', () => ({
	aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { aiLogger } from '../../../../logger';

/** 会话线程元数据 */
const meta: SessionThreadMeta = { workspaceKey: 'ws', title: 'damaged', createdAt: 1 };

/** 构造带损坏 header 的会话文件（header 行非法 + 一条合法 entry） */
function writeDamagedSession(root: string, threadId: string): string {
	const dir = path.join(root, 'ws');
	fs.mkdirSync(dir, { recursive: true });
	const file = path.join(dir, `${threadId}.jsonl`);
	const entry = { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'a' };
	fs.writeFileSync(file, `broken-header\n${JSON.stringify(entry)}\n`, 'utf-8');
	return file;
}

describe('损坏 header 恢复', () => {
	let root = '';

	beforeEach(() => {
		jest.clearAllMocks();
		root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-damaged-header-'));
	});

	afterEach(() => {
		fs.rmSync(root, { recursive: true, force: true });
	});

	it('loadSession：损坏会话仍从 JSONL 加载后续 entry 并保留原始文件', async () => {
		const file = writeDamagedSession(root, 't1');
		const before = fs.readFileSync(file, 'utf-8');
		const loaded = await loadSession({ root, meta, threadId: 't1' });
		expect(loaded.source).toBe('jsonl');
		expect(loaded.entries.map((entry) => entry.id)).toEqual(['m1']);
		expect(fs.readFileSync(file, 'utf-8')).toBe(before);
		expect(aiLogger.warn).toHaveBeenCalled();
	});

	it('appendCompactionEntry：损坏 header 不阻断写路径重试循环', async () => {
		const file = writeDamagedSession(root, 't1');
		const result = await appendCompactionEntry({
			root,
			meta,
			threadId: 't1',
			summary: 'summary',
			firstKeptEntryId: 'm1',
			tokensBefore: 10,
		});
		expect(result.ok).toBe(true);
		const read = await readEntries(file);
		expect(read.header.damaged).toBe(true);
		expect(read.entries.map((entry) => entry.id)).toEqual(['m1', result.id]);
		expect(sessionFilePath({ root, workspaceKey: 'ws', threadId: 't1' })).toBe(file);
	});
});
