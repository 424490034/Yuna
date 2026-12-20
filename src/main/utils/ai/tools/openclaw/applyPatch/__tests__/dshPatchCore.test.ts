/** DSH 补丁核心与文件版本保护集成测试。 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
	applyDshPatchText,
	parseApplyPatchHunks,
} from '../dshPatchCore';
import { openclawApplyPatchTool } from '../tool';

interface PatchToolResult {
	success: boolean;
	error?: string;
	hunksApplied?: number;
}

const PATCH = `--- a/sample.txt
+++ b/sample.txt
@@ -1,3 +1,3 @@
 one
-two
+TWO
 three
`;

describe('dshPatchCore', () => {
	it('把统一差异交给官方应用器执行并支持反向撤销', () => {
		const before = 'one\ntwo\nthree\n';
		const forward = parseApplyPatchHunks(PATCH);
		const applied = applyDshPatchText(before, forward);
		expect(applied).toEqual({ ok: true, after: 'one\nTWO\nthree\n' });
		const reverse = parseApplyPatchHunks(PATCH, true);
		expect(applyDshPatchText('one\nTWO\nthree\n', reverse)).toEqual({
			ok: true,
			after: 'one\ntwo\nthree\n',
		});
	});

	it('上下文不匹配时返回结构化失败而不产生半成品', () => {
		const result = applyDshPatchText('different\n', parseApplyPatchHunks(PATCH));
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error).toContain('匹配失败');
		}
	});
});

describe('openclawApplyPatchTool', () => {
	it('通过版本保护文件操作链原子写入并保留备份', async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-apply-patch-'));
		const file = path.join(dir, 'sample.txt');
		try {
			await fs.writeFile(file, 'one\ntwo\nthree\n');
			const result = await openclawApplyPatchTool.execute({
				filePath: file,
				patch: PATCH,
				strip: 1,
				maxFileSize: 1024 * 1024,
			}) as unknown as PatchToolResult;
			expect(result.success).toBe(true);
			expect(result.hunksApplied).toBe(1);
			expect(await fs.readFile(file, 'utf8')).toBe('one\nTWO\nthree\n');
			const names = await fs.readdir(dir);
			expect(names.some((name) => name.startsWith('sample.txt.backup-'))).toBe(true);
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});
});
