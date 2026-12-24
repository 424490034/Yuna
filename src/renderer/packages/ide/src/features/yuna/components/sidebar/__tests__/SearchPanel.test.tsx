/**
 * SearchPanel 保活挂载快捷键门禁测试 — active=false（视图隐藏）时不得注册 F4 面板级监听。
 * 虚拟滚动桩：jsdom 无布局尺寸，沿用 ExplorerTree 测试的 useVirtualizer 全量产出桩。
 */

import { fireEvent, render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { SearchPanel } from '../../../../../../../agent-chat/src/components/sidebar/SearchPanel';

// 虚拟滚动桩：按 count 全量产出虚拟项
jest.mock('@tanstack/react-virtual', () => ({
	useVirtualizer: (opts: { count: number }) => ({
		getTotalSize: () => opts.count * 22,
		getVirtualItems: () => Array.from({ length: opts.count }, (_, i) => ({ index: i, start: i * 22, size: 22 })),
		scrollToIndex: jest.fn(),
	}),
}));

// 搜索流桩：恒返回一条命中结果（filteredGroups.length > 0，F4 具备可导航目标）
jest.mock('../../../../../../../agent-chat/src/hooks/useContentSearch', () => ({
	useContentSearch: () => ({
		groups: [
			{
				rootKey: 'main',
				rel: 'src/a.ts',
				fileName: 'a.ts',
				matches: [{ line: 1, endLine: 1, col: 1, preview: 'const a = 1;', ranges: [{ start: 6, end: 7 }] }],
			},
		],
		total: 1,
		truncated: false,
		searching: false,
		regexError: null,
		errors: [],
		showLineNumbers: true,
		rerun: jest.fn(),
	}),
}));

// 搜索历史桩：空历史（避免 shell 读取）
jest.mock('../../../../../../../agent-chat/src/hooks/useSearchHistory', () => ({
	useSearchHistory: () => ({
		history: { query: [], replace: [], include: [], exclude: [] },
		record: jest.fn(),
	}),
}));

/** 面板基础 props（回调全桩，测试仅关注 F4 门禁） */
function makeProps(active: boolean) {
	return {
		shell: undefined,
		active,
		findScope: null,
		onClearFindScope: jest.fn(),
		seedQuery: '',
		onSeedConsumed: jest.fn(),
		openTabs: [],
		replaceInActiveBuffer: jest.fn(),
		onOpenMatch: jest.fn(),
		onAfterReplace: jest.fn(),
		notify: jest.fn(),
		rootNameOf: (key: string) => key,
		openSettingsPage: jest.fn(),
		onAddCursorsAtMatches: jest.fn(),
	};
}

/** 包 I18nProvider 渲染 */
function renderPanel(active: boolean) {
	return render(
		<I18nProvider>
			<SearchPanel {...makeProps(active)} />
		</I18nProvider>,
	);
}

describe('SearchPanel active 门禁', () => {
	it('active=true：F4 被面板消费（preventDefault）', () => {
		renderPanel(true);
		// fireEvent 返回 false 表示事件已被 preventDefault
		expect(fireEvent.keyDown(window, { key: 'F4' })).toBe(false);
	});

	it('active=false：隐藏面板不消费 F4', () => {
		renderPanel(false);
		expect(fireEvent.keyDown(window, { key: 'F4' })).toBe(true);
	});

	it('active 由 true 切 false：监听注销，F4 不再被消费', () => {
		const { rerender } = renderPanel(true);
		expect(fireEvent.keyDown(window, { key: 'F4' })).toBe(false);
		rerender(
			<I18nProvider>
				<SearchPanel {...makeProps(false)} />
			</I18nProvider>,
		);
		expect(fireEvent.keyDown(window, { key: 'F4' })).toBe(true);
	});
});
