/**
 * 共享索引部分应用测试：他人暂存内容保留并说明，其余补丁正常落盘。
 */

import { applyToSharedIndex } from '../selectiveSharedIndexCore';
import { formatTextPatch } from '../selectivePatchCore';
import { createSelectiveRepo } from './helpers/selectiveRepo';

jest.setTimeout(30000);

describe('selectiveSharedIndexCore', () => {
	it('单条补丁失败时保留他人暂存内容并给出说明', async () => {
		const repo = createSelectiveRepo('selective-shared-index-');
		try {
			repo.write('a.txt', 'base\n');
			repo.git(['add', '-A']);
			repo.git(['commit', '-m', 'base']);
			// info 他人把 a.txt 暂存为 staged，与本次提交补丁的前像冲突
			repo.write('a.txt', 'staged\n');
			repo.git(['add', 'a.txt']);
			const gitDir = repo.git(['rev-parse', '--absolute-git-dir']).trim();
			const head = repo.git(['rev-parse', 'HEAD']).trim();
			const patches = [
				{
					path: 'a.txt',
					patch: formatTextPatch(
						'a.txt',
						{ text: 'base\n', mode: '100644' },
						{ text: 'agent\n', mode: '100644' },
					),
				},
				{
					path: 'b.txt',
					patch: formatTextPatch('b.txt', null, { text: 'agent-new\n', mode: '100644' }),
				},
			];

			const notes = await applyToSharedIndex(repo.dir, gitDir, head, head, patches);
			expect(notes).toHaveLength(1);
			expect(notes[0]).toContain('a.txt');
			// info b.txt 的正常补丁已应用到共享索引
			const staged = repo.git(['diff', '--cached', '--name-only']);
			expect(staged).toContain('b.txt');
			// info a.txt 保留他人暂存内容
			expect(repo.git(['show', ':a.txt'])).toBe('staged\n');
		} finally {
			repo.cleanup();
		}
	});
});
