/**
 * 待审补丁折叠条交互测试：
 * 统计文案与补丁行渲染、受控展开切换、全部应用/放弃全部/应用此项回调、busy 门控、空列表不渲染。
 * diff 预览卡片（AgentDiffCard）依赖 ResizeObserver，属独立单元，此处替换为占位组件。
 */
import type { ComponentProps } from 'react';
import { fireEvent, render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { ChangeReviewBar } from '../../../../../../../agent-chat/src/components/panel/ChangeReviewBar';
import type { AgentPendingPatch } from '../../../../../../../agent-chat/src/types/ipcTypes';

// info 文件图标模块依赖 react-dom/server（当前测试环境缺 MessageChannel），与折叠条契约无关，故替换为占位
jest.mock('../../../../../../../agent-chat/src/components/common/fileTypeIcons', () => ({ FileTypeIcon: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentDiffCard', () => ({ AgentDiffCard: () => null }));

/** 构造两条待审补丁 */
function makePatches(): AgentPendingPatch[] {
	return [
		{ id: 'p1', relPath: 'src/a.ts', chunk: '--- a/src/a.ts\n+++ b/src/a.ts\n' },
		{ id: 'p2', relPath: 'src/b.ts', chunk: '--- a/src/b.ts\n+++ b/src/b.ts\n' },
	];
}

/** 渲染折叠条并返回容器与回调桩 */
function renderBar(overrides: Partial<ComponentProps<typeof ChangeReviewBar>> = {}) {
	const onApplyAll = jest.fn();
	const onDiscard = jest.fn();
	const onApplyOne = jest.fn();
	const onToggleExpanded = jest.fn();
	const utils = render(
		<I18nProvider>
			<ChangeReviewBar
				patches={makePatches()}
				expanded
				onToggleExpanded={onToggleExpanded}
				busy={false}
				workspaceRoot="D:/ws"
				onApplyAll={onApplyAll}
				onDiscard={onDiscard}
				onApplyOne={onApplyOne}
				{...overrides}
			/>
		</I18nProvider>
	);
	return { ...utils, onApplyAll, onDiscard, onApplyOne, onToggleExpanded };
}

/** 展开态：统计文案与每条补丁行（含路径）全部渲染 */
it('展开态渲染统计文案与全部补丁行', () => {
	const { container } = renderBar();
	expect(container.querySelector('.ref-tcb-count')?.textContent).toBe('2 块补丁 · 2 个路径');
	expect(container.querySelectorAll('.ref-crb-row')).toHaveLength(2);
	expect(container.querySelector('.ref-tcb-toggle')?.getAttribute('aria-expanded')).toBe('true');
	const labels = container.querySelectorAll('.ref-crb-row-label');
	expect(labels[0]?.getAttribute('title')).toBe('src/a.ts');
	expect(labels[1]?.getAttribute('title')).toBe('src/b.ts');
});

/** 收起态：仅保留标题统计行，补丁行不渲染 */
it('收起态不渲染补丁行', () => {
	const { container } = renderBar({ expanded: false });
	expect(container.querySelector('.ref-tcb-toggle')?.getAttribute('aria-expanded')).toBe('false');
	expect(container.querySelectorAll('.ref-crb-row')).toHaveLength(0);
});

/** 点击标题行切换展开态（受控回调） */
it('点击标题行请求切换展开态', () => {
	const { container, onToggleExpanded } = renderBar();
	const toggle = container.querySelector<HTMLButtonElement>('.ref-tcb-toggle');
	if (!toggle) {
		throw new Error('标题行未渲染');
	}
	fireEvent.click(toggle);
	expect(onToggleExpanded).toHaveBeenCalledTimes(1);
});

/** 全部应用 / 放弃全部：命中面板级按钮并回调 */
it('全部应用与放弃全部触发面板级回调', () => {
	const { container, onApplyAll, onDiscard } = renderBar();
	const applyAll = container.querySelector<HTMLButtonElement>('.ref-tcb-review-btns .ref-tcb-btn--keep');
	const discardAll = container.querySelector<HTMLButtonElement>('.ref-tcb-review-btns .ref-tcb-btn--revert');
	if (!applyAll || !discardAll) {
		throw new Error('面板级审批按钮未渲染');
	}
	fireEvent.click(applyAll);
	expect(onApplyAll).toHaveBeenCalledTimes(1);
	expect(onDiscard).not.toHaveBeenCalled();
	fireEvent.click(discardAll);
	expect(onDiscard).toHaveBeenCalledTimes(1);
});

/** 应用此项：携带对应补丁 id */
it('应用此项按补丁 id 回调', () => {
	const { container, onApplyOne } = renderBar();
	const applyOne = container.querySelectorAll<HTMLButtonElement>('.ref-crb-apply');
	expect(applyOne).toHaveLength(2);
	fireEvent.click(applyOne[1]!);
	expect(onApplyOne).toHaveBeenCalledWith('p2');
});

/** busy 门控：审批中三个按钮全部禁用且点击不回调 */
it('busy 时审批按钮禁用且不触发回调', () => {
	const { container, onApplyAll, onDiscard, onApplyOne } = renderBar({ busy: true });
	const applyAll = container.querySelector<HTMLButtonElement>('.ref-tcb-review-btns .ref-tcb-btn--keep');
	const discardAll = container.querySelector<HTMLButtonElement>('.ref-tcb-review-btns .ref-tcb-btn--revert');
	const applyOne = container.querySelector<HTMLButtonElement>('.ref-crb-apply');
	expect(applyAll?.disabled).toBe(true);
	expect(discardAll?.disabled).toBe(true);
	expect(applyOne?.disabled).toBe(true);
	fireEvent.click(applyAll!);
	fireEvent.click(discardAll!);
	fireEvent.click(applyOne!);
	expect(onApplyAll).not.toHaveBeenCalled();
	expect(onDiscard).not.toHaveBeenCalled();
	expect(onApplyOne).not.toHaveBeenCalled();
});

/** 无待审补丁：整条折叠条不渲染 */
it('无待审补丁时不渲染折叠条', () => {
	const { container } = renderBar({ patches: [] });
	expect(container.querySelector('.ref-tcb')).toBeNull();
});
