/**
 * ScmResourceTree 大分组虚拟化集成测试：首屏窗口有限、滚动后窗口前移。
 */
import { fireEvent, render, waitFor } from '@testing-library/react';
import {
	ScmResourceTree,
	type ScmResourceTreeProps,
	type ScmResourceTreeSelection,
} from '../../../../../../../../agent-chat/src/components/sidebar/scm/ScmResourceTree';
import type { ScmGroup, ScmResource } from '../../../../../../../../agent-chat/src/components/sidebar/scm/types';

jest.mock('../../../../../../../../agent-chat/src/components/common/icons', () => ({
	IconChevron: ({ className }: { className?: string }) => <span data-testid="chevron" className={className} />,
}));

jest.mock('../../../../../../../../agent-chat/src/components/common/fileTypeIcons', () => ({
	FileTypeIcon: ({ fileName }: { fileName: string }) => <span data-testid="file-icon">{fileName}</span>,
}));

/** 构造资源 */
function makeResource(rel: string): ScmResource {
	return { rel, xy: ' M', label: 'M', state: 'workingTree' };
}

/** 构造 N 个平铺文件的大分组 */
function makeLargeGroup(count: number): ScmGroup {
	const resources = Array.from({ length: count }, (_, index) =>
		makeResource(`file-${String(index).padStart(4, '0')}.ts`),
	);
	return { id: 'workingTree', labelKey: 'scm.unstaged', resources, collapsedByDefault: false, multiDiff: true };
}

/** 构造选择上下文 */
function makeSelection(): ScmResourceTreeSelection {
	return {
		selected: new Set<string>(),
		focusRel: null,
		onRowClick: jest.fn(),
		onMoveFocus: jest.fn(),
		onSelectAll: jest.fn(),
		onClear: jest.fn(),
	};
}

describe('ScmResourceTree 大列表虚拟化', () => {
	it('首屏只渲染视口窗口，滚动后窗口随之前移并保持占位', async () => {
		const scroller = document.createElement('div');
		scroller.className = 'ref-scm-changes-body';
		Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 400 });
		scroller.getBoundingClientRect = () =>
			({ top: 0, bottom: 400, left: 0, right: 300, width: 300, height: 400, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
		document.body.appendChild(scroller);

		const group = makeLargeGroup(2000);
		const selection = makeSelection();
		const props: ScmResourceTreeProps = {
			group,
			viewMode: 'tree',
			sortKey: 'path',
			selection,
			labels: { folder: 'Folder', expand: 'Expand', collapse: 'Collapse' },
			emptyLabel: 'No changes',
			onRangeSelect: jest.fn(),
			onToggleFocus: jest.fn(),
			renderRow: (resource) => <div className="ref-scmv-row" data-rel={resource.rel} />,
		};

		const view = render(<ScmResourceTree {...props} />, { container: scroller });
		try {
			await waitFor(() => {
				const count = scroller.querySelectorAll('.ref-scmv-row').length;
				expect(count).toBeGreaterThan(0);
				expect(count).toBeLessThan(120);
			});
			const treeEl = scroller.querySelector('.ref-scmv-tree') as HTMLElement;
			expect(treeEl.style.paddingBottom).not.toBe('');
			// jsdom 不产生真实滚动位移，手动模拟树相对视口上移（treeTop 恒为 0）
			treeEl.getBoundingClientRect = () =>
				({
					top: -scroller.scrollTop,
					bottom: -scroller.scrollTop + 44000,
					left: 0,
					right: 300,
					width: 300,
					height: 44000,
					x: 0,
					y: -scroller.scrollTop,
					toJSON: () => ({}),
				}) as DOMRect;

			scroller.scrollTop = 10000;
			fireEvent.scroll(scroller);
			await waitFor(() => {
				expect(scroller.querySelector('.ref-scmv-row')?.getAttribute('data-rel')).toBe('file-0442.ts');
			});
			expect(scroller.querySelectorAll('.ref-scmv-row').length).toBeLessThan(120);
			expect(treeEl.style.paddingTop).not.toBe('');
		} finally {
			view.unmount();
			scroller.remove();
		}
	});
});
