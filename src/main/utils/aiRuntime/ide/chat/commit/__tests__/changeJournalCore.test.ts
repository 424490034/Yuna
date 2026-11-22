/**
 * 编辑日志核心测试：追加记录、内容快照、BOM 保真与提交记录。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ChangeJournal, readJournalSnapshot, type ChangeRecord } from '../changeJournalCore';

/** 创建测试用日志目录 */
async function makeDir(prefix: string): Promise<string> {
	return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

describe('changeJournalCore', () => {
	let dir = '';
	let journal: ChangeJournal;

	beforeEach(async () => {
		dir = await makeDir('change-journal-');
		journal = ChangeJournal.at(dir);
	});

	afterEach(async () => {
		await fs.rm(dir, { recursive: true, force: true });
	});

	it('按写入顺序记录变更并可重放写入前后内容', async () => {
		journal.recordChange({
			agent: 'main',
			tool: 'edit',
			path: '/repo/a.txt',
			before: 'one\ntwo\n',
			after: 'one\nTWO\n',
		});
		journal.recordChange({
			agent: 'ta-1',
			parent: 'main',
			tool: 'write',
			path: '/repo/b.txt',
			before: null,
			after: 'new\n',
		});
		await journal.flush();

		const records = await journal.read();
		expect(records.map((record) => record.type)).toEqual(['change', 'change']);
		const first = records[0];
		expect(first).toMatchObject({ agent: 'main', path: '/repo/a.txt' });
		if (first.type !== 'change') {
			throw new Error('expected change record');
		}
		expect(first.sum).toBeDefined();
		expect(first.base).not.toBeUndefined();
		const writes = await journal.snapshots([first]);
		expect(writes).toEqual([
			{ agent: 'main', before: 'one\ntwo\n', after: 'one\nTWO\n' },
		]);
		const second = records[1];
		if (second.type !== 'change') {
			throw new Error('expected change record');
		}
		expect(second.parent).toBe('main');
		expect(second.base).toBeNull();
	});

	it('同一路径连续写入只存行增量并可按链重放', async () => {
		const path = '/repo/a.txt';
		journal.recordChange({ agent: 'main', tool: 'edit', path, before: 'a\nb\nc\n', after: 'a\nB\nc\n' });
		journal.recordChange({ agent: 'main', tool: 'edit', path, before: 'a\nB\nc\n', after: 'a\nB\nC\n' });
		await journal.flush();
		const records = await journal.read();
		if (records[0].type !== 'change' || records[1].type !== 'change') {
			throw new Error('expected change records');
		}
		// info 第二条记录延续上次结果，不再存 base
		expect(records[1].base).toBeUndefined();
		expect(records[1].edit).toBeDefined();
		const writes = await journal.snapshots(records.filter((record): record is ChangeRecord => record.type === 'change'));
		expect(writes?.map((write) => write.after)).toEqual(['a\nB\nc\n', 'a\nB\nC\n']);
	});

	it('陈旧快照或摘要不符时丢弃其前历史并从下一条 base 重放', async () => {
		const path = '/repo/a.txt';
		journal.recordChange({ agent: 'main', tool: 'edit', path, before: 'a\nb\n', after: 'a\nB\n' });
		await journal.flush();
		const [first] = await journal.read();
		if (first.type !== 'change') {
			throw new Error('expected change record');
		}
		// info 篡改摘要模拟陈旧快照
		const stale = { ...first, sum: 'stale' };
		journal.recordChange({ agent: 'main', tool: 'edit', path, before: 'a\nB\n', after: 'a\nB\nc\n' });
		await journal.flush();
		const records = await journal.read();
		if (records[1].type !== 'change') {
			throw new Error('expected change record');
		}
		const replayed = await journal.snapshots([stale, records[1]]);
		// 第二条无 base，无法接上被丢弃的历史
		expect(replayed).toBeUndefined();
	});

	it('重放缺少 blob 的记录返回 undefined', async () => {
		journal.recordChange({ agent: 'main', tool: 'edit', path: '/repo/a.txt', before: 'a\n', after: 'a\nb\n' });
		await journal.flush();
		const [record] = await journal.read();
		if (record.type !== 'change') {
			throw new Error('expected change record');
		}
		if (typeof record.base !== 'string') {
			throw new Error('expected stored base');
		}
		await fs.rm(path.join(dir, 'blobs', record.base), { force: true });
		expect(await journal.snapshots([record])).toBeUndefined();
	});

	it('保留 BOM 作为内容的一部分，快照往返字节一致', async () => {
		const file = path.join(dir, 'bom.txt');
		const bomText = '\uFEFFalpha\nbeta\n';
		await fs.writeFile(file, bomText, 'utf8');

		const snapshot = await readJournalSnapshot(file);
		expect(snapshot?.text).toBe(bomText);

		journal.recordChange({
			agent: 'main',
			tool: 'edit',
			path: file,
			before: snapshot?.text ?? null,
			after: '\uFEFFalpha\nBETA\n',
		});
		await journal.flush();

		const [record] = await journal.read();
		if (record.type !== 'change') {
			throw new Error('expected change record');
		}
		const writes = await journal.snapshots([record]);
		expect(writes?.[0]?.before).toBe(bomText);
	});

	it('提交记录落盘且包含仓库相对路径', async () => {
		await journal.recordCommit({ agent: 'main', sha: 'abc123', paths: ['src/a.ts'] });
		const records = await journal.read();
		expect(records).toHaveLength(1);
		expect(records[0]).toMatchObject({
			type: 'commit',
			agent: 'main',
			sha: 'abc123',
			paths: ['src/a.ts'],
		});
	});

	it('容忍破损尾行且保留此前记录', async () => {
		journal.recordChange({
			agent: 'main',
			tool: 'write',
			path: '/repo/a.txt',
			before: null,
			after: 'ok\n',
		});
		await journal.flush();
		await fs.appendFile(path.join(dir, 'changes.jsonl'), '{"type":"change"');

		const records = await journal.read();
		expect(records).toHaveLength(1);
	});
});
