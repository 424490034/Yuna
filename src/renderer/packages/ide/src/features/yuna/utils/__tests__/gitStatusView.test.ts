/**
 * gitStatusView 单测：由瘦身 entries 派生 pathStatus/lines/changedPaths。
 */

import { deriveGitStatusView } from '../../../../../../agent-chat/src/utils/gitStatusView';

describe('deriveGitStatusView', () => {
	it('由条目派生映射/行/变更路径并保持顺序', () => {
		const view = deriveGitStatusView([
			{ rel: 'a.ts', xy: ' M', label: 'M' },
			{ rel: 'b/c.ts', xy: 'A ', label: 'A' },
			{ rel: 'd.txt', xy: '??', label: 'U' },
		]);
		expect(view.pathStatus).toEqual({
			'a.ts': { xy: ' M', label: 'M' },
			'b/c.ts': { xy: 'A ', label: 'A' },
			'd.txt': { xy: '??', label: 'U' },
		});
		expect(view.lines).toEqual([' M a.ts', 'A  b/c.ts', '?? d.txt']);
		expect(view.changedPaths).toEqual(['a.ts', 'b/c.ts', 'd.txt']);
	});

	it('空/缺省条目返回空视图', () => {
		expect(deriveGitStatusView([])).toEqual({ pathStatus: {}, lines: [], changedPaths: [] });
		expect(deriveGitStatusView(undefined)).toEqual({ pathStatus: {}, lines: [], changedPaths: [] });
	});
});
