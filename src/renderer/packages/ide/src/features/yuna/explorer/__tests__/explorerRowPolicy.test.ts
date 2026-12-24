/**
 * explorerRowPolicy 单测 — 行级只读与未保存判定：
 * 只读 glob 命中/豁免、目录后代脏标签、跨根隔离、根行豁免。
 */

import { isRowDirtyByOpenTabs, isRowReadonlyByGlobs, type ExplorerPolicyTab } from '../../../../../../agent-chat/src/explorer/explorerRowPolicy';

/** 构造策略行 */
function row(rel: string, kind: 'file' | 'dir', rootKey = 'main') {
	return { node: { rel, kind, rootKey } };
}

describe('isRowReadonlyByGlobs（只读 glob 判定）', () => {
	it('无只读规则时一律可写', () => {
		expect(isRowReadonlyByGlobs(row('src/a.ts', 'file'), [], [])).toBe(false);
	});

	it('命中只读规则判定为只读', () => {
		expect(isRowReadonlyByGlobs(row('vendor/lib/a.js', 'file'), ['**/vendor/**'], [])).toBe(true);
	});

	it('命中只读豁免时保持可写', () => {
		expect(
			isRowReadonlyByGlobs(row('vendor/local/a.js', 'file'), ['**/vendor/**'], ['**/vendor/local/**']),
		).toBe(false);
	});

	it('未命中只读规则不受豁免影响', () => {
		expect(isRowReadonlyByGlobs(row('src/a.ts', 'file'), ['**/vendor/**'], ['**/vendor/**'])).toBe(false);
	});

	it('根行不参与只读判定', () => {
		expect(isRowReadonlyByGlobs(row('', 'dir'), ['**'], [])).toBe(false);
	});
});

describe('isRowDirtyByOpenTabs（未保存判定）', () => {
	/** 脏文件标签 */
	const dirtyFile: ExplorerPolicyTab = { rootKey: 'main', filePath: 'src/a.ts', dirty: true };
	/** 干净文件标签 */
	const cleanFile: ExplorerPolicyTab = { rootKey: 'main', filePath: 'src/b.ts', dirty: false };

	it('文件自身脏返回 true', () => {
		expect(isRowDirtyByOpenTabs(row('src/a.ts', 'file'), [cleanFile, dirtyFile])).toBe(true);
	});

	it('目录后代存在脏标签返回 true', () => {
		expect(isRowDirtyByOpenTabs(row('src', 'dir'), [dirtyFile])).toBe(true);
	});

	it('草稿缓冲视同未保存', () => {
		const draftTab: ExplorerPolicyTab = { rootKey: 'main', filePath: 'src/a.ts', draft: '' };
		expect(isRowDirtyByOpenTabs(row('src/a.ts', 'file'), [draftTab])).toBe(true);
	});

	it('跨根同名路径不误判', () => {
		const otherRoot: ExplorerPolicyTab = { rootKey: 'ref-1', filePath: 'src/a.ts', dirty: true };
		expect(isRowDirtyByOpenTabs(row('src/a.ts', 'file', 'main'), [otherRoot])).toBe(false);
	});

	it('无脏标签返回 false', () => {
		expect(isRowDirtyByOpenTabs(row('src', 'dir'), [cleanFile])).toBe(false);
	});

	it('根行不承载未保存标记', () => {
		expect(isRowDirtyByOpenTabs(row('', 'dir'), [dirtyFile])).toBe(false);
	});
});
