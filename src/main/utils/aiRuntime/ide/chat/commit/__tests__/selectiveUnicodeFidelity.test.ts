/**
 * CM4 文件名保真测试：Unicode 文件名在 diff/patch 往返中不丢，
 * native 失败可回退、冲突可见。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { renderChangePatch } from '../selectiveCommitPatchCore';
import { commitSelection } from '../selectiveCommitCore';
import { createDraft } from '../selectiveDraftCore';
import type { SelectedChange } from '../selectiveDraft';
import {
	createFixtureJournal,
	createSelectiveRepo,
	headBytes,
	recordCallWindow,
	recordTextEdit,
	type SelectiveRepo,
} from './helpers/selectiveRepo';

jest.setTimeout(60000);

describe('CM4 Unicode 文件名保真', () => {
	let repo: SelectiveRepo;
	let journalDir = '';

	beforeEach(async () => {
		repo = createSelectiveRepo('selective-unicode-');
		journalDir = await fs.mkdtemp(path.join(os.tmpdir(), 'selective-unicode-journal-'));
	});

	afterEach(async () => {
		repo.cleanup();
		await fs.rm(journalDir, { recursive: true, force: true });
	});

	it('中文、emoji、组合字符与含空格文件名在文本提交后逐字保留', async () => {
		const journal = createFixtureJournal(journalDir);
		const names = ['中文.txt', 'emoji😀.txt', 'cafe\u0301.txt', 'caf\u00e9.txt', '家庭👨‍👩‍👧‍👦.txt', 'has space.txt'];
		for (const name of names) {
			await recordTextEdit(journal, {
				agent: 'main',
				path: path.join(repo.dir, name),
				before: null,
				after: `${name}\n`,
			});
			repo.write(name, `${name}\n`);
		}
		const draft = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
		for (const name of names) {
			draft.take({ path: name });
		}
		const outcome = await commitSelection(draft, { subject: 'feat: unicode' }, { journal, agent: { agent: 'main' } });
		expect(outcome.paths).toEqual(expect.arrayContaining(names));
		const listed = repo.git(['-c', 'core.quotepath=false', 'ls-tree', '-r', '--name-only', 'HEAD']).split('\n');
		for (const name of names) {
			expect(listed).toContain(name);
			expect(headBytes(repo, name).toString('utf8')).toBe(`${name}\n`);
		}
	});

	it('Unicode 二进制文件名经 native diff/patch 往返后文件名与字节一致', async () => {
		const original = Buffer.from([0, 1, 2, 0, 255]);
		const names = ['图片😀.png', 'assets/数据😀.bin', 'has space.bin'];
		for (const name of names) {
			repo.write(name, original);
		}
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'seed binary']);
		const next = Buffer.from([9, 0, 8, 7, 0]);
		for (const name of names) {
			repo.write(name, next);
		}
		const journal = createFixtureJournal(journalDir);
		const start = Date.now();
		await recordCallWindow(journal, { agent: 'main', start: start - 1000, end: Date.now() + 1000 });
		const draft = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
		for (const name of names) {
			draft.take({ path: name });
		}
		const outcome = await commitSelection(draft, { subject: 'feat: binary unicode' }, { journal, agent: { agent: 'main' } });
		expect(outcome.paths).toEqual(expect.arrayContaining(names));
		const listed = repo.git(['-c', 'core.quotepath=false', 'ls-tree', '-r', '--name-only', 'HEAD']).split('\n');
		for (const name of names) {
			expect(listed).toContain(name);
			expect(headBytes(repo, name).equals(next)).toBe(true);
		}
	});

	it('native diff 失败时对带文本快照的整体改动回退逐字补丁', async () => {
		const change: SelectedChange = {
			kind: 'whole',
			path: 'tool.sh',
			added: false,
			before: { text: 'echo hi\n', mode: '100644' },
			after: { text: 'echo hi\n', mode: '100755' },
		};
		const patch = await renderChangePatch({
			root: repo.dir,
			head: 'HEAD',
			change,
			diffRunner: async () => ({ ok: false, stdout: '', stderr: 'simulated native failure', exitCode: 128 }),
		});
		expect(patch).toContain('old mode 100644');
		expect(patch).toContain('new mode 100755');
	});

	it('native diff 失败且无文本快照时明确报错，不静默丢改动', async () => {
		repo.write('raw.bin', Buffer.from([0, 1, 2]));
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'base']);
		repo.write('raw.bin', Buffer.from([0, 9, 2]));
		const journal = createFixtureJournal(journalDir);
		const start = Date.now();
		await recordCallWindow(journal, { agent: 'main', start: start - 1000, end: Date.now() + 1000 });
		const draft = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
		draft.take({ path: 'raw.bin' });
		const before = repo.git(['rev-parse', 'HEAD']).trim();
		await expect(
			commitSelection(
				draft,
				{ subject: 'feat: binary failure' },
				{
					journal,
					agent: { agent: 'main' },
					diffRunner: async () => ({ ok: false, stdout: '', stderr: 'simulated native failure', exitCode: 128 }),
				},
			),
		).rejects.toThrow(/simulated native failure/);
		expect(repo.git(['rev-parse', 'HEAD']).trim()).toBe(before);
	});

	it('HEAD 前移且选中改动冲突时拒绝提交并指名冲突路径', async () => {
		repo.write('a.txt', 'one\ntwo\nthree\n');
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'base']);
		const journal = createFixtureJournal(journalDir);
		await recordTextEdit(journal, {
			agent: 'main',
			path: path.join(repo.dir, 'a.txt'),
			before: 'one\ntwo\nthree\n',
			after: 'one\nAGENT\nthree\n',
		});
		repo.write('a.txt', 'one\nAGENT\nthree\n');
		const draft = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
		repo.write('a.txt', 'one\nUSER\nthree\n');
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'user change']);
		const head = repo.git(['rev-parse', 'HEAD']).trim();
		await expect(
			commitSelection(draft, { subject: 'feat: conflict' }, { journal, agent: { agent: 'main' } }),
		).rejects.toThrow(/HEAD moved .*conflicts with a\.txt/);
		expect(repo.git(['rev-parse', 'HEAD']).trim()).toBe(head);
		expect(repo.read('a.txt')).toBe('one\nUSER\nthree\n');
	});

	it('引号/反斜杠/控制字符文件名在非 Windows 平台逐字保留', async () => {
		// info Windows 文件名不允许引号、反斜杠与控制字符，平台相关用例仅在 POSIX 运行
		if (process.platform === 'win32') {
			return;
		}
		const journal = createFixtureJournal(journalDir);
		const names = ['has"quote.txt', 'back\\slash.txt', 'tab\there.txt'];
		for (const name of names) {
			await recordTextEdit(journal, {
				agent: 'main',
				path: path.join(repo.dir, name),
				before: null,
				after: 'quoted\n',
			});
			repo.write(name, 'quoted\n');
		}
		const draft = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
		for (const name of names) {
			draft.take({ path: name });
		}
		await commitSelection(draft, { subject: 'feat: quoted' }, { journal, agent: { agent: 'main' } });
		const listed = repo.git(['-c', 'core.quotepath=false', 'ls-tree', '-r', '--name-only', 'HEAD']).split('\n');
		for (const name of names) {
			expect(listed).toContain(name);
			expect(headBytes(repo, name).toString('utf8')).toBe('quoted\n');
		}
	});
});
