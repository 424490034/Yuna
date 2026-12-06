/**
 * CM3 提交保真测试：BOM、非 UTF-8、symlink/mode 与首次提交。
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
	headTreeEntry,
	recordCallWindow,
	recordTextEdit,
	type SelectiveRepo,
} from './helpers/selectiveRepo';

jest.setTimeout(30000);

/** 当前系统是否允许创建符号链接（Windows 需要开发者模式或管理员） */
async function canCreateSymlink(dir: string): Promise<boolean> {
	try {
		const link = path.join(dir, '.symlink-probe');
		await fs.symlink('target', link);
		await fs.rm(link, { force: true });
		return true;
	} catch {
		return false;
	}
}

describe('CM3 提交保真', () => {
	let repo: SelectiveRepo;
	let journalDir = '';

	beforeEach(async () => {
		setIdeNativesModuleForTests(createFakeIdeNativesModule());
		repo = createSelectiveRepo('selective-fidelity-');
		journalDir = await fs.mkdtemp(path.join(os.tmpdir(), 'selective-fidelity-journal-'));
	});

	afterEach(async () => {
		resetIdeNativesForTests();
		repo.cleanup();
		await fs.rm(journalDir, { recursive: true, force: true });
	});

	it('BOM 不当作内容丢失，提交后的 blob 仍以 BOM 开头', async () => {
		const bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('alpha\nbeta\n', 'utf8')]);
		repo.write('bom.txt', bom);
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'base']);
		const journal = createFixtureJournal(journalDir);
		const file = path.join(repo.dir, 'bom.txt');
		await recordTextEdit(journal, {
			agent: 'main',
			path: file,
			before: '\uFEFFalpha\nbeta\n',
			after: '\uFEFFalpha\nBETA\n',
		});
		repo.write('bom.txt', '\uFEFFalpha\nBETA\n');

		const draft = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
		await commitSelection(draft, { subject: 'feat: bom' }, { journal, agent: { agent: 'main' } });
		const committed = headBytes(repo, 'bom.txt');
		expect([...committed.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
		expect(committed.subarray(3).toString('utf8')).toBe('alpha\nBETA\n');
	});

	it('非 UTF-8 文件按二进制整体提交且字节不变', async () => {
		const original = Buffer.from([0xff, 0xfe, 0x00, 0x41, 0x42]);
		repo.write('raw.bin', original);
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'base']);
		const journal = createFixtureJournal(journalDir);
		const start = Date.now();
		const next = Buffer.from([0xff, 0xfe, 0x00, 0x43, 0x44]);
		repo.write('raw.bin', next);
		await recordCallWindow(journal, { agent: 'main', start: start - 1000, end: Date.now() + 1000 });
		const draft = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
		draft.take({ path: 'raw.bin' });
		await commitSelection(draft, { subject: 'feat: binary' }, { journal, agent: { agent: 'main' } });
		expect(headBytes(repo, 'raw.bin').equals(next)).toBe(true);
	});

	it('可执行 mode 变更整体提交后保留 100755', async () => {
		// info Windows 文件系统不保留可执行位，mode 变更集成用例仅在支持 exec 位的平台运行
		if (process.platform === 'win32') {
			return;
		}
		repo.write('tool.sh', 'echo hi\n');
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'base']);
		const journal = createFixtureJournal(journalDir);
		const start = Date.now();
		repo.chmod('tool.sh', 0o755);
		await recordCallWindow(journal, { agent: 'main', start: start - 1000, end: Date.now() + 1000 });
		const draft = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
		draft.take({ path: 'tool.sh' });
		await commitSelection(draft, { subject: 'feat: mode' }, { journal, agent: { agent: 'main' } });
		expect(headTreeEntry(repo, 'tool.sh')).toMatch(/^100755 /);
	});

	it('symlink 变更整体提交后保留 120000 与目标内容', async () => {
		const enabled = await canCreateSymlink(repo.dir);
		if (!enabled) {
			return;
		}
		repo.write('target-old.txt', 'old\n');
		repo.symlink('target-old.txt', 'link.txt');
		repo.git(['add', '-A']);
		repo.git(['commit', '-m', 'base']);
		const journal = createFixtureJournal(journalDir);
		const start = Date.now();
		await fs.rm(path.join(repo.dir, 'link.txt'));
		repo.symlink('target-new.txt', 'link.txt');
		await recordCallWindow(journal, { agent: 'main', start: start - 1000, end: Date.now() + 1000 });
		const draft = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
		draft.take({ path: 'link.txt' });
		await commitSelection(draft, { subject: 'feat: symlink' }, { journal, agent: { agent: 'main' } });
		expect(headTreeEntry(repo, 'link.txt')).toMatch(/^120000 /);
		expect(headBytes(repo, 'link.txt').toString('utf8')).toBe('target-new.txt');
	});

	it('首次提交（无 HEAD）只包含选定内容且工作区状态干净', async () => {
		const journal = createFixtureJournal(journalDir);
		const file = path.join(repo.dir, 'first.txt');
		await recordTextEdit(journal, {
			agent: 'main',
			path: file,
			before: null,
			after: 'first\n',
		});
		repo.write('first.txt', 'first\n');
		const draft = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
		const outcome = await commitSelection(
			draft,
			{ subject: 'feat: first commit' },
			{ journal, agent: { agent: 'main' } },
		);
		expect(outcome.parent).toBeNull();
		expect(headBytes(repo, 'first.txt').toString('utf8')).toBe('first\n');
		expect(repo.git(['status', '--porcelain']).trim()).toBe('');
	});
});
