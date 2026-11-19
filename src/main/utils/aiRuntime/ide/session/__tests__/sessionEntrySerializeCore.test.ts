/**
 * 会话 entry 落盘序列化单测：抛错 getter / 循环引用的降级投影与写入隔离。
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { sanitizeSessionEntry, stringifySessionEntry } from '../sessionEntrySerializeCore';
import {
	appendEntries,
	encodeHeaderLine,
	readEntries,
	writeSessionFile,
} from '../sessionJsonlCore';
import { prepareEntriesForPersistence } from '../sessionPersistTrimCore';

jest.mock('../../../../logger', () => ({
	aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

jest.mock('../sessionPersistTrimCore', () => {
	const actual = jest.requireActual('../sessionPersistTrimCore') as typeof import('../sessionPersistTrimCore');
	return { ...actual, prepareEntriesForPersistence: jest.fn(actual.prepareEntriesForPersistence) };
});

import { aiLogger } from '../../../../logger';

describe('sanitizeSessionEntry', () => {
	it('抛错 getter 字段被跳过，其余字段保留', () => {
		const entry = {
			id: 'bad',
			kind: 'message',
			get details(): unknown {
				throw new Error('getter boom');
			},
			keep: 'ok',
		};
		const safe = sanitizeSessionEntry(entry) as Record<string, unknown>;
		expect(safe.id).toBe('bad');
		expect(safe.keep).toBe('ok');
		expect('details' in safe).toBe(false);
	});

	it('嵌套抛错 getter 只丢弃该字段', () => {
		const details = {
			keep: 1,
			get data(): unknown {
				throw new Error('nested boom');
			},
		};
		const safe = sanitizeSessionEntry({ id: 'e1', details }) as {
			details: Record<string, unknown>;
		};
		expect(safe.details.keep).toBe(1);
		expect('data' in safe.details).toBe(false);
	});

	it('循环引用降级为可序列化结构', () => {
		const entry: Record<string, unknown> = { id: 'cycle' };
		entry.self = entry;
		const safe = sanitizeSessionEntry(entry) as Record<string, unknown>;
		expect(safe.id).toBe('cycle');
		expect('self' in safe).toBe(false);
	});
});

describe('stringifySessionEntry', () => {
	it('正常 entry 与原 JSON 序列化字节一致', () => {
		const entry = { id: 'e1', kind: 'message', content: 'hello' };
		expect(stringifySessionEntry(entry)).toBe(JSON.stringify(entry));
	});

	it('抛错 getter 降级后仍返回可解析 JSON', () => {
		const entry = {
			id: 'e1',
			get payload(): unknown {
				throw new Error('boom');
			},
		};
		const text = stringifySessionEntry(entry);
		expect(typeof text).toBe('string');
		expect(JSON.parse(text as string)).toEqual({ id: 'e1' });
	});
});

describe('序列化失败告警', () => {
	it('抛错 getter 降级时告警包含 entry id、kind 与降级结论', () => {
		jest.clearAllMocks();
		const entry = {
			id: 'warn-degraded',
			kind: 'warn_degraded_kind',
			get payload(): unknown {
				throw new Error('getter boom');
			},
		};
		expect(stringifySessionEntry(entry)).not.toBeNull();
		expect(aiLogger.warn).toHaveBeenCalledTimes(1);
		const warnText = String((aiLogger.warn as jest.Mock).mock.calls[0]?.[0]);
		expect(warnText).toContain('warn-degraded');
		expect(warnText).toContain('warn_degraded_kind');
		expect(warnText).toContain('degraded');
	});

	it('同类错误按种类去重，不随每次追加刷屏', () => {
		jest.clearAllMocks();
		const makeEntry = (id: string) => ({
			id,
			kind: 'warn_dedupe_kind',
			get payload(): unknown {
				throw new Error('getter boom');
			},
		});
		expect(stringifySessionEntry(makeEntry('dedupe-1'))).not.toBeNull();
		expect(stringifySessionEntry(makeEntry('dedupe-2'))).not.toBeNull();
		expect(aiLogger.warn).toHaveBeenCalledTimes(1);
	});

	it('正常 entry 不产生告警', () => {
		jest.clearAllMocks();
		expect(stringifySessionEntry({ id: 'normal', kind: 'message', content: 'ok' })).toBe(
			JSON.stringify({ id: 'normal', kind: 'message', content: 'ok' }),
		);
		expect(aiLogger.warn).not.toHaveBeenCalled();
	});
});

describe('落盘写入隔离', () => {
	let dir = '';
	let file = '';

	beforeEach(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-session-serialize-'));
		file = path.join(dir, 'thread.jsonl');
	});

	afterEach(() => {
		fs.rmSync(dir, { recursive: true, force: true });
	});

	it('单条 entry 抛错不阻断同批后续 entry 写入', async () => {
		await writeSessionFile(file, { threadId: 't1', workspaceKey: 'w', title: 'x', createdAt: 1 }, []);
		const bad = {
			id: 'bad',
			kind: 'message',
			get details(): unknown {
				throw new Error('boom');
			},
		};
		const good = { id: 'good', parentId: 'bad', timestamp: 2, kind: 'message', content: 'ok' };
		const result = await appendEntries(file, [bad, good]);
		expect(result.ok).toBe(true);
		const read = await readEntries(file);
		expect(read.entries.map((entry) => entry.id)).toEqual(['bad', 'good']);
		expect(read.entries[1].content).toBe('ok');
	});

	it('坏 entry 之后的追加仍可继续（不静默停写）', async () => {
		await writeSessionFile(file, { threadId: 't1', workspaceKey: 'w', title: 'x', createdAt: 1 }, []);
		const bad = {
			id: 'bad',
			kind: 'message',
			get details(): unknown {
				throw new Error('boom');
			},
		};
		const first = await appendEntries(file, [bad]);
		const second = await appendEntries(file, [
			{ id: 'after', parentId: 'bad', timestamp: 3, kind: 'message', content: 'after' },
		]);
		expect(first.ok).toBe(true);
		expect(second.ok).toBe(true);
		const read = await readEntries(file);
		expect(read.entries.map((entry) => entry.id)).toEqual(['bad', 'after']);
	});

	it('完全不可序列化 entry 被跳过并告警，后续正常 entry 不丢', async () => {
		jest.clearAllMocks();
		await writeSessionFile(file, { threadId: 't1', workspaceKey: 'w', title: 'x', createdAt: 1 }, []);
		const result = await appendEntries(file, [
			(() => undefined) as never,
			{ id: 'after-skip', parentId: null, timestamp: 2, kind: 'message', content: 'ok' },
		]);
		expect(result.ok).toBe(true);
		const read = await readEntries(file);
		expect(read.entries.map((entry) => entry.id)).toEqual(['after-skip']);
		expect(aiLogger.warn).toHaveBeenCalled();
	});

	it('writeSessionFile 遇到抛错 getter 不抛错且保留可读 entry', async () => {
		const bad = {
			id: 'bad',
			kind: 'message',
			get details(): unknown {
				throw new Error('boom');
			},
		};
		const good = { id: 'good', timestamp: 1, kind: 'message', content: 'ok' };
		await expect(
			writeSessionFile(
				file,
				{ threadId: 't1', workspaceKey: 'w', title: 'x', createdAt: 1 },
				[bad, good],
			),
		).resolves.toBeUndefined();
		const read = await readEntries(file);
		expect(read.entries.map((entry) => entry.id)).toEqual(['bad', 'good']);
	});

	it('持久化裁剪开启时抛错 getter 不阻断处理', () => {
		const bad = {
			id: 'bad',
			kind: 'message',
			get details(): unknown {
				throw new Error('boom');
			},
		};
		const out = prepareEntriesForPersistence([bad], { enabled: true });
		expect(out).toHaveLength(1);
		expect((out[0] as { id: string }).id).toBe('bad');
	});

	it('持久化前置处理抛错时 writeSessionFile 降级为原样写入', async () => {
		jest.clearAllMocks();
		const prepareMock = prepareEntriesForPersistence as jest.MockedFunction<typeof prepareEntriesForPersistence>;
		prepareMock.mockImplementationOnce(() => {
			throw new Error('prepare boom');
		});
		const entry = { id: 'prep-ok', parentId: null, timestamp: 1, kind: 'message', content: 'ok' };
		await expect(
			writeSessionFile(file, { threadId: 't1', workspaceKey: 'w', title: 'x', createdAt: 1 }, [entry]),
		).resolves.toBeUndefined();
		const read = await readEntries(file);
		expect(read.entries.map((item) => item.id)).toEqual(['prep-ok']);
		expect(aiLogger.warn).toHaveBeenCalled();
	});

	it('持久化前置处理抛错时 appendEntries 不 reject，正常 entry 不丢', async () => {
		jest.clearAllMocks();
		await writeSessionFile(file, { threadId: 't1', workspaceKey: 'w', title: 'x', createdAt: 1 }, []);
		const prepareMock = prepareEntriesForPersistence as jest.MockedFunction<typeof prepareEntriesForPersistence>;
		prepareMock.mockImplementationOnce(() => {
			throw new Error('prepare boom');
		});
		const result = await appendEntries(file, [
			{ id: 'append-ok', parentId: null, timestamp: 1, kind: 'message', content: 'ok' },
		]);
		expect(result.ok).toBe(true);
		const read = await readEntries(file);
		expect(read.entries.map((item) => item.id)).toEqual(['append-ok']);
	});

	it('正常 entry 落盘字节与原生 JSON 序列化一致', async () => {
		const entries = [
			{ id: 'b1', parentId: null, timestamp: 1, kind: 'message', content: '稳定' },
			{ id: 'b2', parentId: 'b1', timestamp: 2, kind: 'custom_message', role: 'user', content: 'ok' },
		];
		await writeSessionFile(file, { threadId: 't1', workspaceKey: 'w', title: 'x', createdAt: 1 }, entries);
		const expected = `${encodeHeaderLine({ threadId: 't1', workspaceKey: 'w', title: 'x', createdAt: 1 })}${entries
			.map((entry) => `${JSON.stringify(entry)}\n`)
			.join('')}`;
		expect(fs.readFileSync(file, 'utf-8')).toBe(expected);
	});
});
