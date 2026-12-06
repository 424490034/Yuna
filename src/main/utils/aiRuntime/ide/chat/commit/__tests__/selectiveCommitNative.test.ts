/**
 * 真实原生集成：直接加载原生入口完成选择性提交、hooks 改写、他人暂存提示与索引锁失败。
 * 未准备原生包时整组跳过，不注入替身。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { commitSelection } from '../selectiveCommitCore';
import { createDraft } from '../selectiveDraftCore';
import { resetIdeNativesForTests, resolveIdeNativesEntry } from '../ideNativesVcs';
import {
	createFixtureJournal,
	createSelectiveRepo,
	headBytes,
	recordCallWindow,
	recordTextEdit,
	type SelectiveRepo,
} from './helpers/selectiveRepo';

jest.setTimeout(60000);

/** 原生入口是否已准备 */
const nativeEntry = resolveIdeNativesEntry();
// info 默认跳过：Jest ESM VM 不能可靠加载真实原生插件，由 YUNA_IDE_NATIVES_E2E=1 显式开启
const describeNative = nativeEntry && process.env.YUNA_IDE_NATIVES_E2E === '1' ? describe : describe.skip;

if (!nativeEntry) {
	console.warn(
		'真实原生集成用例已跳过：请运行 node scripts/bundle-ide-tool.mjs，或设置 YUNA_IDE_NATIVES_ROOT 指向包含 @yuna-platform/ide-natives 的 node_modules。',
	);
}

describeNative('真实原生选择性提交', () => {
	let repo: SelectiveRepo;
	let journalDir = '';

	beforeAll(async () => {
		resetIdeNativesForTests();
		if (!process.env.YUNA_IDE_NATIVES_DIR) {
			process.env.YUNA_IDE_NATIVES_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'ide-natives-runtime-'));
		}
	});

	beforeEach(async () => {
		repo = createSelectiveRepo('selective-native-');
		journalDir = await fs.mkdtemp(path.join(os.tmpdir(), 'selective-native-journal-'));
	});

	afterEach(async () => {
		repo.cleanup();
		await fs.rm(journalDir, { recursive: true, force: true });
	});

	/** 记录覆盖当前时间的 shell 调用窗口 */
	async function recordWindow(journal: ReturnType<typeof createFixtureJournal>): Promise<void> {
		const start = Date.now();
		await recordCallWindow(journal, { agent: 'main', start: start - 1000, end: Date.now() + 1000 });
	}

	it('提交文本与二进制整体文件，共享索引无反向暂存', async () => {
		repo.write('a.txt', 'one\ntwo\n');
		repo.write('b.bin', Buffer.from([0, 1, 2, 3]));
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'base']);
		const journal = createFixtureJournal(journalDir);
		await recordTextEdit(journal, {
			agent: 'main',
			path: path.join(repo.dir, 'a.txt'),
			before: 'one\ntwo\n',
			after: 'one\nAGENT\n',
		});
		repo.write('a.txt', 'one\nAGENT\n');
		const binary = Buffer.from([0, 9, 8, 7]);
		repo.write('b.bin', binary);
		await recordWindow(journal);
		const draft = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
		draft.take({ path: 'a.txt' });
		draft.take({ path: 'b.bin' });
		const outcome = await commitSelection(
			draft,
			{ subject: 'feat: native' },
			{ journal, agent: { agent: 'main' } },
		);
		expect(headBytes(repo, 'a.txt').toString('utf8')).toBe('one\nAGENT\n');
		expect(headBytes(repo, 'b.bin').equals(binary)).toBe(true);
		expect(outcome.indexNotes).toEqual([]);
		expect(repo.git(['status', '--porcelain']).trim()).toBe('');
	});

	it('pre-commit 改写索引进入提交并回灌共享索引', async () => {
		repo.write('a.txt', 'one\ntwo\n');
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'base']);
		const hook = path.join(repo.dir, '.git', 'hooks', 'pre-commit');
		await fs.writeFile(
			hook,
			[
				'#!/bin/sh',
				"blob=$(printf 'hook\\n' | git hash-object -w --stdin)",
				'git update-index --add --cacheinfo 100644,$blob,hook.txt',
				'',
			].join('\n'),
			'utf8',
		);
		await fs.chmod(hook, 0o755);
		const journal = createFixtureJournal(journalDir);
		await recordTextEdit(journal, {
			agent: 'main',
			path: path.join(repo.dir, 'a.txt'),
			before: 'one\ntwo\n',
			after: 'one\nAGENT\n',
		});
		repo.write('a.txt', 'one\nAGENT\n');
		const draft = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
		await commitSelection(draft, { subject: 'feat: hook' }, { journal, agent: { agent: 'main' } });
		expect(headBytes(repo, 'hook.txt').toString('utf8')).toBe('hook\n');
		expect(repo.git(['show', ':hook.txt'])).toBe('hook\n');
	});

	it('共享索引已有他人暂存同一路径时保留并产生说明', async () => {
		repo.write('a.txt', 'one\ntwo\n');
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'base']);
		const journal = createFixtureJournal(journalDir);
		await recordTextEdit(journal, {
			agent: 'main',
			path: path.join(repo.dir, 'a.txt'),
			before: 'one\ntwo\n',
			after: 'one\nAGENT\n',
		});
		repo.write('a.txt', 'one\nAGENT\n');
		const draft = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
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

	it('index.lock 被占用时失败且 HEAD 不变', async () => {
		repo.write('a.txt', 'one\ntwo\n');
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'base']);
		const journal = createFixtureJournal(journalDir);
		await recordTextEdit(journal, {
			agent: 'main',
			path: path.join(repo.dir, 'a.txt'),
			before: 'one\ntwo\n',
			after: 'one\nAGENT\n',
		});
		repo.write('a.txt', 'one\nAGENT\n');
		const draft = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
		const lock = path.join(repo.dir, '.git', 'index.lock');
		await fs.writeFile(lock, '', 'utf8');
		const head = repo.git(['rev-parse', 'HEAD']).trim();
		try {
			await expect(
				commitSelection(draft, { subject: 'feat: locked' }, { journal, agent: { agent: 'main' } }),
			).rejects.toThrow(/共享索引被占用|index\.lock/);
			expect(repo.git(['rev-parse', 'HEAD']).trim()).toBe(head);
		} finally {
			await fs.rm(lock, { force: true });
		}
	});
});
