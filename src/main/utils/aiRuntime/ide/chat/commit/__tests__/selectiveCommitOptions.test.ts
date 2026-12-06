/**
 * CM2 提交选项测试：hooks 可控绕过、外部仓库可选、提交后草稿保留剩余内容。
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
	recordTextEdit,
	type SelectiveRepo,
} from './helpers/selectiveRepo';

jest.setTimeout(30000);

describe('CM2 提交选项', () => {
	let repo: SelectiveRepo;
	let journalDir = '';

	beforeEach(async () => {
		setIdeNativesModuleForTests(createFakeIdeNativesModule());
		repo = createSelectiveRepo('selective-options-');
		journalDir = await fs.mkdtemp(path.join(os.tmpdir(), 'selective-options-journal-'));
		repo.write('a.txt', 'one\ntwo\n');
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'base']);
	});

	afterEach(async () => {
		resetIdeNativesForTests();
		repo.cleanup();
		await fs.rm(journalDir, { recursive: true, force: true });
	});

	it('默认执行提交钩子，noVerify 时受控跳过', async () => {
		const hooks = path.join(repo.dir, '.git', 'hooks');
		const hook = path.join(hooks, 'pre-commit');
		await fs.writeFile(hook, '#!/bin/sh\nexit 1\n', 'utf8');
		await fs.chmod(hook, 0o755);

		const journal = createFixtureJournal(journalDir);
		const file = path.join(repo.dir, 'a.txt');
		await recordTextEdit(journal, {
			agent: 'main',
			path: file,
			before: repo.read('a.txt'),
			after: 'one\nAGENT\n',
		});
		repo.write('a.txt', 'one\nAGENT\n');

		const blocked = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
		await expect(
			commitSelection(blocked, { subject: 'feat: hooks' }, { journal, agent: { agent: 'main' } }),
		).rejects.toThrow(/pre-commit|hook/i);
		expect(repo.git(['rev-parse', '--short', 'HEAD']).trim()).toBeTruthy();
		expect(repo.git(['log', '-1', '--pretty=%s']).trim()).toBe('base');

		const bypass = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
		const outcome = await commitSelection(
			bypass,
			{ subject: 'feat: hooks skipped', noVerify: true },
			{ journal, agent: { agent: 'main' } },
		);
		expect(outcome.sha).toBeTruthy();
		expect(repo.git(['log', '-1', '--pretty=%s']).trim()).toBe('feat: hooks skipped');
	});

	it('提交后草稿保留未选改动并重新预选，已提交内容不重放', async () => {
		const journal = createFixtureJournal(journalDir);
		const a = path.join(repo.dir, 'a.txt');
		await recordTextEdit(journal, {
			agent: 'main',
			path: a,
			before: repo.read('a.txt'),
			after: 'one\nAGENT\n',
		});
		repo.write('a.txt', 'one\nAGENT\n');
		await recordTextEdit(journal, {
			agent: 'main',
			path: path.join(repo.dir, 'b.txt'),
			before: null,
			after: 'agent-new\n',
		});
		repo.write('b.txt', 'agent-new\n');

		const draft = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
		draft.drop({ path: 'b.txt' });
		const outcome = await commitSelection(
			draft,
			{ subject: 'feat: first only' },
			{ journal, agent: { agent: 'main' } },
		);
		expect(outcome.paths).toEqual(['a.txt']);

		const remaining = outcome.remainingDraft;
		expect(remaining.paths).toEqual(['b.txt']);
		expect(remaining.selection().map((change) => change.path)).toEqual(['b.txt']);
	});

	it('外部仓库路径可直接作为提交目标', async () => {
		const external = createSelectiveRepo('selective-external-');
		try {
			external.write('x.txt', 'left\nright\n');
			external.git(['add', '-A']);
			external.git(['commit', '-m', 'external base']);
			const journal = createFixtureJournal(journalDir);
			await recordTextEdit(journal, {
				agent: 'main',
				path: path.join(external.dir, 'x.txt'),
				before: 'left\nright\n',
				after: 'left\nRIGHT\n',
			});
			external.write('x.txt', 'left\nRIGHT\n');

			const draft = await createDraft({
				cwd: external.dir,
				journal,
				caller: 'main',
				agents: 'self',
			});
			const outcome = await commitSelection(
				draft,
				{ subject: 'feat: external repo' },
				{ journal, agent: { agent: 'main' } },
			);
			expect(outcome.parent).toBeTruthy();
			expect(external.git(['log', '-1', '--pretty=%s']).trim()).toBe('feat: external repo');
			expect(external.git(['show', 'HEAD:x.txt']).trim()).toBe('left\nRIGHT');
		} finally {
			external.cleanup();
		}
	});
});
