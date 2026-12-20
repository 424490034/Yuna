/** 工具大文本外置：复用官方本地存储与提示格式。 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spillToolText } from '../dshSpillOutput';

describe('dshSpillOutput', () => {
	it('完整保存工具文本并返回可回读提示', async () => {
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-dsh-spill-'));
		try {
			const content = '完整输出\n'.repeat(100);
			const result = await spillToolText({
				root,
				sessionId: 'session-a',
				toolName: 'web-fetch',
				content,
			});
			expect(await fs.readFile(result.locator, 'utf8')).toBe(content);
			expect(result.bytes).toBe(Buffer.byteLength(content, 'utf8'));
			expect(result.notice).toContain(result.locator);
			expect(result.notice).toContain('Use read with offset/limit');
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});
});
