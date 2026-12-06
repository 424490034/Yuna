/**
 * CM5 选择性提交端到端验收：真实 RPC -> 草稿 -> 私有索引 -> 提交 -> 共享索引。
 *
 * 覆盖多代理与用户混合改动、二进制、首次提交、hooks 与 Unicode 文件名。
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { gitOpsSelectiveHandlers } from '../gitOpsSelective';
import { resetIdeNativesForTests, setIdeNativesModuleForTests } from '../../../../aiRuntime/ide/chat/commit/ideNativesVcs';
import { createFakeIdeNativesModule } from '../../../../aiRuntime/ide/chat/commit/__tests__/helpers/fakeIdeNatives';
import { journalDirForThread, journalForThread } from '../../../../aiRuntime/ide/chat/commit/changeJournalService';
import {
	createSelectiveRepo,
	headBytes,
	recordTextEdit,
	type SelectiveRepo,
} from '../../../../aiRuntime/ide/chat/commit/__tests__/helpers/selectiveRepo';

jest.setTimeout(60000);

/** 调用选择性提交 RPC */
async function callSelective(
	repo: SelectiveRepo,
	options: Record<string, unknown>,
): Promise<{ ok: boolean; error?: string; message?: string; [key: string]: unknown }> {
	return gitOpsSelectiveHandlers['git:commitSelective'](
		{ cwd: repo.dir, topLevel: repo.dir, rootKey: 'main' },
		[options],
	);
}

describe('CM5 选择性提交端到端', () => {
	let repo: SelectiveRepo;
	let threadId = '';

	beforeEach(() => {
		setIdeNativesModuleForTests(createFakeIdeNativesModule());
		repo = createSelectiveRepo('selective-e2e-');
		threadId = `e2e-${Date.now()}-${Math.random().toString(36).slice(2)}`;
	});

	afterEach(async () => {
		resetIdeNativesForTests();
		repo.cleanup();
		await fs.rm(journalDirForThread(threadId), { recursive: true, force: true });
	});

	it('多代理与用户混合改动只提交范围内代理的内容', async () => {
		repo.write('a.txt', 'one\ntwo\nthree\nfour\n');
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'base']);
		const journal = journalForThread(threadId);
		await recordTextEdit(journal, {
			agent: 'main',
			path: path.join(repo.dir, 'a.txt'),
			before: 'one\ntwo\nthree\nfour\n',
			after: 'one\nAGENT\nthree\nfour\n',
		});
		repo.write('a.txt', 'one\nAGENT\nthree\nfour\n');
		await recordTextEdit(journal, {
			agent: 'ta-2',
			parent: 'main',
			path: path.join(repo.dir, 'b.txt'),
			before: null,
			after: 'child\n',
		});
		repo.write('b.txt', 'child\n');
		repo.write('a.txt', 'one\nAGENT\nthree\nUSER\n');
		repo.write('user.txt', 'user\n');

		const resp = await callSelective(repo, {
			threadId,
			agentId: 'main',
			agents: '*',
			subject: 'feat: agents only',
		});
		expect(resp).toMatchObject({ ok: true, mode: 'commit', paths: ['a.txt', 'b.txt'] });
		expect(repo.git(['show', 'HEAD:a.txt']).trim()).toBe('one\nAGENT\nthree\nfour');
		expect(repo.git(['show', 'HEAD:b.txt']).trim()).toBe('child');
		expect(repo.read('a.txt')).toBe('one\nAGENT\nthree\nUSER\n');
		expect(repo.read('user.txt')).toBe('user\n');
		expect(repo.status()).toContain('user.txt');
		expect(resp.remaining).toEqual(expect.arrayContaining(['a.txt', 'user.txt']));
		expect(resp.remaining).not.toContain('b.txt');
		expect(resp.remainingSelection).toEqual([]);
	});

	it('首次提交可通过 take 选择二进制并只包含选定内容', async () => {
		const logo = Buffer.from([0, 1, 2, 0, 255]);
		repo.write('logo.bin', logo);
		const journal = journalForThread(threadId);
		await recordTextEdit(journal, {
			agent: 'main',
			path: path.join(repo.dir, 'first.txt'),
			before: null,
			after: 'first\n',
		});
		repo.write('first.txt', 'first\n');
		repo.write('user.txt', 'user\n');

		const resp = await callSelective(repo, {
			threadId,
			agentId: 'main',
			subject: 'feat: first commit',
			take: ['logo.bin'],
		});
		expect(resp).toMatchObject({ ok: true, mode: 'commit', parent: null, paths: ['first.txt', 'logo.bin'] });
		expect(repo.git(['show', 'HEAD:first.txt']).trim()).toBe('first');
		expect(headBytes(repo, 'logo.bin').equals(logo)).toBe(true);
		expect(repo.git(['show', '--name-only', '--format=', 'HEAD']).split('\n').filter(Boolean)).toEqual([
			'first.txt',
			'logo.bin',
		]);
		expect(repo.status()).toContain('user.txt');
	});

	it('默认执行 hooks，noVerify 时受控跳过', async () => {
		repo.write('a.txt', 'one\n');
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'base']);
		const hook = path.join(repo.dir, '.git', 'hooks', 'pre-commit');
		await fs.writeFile(hook, '#!/bin/sh\necho ran > hook-ran.txt\nexit 1\n', 'utf8');
		await fs.chmod(hook, 0o755);
		const journal = journalForThread(threadId);
		await recordTextEdit(journal, {
			agent: 'main',
			path: path.join(repo.dir, 'a.txt'),
			before: 'one\n',
			after: 'one\nAGENT\n',
		});
		repo.write('a.txt', 'one\nAGENT\n');

		const blocked = await callSelective(repo, { threadId, agentId: 'main', subject: 'feat: hook blocked' });
		expect(blocked).toMatchObject({ ok: false, error: 'selective-commit-failed' });
		expect(blocked.message).toMatch(/pre-commit|hook/i);
		expect(repo.git(['log', '-1', '--pretty=%s']).trim()).toBe('base');
		await fs.rm(path.join(repo.dir, 'hook-ran.txt'), { force: true });

		const bypass = await callSelective(repo, {
			threadId,
			agentId: 'main',
			subject: 'feat: hook skipped',
			noVerify: true,
		});
		expect(bypass).toMatchObject({ ok: true, mode: 'commit' });
		expect(repo.git(['log', '-1', '--pretty=%s']).trim()).toBe('feat: hook skipped');
		const marker = await fs
			.stat(path.join(repo.dir, 'hook-ran.txt'))
			.then(() => true)
			.catch(() => false);
		expect(marker).toBe(false);
	});

	it('Unicode 文件名经 RPC 提交后保持逐字一致', async () => {
		repo.write('base.txt', 'base\n');
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'base']);
		const journal = journalForThread(threadId);
		const names = ['中文😀.txt', 'cafe\u0301.txt'];
		for (const name of names) {
			await recordTextEdit(journal, {
				agent: 'main',
				path: path.join(repo.dir, name),
				before: null,
				after: `${name}\n`,
			});
			repo.write(name, `${name}\n`);
		}
		const resp = await callSelective(repo, { threadId, agentId: 'main', subject: 'feat: unicode rpc' });
		expect(resp).toMatchObject({ ok: true, mode: 'commit', paths: names });
		const listed = repo.git(['-c', 'core.quotepath=false', 'ls-tree', '-r', '--name-only', 'HEAD']).split('\n');
		for (const name of names) {
			expect(listed).toContain(name);
			expect(repo.git(['-c', 'core.quotepath=false', 'show', `HEAD:${name}`]).trim()).toBe(name);
		}
	});
});
