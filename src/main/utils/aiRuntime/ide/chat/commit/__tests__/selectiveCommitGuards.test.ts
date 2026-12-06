/**
 * 提交守卫测试：操作态拦截、index.lock 硬失败、amend 归属校验与他人暂存提示。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createDraft } from '../selectiveDraftCore';
import { commitSelection } from '../selectiveCommitCore';
import { resetIdeNativesForTests, setIdeNativesModuleForTests, type PiVcsOperation } from '../ideNativesVcs';
import { createFakeIdeNativesModule } from './helpers/fakeIdeNatives';
import {
	createFixtureJournal,
	createSelectiveRepo,
	recordTextEdit,
	type SelectiveRepo,
} from './helpers/selectiveRepo';

jest.setTimeout(30000);

/** 用固定操作态替换原生模块 */
function useOperation(operation: PiVcsOperation): void {
	setIdeNativesModuleForTests({
		vcsGitDiscover: () => ({
			operationKind: async () => operation,
			commitReconciled: async () => {
				throw new Error('must not commit');
			},
			diffBlobs: async () => '',
			readTreeKeepingSparse: async () => undefined,
			applyPatch: async () => undefined,
		}),
	});
}

describe('选择性提交守卫', () => {
	let repo: SelectiveRepo;
	let journalDir = '';

	beforeEach(async () => {
		setIdeNativesModuleForTests(createFakeIdeNativesModule());
		repo = createSelectiveRepo('selective-guards-');
		journalDir = await fs.mkdtemp(path.join(os.tmpdir(), 'selective-guards-journal-'));
		repo.write('a.txt', 'one\ntwo\n');
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'base']);
	});

	afterEach(async () => {
		resetIdeNativesForTests();
		repo.cleanup();
		await fs.rm(journalDir, { recursive: true, force: true });
	});

	/** 创建一份选中 a.txt 的草稿 */
	async function draftWithEdit() {
		const journal = createFixtureJournal(journalDir);
		await recordTextEdit(journal, {
			agent: 'main',
			path: path.join(repo.dir, 'a.txt'),
			before: repo.read('a.txt'),
			after: 'one\nAGENT\n',
		});
		repo.write('a.txt', 'one\nAGENT\n');
		return { journal, draft: await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' }) };
	}

	it('merge/rebase 进行中拒绝提交', async () => {
		useOperation('merge');
		const { journal, draft } = await draftWithEdit();
		await expect(
			commitSelection(draft, { subject: 'feat: blocked' }, { journal, agent: { agent: 'main' } }),
		).rejects.toThrow(/merge is in progress/);
	});

	it('未解决冲突单独提示', async () => {
		useOperation('unmerged-index');
		const { journal, draft } = await draftWithEdit();
		await expect(
			commitSelection(draft, { subject: 'feat: blocked' }, { journal, agent: { agent: 'main' } }),
		).rejects.toThrow(/unresolved conflicts/);
	});

	it('index.lock 被占用时硬失败且不发布提交', async () => {
		const lock = path.join(repo.dir, '.git', 'index.lock');
		await fs.writeFile(lock, '', 'utf8');
		const head = repo.git(['rev-parse', 'HEAD']).trim();
		const { journal, draft } = await draftWithEdit();
		await expect(
			commitSelection(draft, { subject: 'feat: locked' }, { journal, agent: { agent: 'main' } }),
		).rejects.toThrow(/共享索引被占用/);
		expect(repo.git(['rev-parse', 'HEAD']).trim()).toBe(head);
		expect(await fs.readFile(lock, 'utf8')).toBe('');
		await fs.rm(lock, { force: true });
	});

	it('本会话提交可 amend，外部提交拒绝 amend', async () => {
		const first = await draftWithEdit();
		const outcome = await commitSelection(
			first.draft,
			{ subject: 'feat: first' },
			{ journal: first.journal, agent: { agent: 'main' } },
		);
		await recordTextEdit(first.journal, {
			agent: 'main',
			path: path.join(repo.dir, 'a.txt'),
			before: repo.read('a.txt'),
			after: 'one\nAMEND\n',
		});
		repo.write('a.txt', 'one\nAMEND\n');
		const next = await createDraft({
			cwd: repo.dir,
			journal: first.journal,
			caller: 'main',
			agents: 'self',
		});
		const amended = await commitSelection(
			next,
			{ subject: 'feat: amended', amend: true },
			{ journal: first.journal, agent: { agent: 'main' } },
		);
		expect(amended.sha).not.toBe(outcome.sha);
		expect(repo.git(['log', '-1', '--pretty=%s']).trim()).toBe('feat: amended');
		expect(repo.git(['rev-list', '--count', 'HEAD']).trim()).toBe('2');

		const externalDir = await fs.mkdtemp(path.join(os.tmpdir(), 'selective-guards-external-'));
		const externalJournal = createFixtureJournal(externalDir);
		try {
			await recordTextEdit(externalJournal, {
				agent: 'main',
				path: path.join(repo.dir, 'a.txt'),
				before: repo.read('a.txt'),
				after: 'one\nEXTERNAL\n',
			});
			repo.write('a.txt', 'one\nEXTERNAL\n');
			const externalDraft = await createDraft({
				cwd: repo.dir,
				journal: externalJournal,
				caller: 'main',
				agents: 'self',
			});
			await expect(
				commitSelection(
					externalDraft,
					{ subject: 'feat: external amend', amend: true },
					{ journal: externalJournal, agent: { agent: 'main' } },
				),
			).rejects.toThrow(/refusing to amend/);
		} finally {
			await fs.rm(externalDir, { recursive: true, force: true });
		}
	});

	it('共享索引已有他人暂存同一路径时保留并产生说明', async () => {
		const { journal, draft } = await draftWithEdit();
		repo.write('a.txt', 'staged\n');
		repo.git(['add', 'a.txt']);
		const outcome = await commitSelection(
			draft,
			{ subject: 'feat: keep staged' },
			{ journal, agent: { agent: 'main' } },
		);
		expect(outcome.indexNotes.join('\n')).toContain('a.txt');
		expect(repo.git(['show', ':a.txt'])).toBe('staged\n');
	});
});
