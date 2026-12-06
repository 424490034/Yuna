/**
 * 选择性提交 RPC 处理器测试：从编辑日志到真实 git 提交的端到端链路。
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { gitOpsSelectiveHandlers } from '../gitOpsSelective';
import { resetIdeNativesForTests, setIdeNativesModuleForTests } from '../../../../aiRuntime/ide/chat/commit/ideNativesVcs';
import { createFakeIdeNativesModule } from '../../../../aiRuntime/ide/chat/commit/__tests__/helpers/fakeIdeNatives';
import { journalDirForThread, journalForThread } from '../../../../aiRuntime/ide/chat/commit/changeJournalService';
import {
	createSelectiveRepo,
	recordTextEdit,
	type SelectiveRepo,
} from '../../../../aiRuntime/ide/chat/commit/__tests__/helpers/selectiveRepo';

jest.setTimeout(30000);

describe('git:commitSelective', () => {
	let repo: SelectiveRepo;
	let threadId = '';

	beforeEach(() => {
		setIdeNativesModuleForTests(createFakeIdeNativesModule());
		repo = createSelectiveRepo('selective-rpc-');
		threadId = `rpc-${Date.now()}-${Math.random().toString(36).slice(2)}`;
		repo.write('a.txt', 'one\ntwo\n');
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'base']);
	});

	afterEach(async () => {
		resetIdeNativesForTests();
		repo.cleanup();
		await fs.rm(journalDirForThread(threadId), { recursive: true, force: true });
	});

	it('按 threadId 读取日志并只提交目标代理改动', async () => {
		const journal = journalForThread(threadId);
		await recordTextEdit(journal, {
			agent: 'main',
			path: path.join(repo.dir, 'a.txt'),
			before: repo.read('a.txt'),
			after: 'one\nAGENT\n',
		});
		repo.write('a.txt', 'one\nAGENT\n');
		repo.write('user.txt', 'user\n');

		const resp = await gitOpsSelectiveHandlers['git:commitSelective'](
			{ cwd: repo.dir, topLevel: repo.dir, rootKey: 'main' },
			[{ threadId, agentId: 'main', subject: 'feat: rpc selective' }],
		);
		expect(resp).toMatchObject({ ok: true, mode: 'commit', paths: ['a.txt'] });
		expect(repo.git(['log', '-1', '--pretty=%s']).trim()).toBe('feat: rpc selective');
		expect(repo.git(['show', 'HEAD:a.txt']).trim()).toBe('one\nAGENT');
		expect(repo.status()).toContain('user.txt');
	});

	it('draft 模式返回预选摘要且不产生提交', async () => {
		const journal = journalForThread(threadId);
		await recordTextEdit(journal, {
			agent: 'main',
			path: path.join(repo.dir, 'a.txt'),
			before: repo.read('a.txt'),
			after: 'one\nAGENT\n',
		});
		repo.write('a.txt', 'one\nAGENT\n');
		const before = repo.git(['rev-parse', 'HEAD']).trim();

		const resp = await gitOpsSelectiveHandlers['git:commitSelective'](
			{ cwd: repo.dir, topLevel: repo.dir, rootKey: 'main' },
			[{ threadId, agentId: 'main', mode: 'draft' }],
		);
		expect(resp).toMatchObject({ ok: true, mode: 'draft', selected: ['a.txt'] });
		expect(resp.summary).toContain('Selected:');
		expect(repo.git(['rev-parse', 'HEAD']).trim()).toBe(before);
	});

	it('preview 模式返回选中内容补丁且不产生提交', async () => {
		const journal = journalForThread(threadId);
		await recordTextEdit(journal, {
			agent: 'main',
			path: path.join(repo.dir, 'a.txt'),
			before: repo.read('a.txt'),
			after: 'one\nAGENT\n',
		});
		repo.write('a.txt', 'one\nAGENT\n');
		const before = repo.git(['rev-parse', 'HEAD']).trim();

		const resp = await gitOpsSelectiveHandlers['git:commitSelective'](
			{ cwd: repo.dir, topLevel: repo.dir, rootKey: 'main' },
			[{ threadId, agentId: 'main', mode: 'preview' }],
		);
		expect(resp).toMatchObject({ ok: true, mode: 'preview', selected: ['a.txt'] });
		expect(resp.diff).toContain('-two');
		expect(resp.diff).toContain('+AGENT');
		expect(repo.git(['rev-parse', 'HEAD']).trim()).toBe(before);
	});

	it('only 收敛路径、drop 移除选择后只提交保留内容', async () => {
		const journal = journalForThread(threadId);
		await recordTextEdit(journal, {
			agent: 'main',
			path: path.join(repo.dir, 'a.txt'),
			before: repo.read('a.txt'),
			after: 'one\nAGENT\n',
		});
		repo.write('a.txt', 'one\nAGENT\n');
		await recordTextEdit(journal, {
			agent: 'main',
			path: path.join(repo.dir, 'b.txt'),
			before: null,
			after: 'b agent\n',
		});
		repo.write('b.txt', 'b agent\n');

		const resp = await gitOpsSelectiveHandlers['git:commitSelective'](
			{ cwd: repo.dir, topLevel: repo.dir, rootKey: 'main' },
			[{ threadId, agentId: 'main', subject: 'feat: only a', only: ['a.txt'], drop: ['b.txt'] }],
		);
		expect(resp).toMatchObject({ ok: true, mode: 'commit', paths: ['a.txt'] });
		expect(repo.git(['show', 'HEAD:a.txt']).trim()).toBe('one\nAGENT');
		expect(repo.git(['status', '--porcelain'])).toContain('b.txt');
	});
});
