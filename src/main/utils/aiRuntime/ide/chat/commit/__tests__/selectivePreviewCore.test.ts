/**
 * 提交预览测试：长行折叠、短行原样、草稿选中内容预览。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createDraft } from '../selectiveDraftCore';
import { renderDraftPreview } from '../selectiveDraftPreviewCore';
import { formatTextPatch } from '../selectivePatchCore';
import { formatPatchPreview } from '../selectivePreviewCore';
import { createFixtureJournal, createSelectiveRepo, recordTextEdit } from './helpers/selectiveRepo';

jest.setTimeout(30000);

/** 构造一条超过折叠阈值的长行（含分隔符以便按词切分） */
function wideLine(marker: string): string {
	return `${'a'.repeat(300)} ${marker} ${'b'.repeat(120)}`;
}

describe('selectivePreviewCore', () => {
	it('短行 patch 原样返回', () => {
		const patch = formatTextPatch(
			'a.txt',
			{ text: 'one\ntwo\n', mode: '100644' },
			{ text: 'one\nTWO\n', mode: '100644' },
		);
		expect(formatPatchPreview(patch, 0)).toBe(patch);
	});

	it('长行就地修改折叠为一条改动标记行', () => {
		const patch = formatTextPatch(
			'a.txt',
			{ text: `${wideLine('OLD')}\n`, mode: '100644' },
			{ text: `${wideLine('NEW')}\n`, mode: '100644' },
		);
		const preview = formatPatchPreview(patch, 0);
		expect(preview).toContain('!');
		expect(preview).toContain('[-OLD-]');
		expect(preview).toContain('{+NEW+}');
		expect(preview).not.toContain(`-${wideLine('OLD')}`);
	});

	it('列宽过窄无法容纳折叠行时保留原始两行', () => {
		const patch = formatTextPatch(
			'a.txt',
			{ text: `${wideLine('OLD')}\n`, mode: '100644' },
			{ text: `${wideLine('NEW')}\n`, mode: '100644' },
		);
		expect(formatPatchPreview(patch, 20)).toBe(patch);
	});

	it('草稿预览只包含选中内容并返回路径', async () => {
		const repo = createSelectiveRepo('selective-preview-');
		const journalDir = await fs.mkdtemp(path.join(os.tmpdir(), 'selective-preview-journal-'));
		try {
			repo.write('a.txt', 'one\ntwo\n');
			repo.git(['add', '-A']);
			repo.git(['commit', '-m', 'base']);
			const journal = createFixtureJournal(journalDir);
			const file = path.join(repo.dir, 'a.txt');
			await recordTextEdit(journal, {
				agent: 'main',
				path: file,
				before: 'one\ntwo\n',
				after: 'one\nAGENT\n',
			});
			repo.write('a.txt', 'one\nAGENT\n');
			repo.write('user.txt', 'user\n');

			const draft = await createDraft({ cwd: repo.dir, journal, caller: 'main', agents: 'self' });
			const preview = await renderDraftPreview({ draft });
			expect(preview.paths).toEqual(['a.txt']);
			expect(preview.diff).toContain('diff --git a/a.txt b/a.txt');
			expect(preview.diff).toContain('-two');
			expect(preview.diff).toContain('+AGENT');
			expect(preview.diff).not.toContain('user.txt');
		} finally {
			repo.cleanup();
			await fs.rm(journalDir, { recursive: true, force: true });
		}
	});
});
