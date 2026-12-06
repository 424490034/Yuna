/**
 * hunk 选择校验测试：合法选择提交、越界/重叠/空选择拒绝、整文件回归。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ChangeOp, Hunk } from '../selectiveAttributionCore';
import { createDraft } from '../selectiveDraftCore';
import { commitSelection } from '../selectiveCommitCore';
import { validateFileHunkSelection } from '../selectiveHunkSelectionCore';
import type { FileChange } from '../selectiveDraft';
import { resetIdeNativesForTests, setIdeNativesModuleForTests } from '../ideNativesVcs';
import { createFakeIdeNativesModule } from './helpers/fakeIdeNatives';
import {
	createFixtureJournal,
	createSelectiveRepo,
	headBytes,
	recordCallWindow,
	recordTextEdit,
	type SelectiveRepo,
} from './helpers/selectiveRepo';

jest.setTimeout(30000);

/** 构造一个变更行 */
function changeOp(id: number, kind: '+' | '-', text: string): ChangeOp {
	return { id, kind, text, by: 'main', over: [], step: 0 };
}

/** 构造一个连续区块 */
function changeHunk(
	ops: ChangeOp[],
	headStart: number,
	headCount: number,
	workStart: number,
	workCount: number,
): Hunk {
	return { ops, headStart, headCount, workStart, workCount };
}

/** 构造一个用于纯函数校验的文本文件 */
function craftFile(input: {
	head: string | null;
	work: string | null;
	hunks: Hunk[];
	selected: number[];
}): FileChange {
	const ops = input.hunks.flatMap((hunk) => hunk.ops);
	return {
		path: 'a.txt',
		head: input.head,
		work: input.work,
		headMode: '100644',
		mode: '100644',
		selected: new Set(input.selected),
		wholeSelected: false,
		editors: ['main'],
		attribution: { ops, hunks: input.hunks, items: [] },
	};
}

describe('hunk 选择校验', () => {
	let repo: SelectiveRepo;
	let journalDir = '';

	beforeEach(async () => {
		setIdeNativesModuleForTests(createFakeIdeNativesModule());
		repo = createSelectiveRepo('selective-hunks-');
		journalDir = await fs.mkdtemp(path.join(os.tmpdir(), 'selective-hunks-journal-'));
		repo.write('a.txt', 'one\ntwo\nthree\nfour\n');
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'base']);
	});

	afterEach(async () => {
		resetIdeNativesForTests();
		repo.cleanup();
		await fs.rm(journalDir, { recursive: true, force: true });
	});

	/** 创建一份编辑第二行并选中的草稿 */
	async function draftWithEdit() {
		const journal = createFixtureJournal(journalDir);
		await recordTextEdit(journal, {
			agent: 'main',
			path: path.join(repo.dir, 'a.txt'),
			before: repo.read('a.txt'),
			after: 'one\nAGENT\nthree\nfour\n',
		});
		repo.write('a.txt', 'one\nAGENT\nthree\nfour\n');
		return { journal, draft: await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' }) };
	}

	it('合法 hunk 选择正常提交', async () => {
		const { journal, draft } = await draftWithEdit();
		const outcome = await commitSelection(
			draft,
			{ subject: 'feat: valid hunk' },
			{ journal, agent: { agent: 'main' } },
		);
		expect(outcome.paths).toEqual(['a.txt']);
		expect(headBytes(repo, 'a.txt').toString('utf8')).toBe('one\nAGENT\nthree\nfour\n');
	});

	it('越界索引在提交前拒绝且 HEAD 不变', async () => {
		const { journal, draft } = await draftWithEdit();
		const file = draft.files.find((entry) => entry.path === 'a.txt');
		if (!file) {
			throw new Error('fixture file missing');
		}
		file.selected.add(999);
		const head = repo.git(['rev-parse', 'HEAD']).trim();
		await expect(
			commitSelection(draft, { subject: 'feat: out of range' }, { journal, agent: { agent: 'main' } }),
		).rejects.toThrow(/out of range/);
		expect(repo.git(['rev-parse', 'HEAD']).trim()).toBe(head);
		expect(repo.git(['log', '-1', '--pretty=%s']).trim()).toBe('base');
	});

	it('负索引在提交前拒绝且 HEAD 不变', async () => {
		const { journal, draft } = await draftWithEdit();
		const file = draft.files.find((entry) => entry.path === 'a.txt');
		if (!file) {
			throw new Error('fixture file missing');
		}
		file.selected.add(-1);
		const head = repo.git(['rev-parse', 'HEAD']).trim();
		await expect(
			commitSelection(draft, { subject: 'feat: negative' }, { journal, agent: { agent: 'main' } }),
		).rejects.toThrow(/out of range/);
		expect(repo.git(['rev-parse', 'HEAD']).trim()).toBe(head);
	});

	it('重叠区块直接拒绝', () => {
		const first = changeOp(0, '-', 'b');
		const second = changeOp(1, '-', 'c');
		const file = craftFile({
			head: 'a\nb\nc\n',
			work: 'a\n',
			hunks: [changeHunk([first], 1, 2, 0, 0), changeHunk([second], 2, 1, 0, 0)],
			selected: [0, 1],
		});
		expect(() => validateFileHunkSelection(file)).toThrow(/overlap/);
	});

	it('区间超出新旧文本边界直接拒绝', () => {
		const op = changeOp(0, '-', 'c');
		const file = craftFile({
			head: 'a\nb\nc\n',
			work: 'a\n',
			hunks: [changeHunk([op], 2, 5, 0, 0)],
			selected: [0],
		});
		expect(() => validateFileHunkSelection(file)).toThrow(/outside/);
	});

	it('空选择在提交前拒绝且 HEAD 不变', async () => {
		const { journal, draft } = await draftWithEdit();
		draft.drop({ path: 'a.txt' });
		const head = repo.git(['rev-parse', 'HEAD']).trim();
		await expect(
			commitSelection(draft, { subject: 'feat: empty' }, { journal, agent: { agent: 'main' } }),
		).rejects.toThrow(/Nothing selected/);
		expect(repo.git(['rev-parse', 'HEAD']).trim()).toBe(head);
	});

	it('整文件变更保持原有整体提交流程', async () => {
		const original = Buffer.from([0x00, 0x01, 0x02, 0x03]);
		repo.write('raw.bin', original);
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'binary base']);
		const journal = createFixtureJournal(journalDir);
		const start = Date.now();
		const next = Buffer.from([0x00, 0x09, 0x08, 0x07]);
		repo.write('raw.bin', next);
		await recordCallWindow(journal, { agent: 'main', start: start - 1000, end: Date.now() + 1000 });
		const draft = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
		draft.take({ path: 'raw.bin' });
		const outcome = await commitSelection(
			draft,
			{ subject: 'feat: whole file' },
			{ journal, agent: { agent: 'main' } },
		);
		expect(outcome.paths).toEqual(['raw.bin']);
		expect(headBytes(repo, 'raw.bin').equals(next)).toBe(true);
	});

	it('非法提交信息在提交前拒绝且 HEAD 不变', async () => {
		const { journal, draft } = await draftWithEdit();
		const head = repo.git(['rev-parse', 'HEAD']).trim();
		await expect(
			commitSelection(draft, { subject: 'wip: nope' }, { journal, agent: { agent: 'main' } }),
		).rejects.toThrow(/Unsupported commit type/);
		expect(repo.git(['rev-parse', 'HEAD']).trim()).toBe(head);
	});
});
