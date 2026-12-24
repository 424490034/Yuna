/**
 * SHA-256 实现：与 Node crypto 结果一致，供 renderer 快照摘要校验使用。
 */
import { createHash } from 'node:crypto';
import { sha256Hex } from '../../../../../../../../agent-chat/src/components/settings/collab/digestCore';

/** 用 Node 计算参考摘要 */
function reference(text: string): string {
	return createHash('sha256').update(text, 'utf8').digest('hex');
}

describe('sha256Hex', () => {
	it('matches Node crypto for empty and unicode input', () => {
		expect(sha256Hex('')).toBe(reference(''));
		expect(sha256Hex('abc')).toBe(reference('abc'));
		expect(sha256Hex('中文🙂')).toBe(reference('中文🙂'));
	});

	it('matches Node crypto for snapshot JSON', () => {
		const json = JSON.stringify([{ id: 'm1', kind: 'message', content: 'hello' }]);
		expect(sha256Hex(json)).toBe(reference(json));
	});
});
