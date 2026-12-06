/**
 * CM1 选择性提交端到端测试：混合工作区只提交目标代理改动，用户与其他代理改动保留。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createDraft } from '../selectiveDraftCore';
import { commitSelection } from '../selectiveCommitCore';
import { resetIdeNativesForTests, setIdeNativesModuleForTests } from '../ideNativesVcs';
import { createFakeIdeNativesModule } from './helpers/fakeIdeNatives';
import {
	createFixtureJournal,
	createSelectiveRepo,
	headBytes,
	recordTextEdit,
	type SelectiveRepo,
} from './helpers/selectiveRepo';

jest.setTimeout(30000);

describe('CM1 选择性提交', () => {
	let repo: SelectiveRepo;
	let journalDir = '';

	beforeEach(async () => {
		setIdeNativesModuleForTests(createFakeIdeNativesModule());
		repo = createSelectiveRepo();
		journalDir = await fs.mkdtemp(path.join(os.tmpdir(), 'selective-journal-'));
		repo.write('a.txt', 'one\ntwo\nthree\nfour\n');
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'base']);
	});

	afterEach(async () => {
		resetIdeNativesForTests();
		repo.cleanup();
		await fs.rm(journalDir, { recursive: true, force: true });
	});

	it('只提交目标代理的改动，用户与其他代理改动保留', async () => {
		const journal = createFixtureJournal(journalDir);
		const file = path.join(repo.dir, 'a.txt');
		// info 目标代理把第二行改成 AGENT
		await recordTextEdit(journal, {
			agent: 'main',
			path: file,
			before: repo.read('a.txt'),
			after: 'one\nAGENT\nthree\nfour\n',
		});
		repo.write('a.txt', 'one\nAGENT\nthree\nfour\n');
		// info 用户未记录的改动：第四行改成 USER
		repo.write('a.txt', 'one\nAGENT\nthree\nUSER\n');
		// info 另一个代理新增文件，不在目标范围内
		await recordTextEdit(journal, {
			agent: 'ta-2',
			parent: 'main',
			path: path.join(repo.dir, 'b.txt'),
			before: null,
			after: 'other\n',
		});
		repo.write('b.txt', 'other\n');

		const draft = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
		expect(draft.paths).toEqual(expect.arrayContaining(['a.txt', 'b.txt']));

		const outcome = await commitSelection(
			draft,
			{ subject: 'feat: agent only' },
			{ journal, agent: { agent: 'main' } },
		);

		expect(outcome.paths).toEqual(['a.txt']);
		expect(headBytes(repo, 'a.txt').toString('utf8')).toBe('one\nAGENT\nthree\nfour\n');
		expect(headBytes(repo, 'b.txt')).toHaveLength(0);
		// info 用户改动仍在工作区，另一个代理的新文件仍未提交
		expect(repo.read('a.txt')).toBe('one\nAGENT\nthree\nUSER\n');
		expect(repo.status()).toContain('a.txt');
		expect(repo.status()).toContain('b.txt');
		// info 提交记录回写日志，供下一次草稿判断已提交内容
		const records = await journal.read();
		expect(records.some((record) => record.type === 'commit' && record.sha === outcome.sha)).toBe(true);
	});

	it('代理与用户在同一行冲突时不自动提交，返回可解释的复核项', async () => {
		const journal = createFixtureJournal(journalDir);
		const file = path.join(repo.dir, 'a.txt');
		// info 代理先改第二行
		await recordTextEdit(journal, {
			agent: 'main',
			path: file,
			before: repo.read('a.txt'),
			after: 'one\nAGENT\nthree\nfour\n',
		});
		// info 用户随后把代理插入的行改成 USER
		repo.write('a.txt', 'one\nUSER\nthree\nfour\n');
		const draft = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
		expect(draft.selection()).toEqual([]);
		expect(draft.summary()).toContain('review');
		await expect(
			commitSelection(draft, { subject: 'feat: conflict' }, { journal, agent: { agent: 'main' } }),
		).rejects.toThrow(/Nothing selected/);
	});
});
