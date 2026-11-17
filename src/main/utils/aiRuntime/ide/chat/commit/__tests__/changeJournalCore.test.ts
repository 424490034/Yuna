/**
 * 编辑日志核心测试：追加记录、内容快照、BOM 保真与提交记录。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ChangeJournal, readJournalSnapshot } from '../changeJournalCore';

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

	it('按写入顺序记录变更并可按代理回读快照', async () => {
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
		expect(await journal.blob(first.before as string)).toBe('one\ntwo\n');
		expect(await journal.blob(first.after as string)).toBe('one\nTWO\n');
		const second = records[1];
		if (second.type !== 'change') {
			throw new Error('expected change record');
		}
		expect(second.parent).toBe('main');
		expect(second.before).toBeNull();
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
		expect(await journal.blob(record.before as string)).toBe(bomText);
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
