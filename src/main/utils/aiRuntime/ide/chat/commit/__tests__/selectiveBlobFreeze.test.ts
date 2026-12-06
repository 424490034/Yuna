/**
 * 草稿期整体文件冻结测试：二进制、非 UTF-8、大文件、clean filter、新增文件、
 * 审阅后继续改文件与 HEAD 移动冲突。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MAX_DRAFT_FREEZE_BYTES, MAX_TEXT_BYTES } from '../selectiveBlobCore';
import { commitSelection } from '../selectiveCommitCore';
import { createDraft } from '../selectiveDraftCore';
import { resetIdeNativesForTests, setIdeNativesModuleForTests } from '../ideNativesVcs';
import { createFakeIdeNativesModule } from './helpers/fakeIdeNatives';
import {
	createFixtureJournal,
	createSelectiveRepo,
	headBytes,
	recordCallWindow,
	type SelectiveRepo,
} from './helpers/selectiveRepo';

jest.setTimeout(60000);

describe('草稿期整体文件冻结', () => {
	let repo: SelectiveRepo;
	let journalDir = '';

	beforeEach(async () => {
		setIdeNativesModuleForTests(createFakeIdeNativesModule());
		repo = createSelectiveRepo('selective-freeze-');
		journalDir = await fs.mkdtemp(path.join(os.tmpdir(), 'selective-freeze-journal-'));
	});

	afterEach(async () => {
		resetIdeNativesForTests();
		repo.cleanup();
		await fs.rm(journalDir, { recursive: true, force: true });
	});

	/** 记录一次覆盖当前时间的 shell 调用窗口 */
	async function recordWindow(journal: ReturnType<typeof createFixtureJournal>): Promise<void> {
		const start = Date.now();
		await recordCallWindow(journal, { agent: 'main', start: start - 1000, end: Date.now() + 1000 });
	}

	it('二进制整体文件提交冻结字节', async () => {
		const original = Buffer.from([0, 1, 2, 3]);
		const draftBytes = Buffer.from([0, 9, 8, 7]);
		repo.write('b.bin', original);
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'base']);
		const journal = createFixtureJournal(journalDir);
		repo.write('b.bin', draftBytes);
		await recordWindow(journal);

		const draft = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
		draft.take({ path: 'b.bin' });
		await commitSelection(draft, { subject: 'feat: binary' }, { journal, agent: { agent: 'main' } });
		expect(headBytes(repo, 'b.bin').equals(draftBytes)).toBe(true);
	});

	it('非 UTF-8 内容按整体文件冻结', async () => {
		const original = Buffer.from([0xff, 0xfe, 0x41]);
		const draftBytes = Buffer.from([0xff, 0xfe, 0x42]);
		repo.write('raw.bin', original);
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'base']);
		const journal = createFixtureJournal(journalDir);
		repo.write('raw.bin', draftBytes);
		await recordWindow(journal);

		const draft = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
		draft.take({ path: 'raw.bin' });
		await commitSelection(draft, { subject: 'feat: non-utf8' }, { journal, agent: { agent: 'main' } });
		expect(headBytes(repo, 'raw.bin').equals(draftBytes)).toBe(true);
	});

	it('超过 4MB 的文件整体冻结并提交', async () => {
		const original = Buffer.from('small\n', 'utf8');
		const draftBytes = Buffer.alloc(MAX_TEXT_BYTES + 1024, 0x61);
		repo.write('large.txt', original);
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'base']);
		const journal = createFixtureJournal(journalDir);
		repo.write('large.txt', draftBytes);
		await recordWindow(journal);

		const draft = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
		draft.take({ path: 'large.txt' });
		await commitSelection(draft, { subject: 'feat: large' }, { journal, agent: { agent: 'main' } });
		expect(headBytes(repo, 'large.txt').equals(draftBytes)).toBe(true);
	});

	it('HEAD 超过 4MB 时读取封顶且仍能冻结整体文件', async () => {
		const original = Buffer.alloc(MAX_TEXT_BYTES + 1024, 0x61);
		const draftBytes = Buffer.from([0, 7, 7]);
		repo.write('head-large.txt', original);
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'base']);
		const journal = createFixtureJournal(journalDir);
		repo.write('head-large.txt', draftBytes);
		await recordWindow(journal);

		const draft = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
		draft.take({ path: 'head-large.txt' });
		await commitSelection(draft, { subject: 'feat: head large' }, { journal, agent: { agent: 'main' } });
		expect(headBytes(repo, 'head-large.txt').equals(draftBytes)).toBe(true);
	});

	it('clean filter 语义在冻结时生效', async () => {
		const node = process.execPath.replace(/\\/g, '/');
		const clean = `"${node}" -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>process.stdout.write(Buffer.from(d).toString('latin1').replace(/[a-z]/g,c=>c.toUpperCase())))"`;
		repo.git(['config', 'filter.case.clean', clean]);
		repo.write('.gitattributes', '*.bin filter=case\n');
		const original = Buffer.from([0, 0x61, 0x62]);
		const draftBytes = Buffer.from([0, 0x63, 0x64]);
		repo.write('filtered.bin', original);
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'base']);
		expect(headBytes(repo, 'filtered.bin').equals(Buffer.from([0, 0x41, 0x42]))).toBe(true);
		const journal = createFixtureJournal(journalDir);
		repo.write('filtered.bin', draftBytes);
		await recordWindow(journal);

		const draft = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
		draft.take({ path: 'filtered.bin' });
		await commitSelection(draft, { subject: 'feat: filtered' }, { journal, agent: { agent: 'main' } });
		expect(headBytes(repo, 'filtered.bin').equals(Buffer.from([0, 0x43, 0x44]))).toBe(true);
	});

	it('新增整体文件冻结后提交，不依赖之后的工作区内容', async () => {
		const journal = createFixtureJournal(journalDir);
		const draftBytes = Buffer.from([0, 5, 6, 7]);
		const laterBytes = Buffer.from([0, 1, 1, 1]);
		repo.write('added.bin', draftBytes);
		await recordWindow(journal);

		const draft = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
		draft.take({ path: 'added.bin' });
		repo.write('added.bin', laterBytes);
		await commitSelection(draft, { subject: 'feat: added' }, { journal, agent: { agent: 'main' } });
		expect(headBytes(repo, 'added.bin').equals(draftBytes)).toBe(true);
	});

	it('草稿审阅后继续改文件不会混入提交', async () => {
		repo.write('review.bin', Buffer.from([0, 1]));
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'base']);
		const journal = createFixtureJournal(journalDir);
		const draftBytes = Buffer.from([0, 2, 3]);
		repo.write('review.bin', draftBytes);
		await recordWindow(journal);

		const draft = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
		draft.take({ path: 'review.bin' });
		repo.write('review.bin', Buffer.from([0, 9, 9]));
		await commitSelection(draft, { subject: 'feat: reviewed' }, { journal, agent: { agent: 'main' } });
		expect(headBytes(repo, 'review.bin').equals(draftBytes)).toBe(true);
	});

	it('HEAD 被同路径新提交改写时拒绝提交', async () => {
		repo.write('move.bin', Buffer.from([0, 1]));
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'base']);
		const journal = createFixtureJournal(journalDir);
		repo.write('move.bin', Buffer.from([0, 2]));
		await recordWindow(journal);

		const draft = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
		draft.take({ path: 'move.bin' });
		repo.write('move.bin', Buffer.from([0, 3]));
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'user change']);
		const head = repo.git(['rev-parse', 'HEAD']).trim();
		await expect(
			commitSelection(draft, { subject: 'feat: conflict' }, { journal, agent: { agent: 'main' } }),
		).rejects.toThrow(/HEAD moved .*move\.bin/);
		expect(repo.git(['rev-parse', 'HEAD']).trim()).toBe(head);
	});

	it('冻结总量超过 8MiB 时拒绝并要求重建草稿', async () => {
		const journal = createFixtureJournal(journalDir);
		repo.write('huge.bin', Buffer.alloc(MAX_DRAFT_FREEZE_BYTES + 1, 0x61));
		await expect(
			createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' }),
		).rejects.toThrow(/8 MiB.*huge\.bin.*re-review/);
	});
});
