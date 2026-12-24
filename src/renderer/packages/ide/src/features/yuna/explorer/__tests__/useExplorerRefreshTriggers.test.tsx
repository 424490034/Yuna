import { renderHook } from '@testing-library/react';
import { useExplorerRefreshTriggers } from '../../../../../../agent-chat/src/explorer/hooks/useExplorerRefreshTriggers';

/** 渲染并返回刷新桩与重渲染器 */
function renderTriggers(filesExcludePatterns: string[]) {
	const refresh = jest.fn();
	const { rerender } = renderHook(
		({ visibleRelsByRoot }: { visibleRelsByRoot: Record<string, string[]> }) =>
			useExplorerRefreshTriggers({
				sortOrder: 'default',
				filesExcludePatterns,
				visibleRelsByRoot,
				markGitIgnored: true,
				refresh,
			}),
		{ initialProps: { visibleRelsByRoot: { main: ['a.ts'] } } }
	);
	return { refresh, rerender };
}

describe('useExplorerRefreshTriggers 打开文件集合', () => {
	it('无 files.exclude 规则时变更不触发目录重拉', () => {
		const { refresh, rerender } = renderTriggers([]);

		rerender({ visibleRelsByRoot: { main: ['a.ts', 'b.ts'] } });

		expect(refresh).not.toHaveBeenCalled();
	});

	it('存在 files.exclude 规则时变更触发目录重拉', () => {
		const { refresh, rerender } = renderTriggers(['**/dist']);

		rerender({ visibleRelsByRoot: { main: ['a.ts', 'b.ts'] } });

		expect(refresh).toHaveBeenCalledTimes(1);
	});
});
