/**
 * 会话列表行徽标接线测试：
 * 当前会话行渲染 Current；fork 会话行渲染 Fork 并透传父标题提示；普通行两者皆无。
 */
import { render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { defaultT } from '../../../../../../../agent-chat/src/i18n';
import type { ThreadInfo } from '../../../../../../../agent-chat/src/types/threadTypes';
import { ThreadItem } from '../ThreadItem';

/** 构造最小线程行 */
function makeThread(overrides: Partial<ThreadInfo> = {}): ThreadInfo {
	return {
		id: 't1',
		title: '会话标题',
		updatedAt: 1700000000000,
		previewCount: 1,
		...overrides,
	};
}

/** 渲染单行并返回容器（依赖回调全部为空实现） */
function renderItem(thread: ThreadInfo, props: { currentId?: string | null; forkParentTitle?: string } = {}) {
	const noopAsync = jest.fn(async () => {});
	return render(
		<I18nProvider>
			<ThreadItem
				th={thread}
				workspace={null}
				currentId={props.currentId ?? null}
				editingThreadId={null}
				editingThreadTitleDraft=""
				setEditingThreadTitleDraft={() => {}}
				threadTitleDraftRef={{ current: '' }}
				threadTitleInputRef={{ current: null }}
				commitThreadTitleEdit={noopAsync}
				cancelThreadTitleEdit={() => {}}
				beginThreadTitleEdit={() => {}}
				onSelectThread={noopAsync}
				confirmDeleteId={null}
				onDeleteThread={noopAsync}
				onToggleThreadPin={noopAsync}
				t={defaultT}
				forkParentTitle={props.forkParentTitle}
			/>
		</I18nProvider>,
	);
}

/** 当前会话行渲染 Current 徽标 */
it('当前会话行渲染 Current 徽标', () => {
	const { container } = renderItem(makeThread({ id: 't1' }), { currentId: 't1' });
	expect(container.querySelector('.ref-thread-badge--current')?.textContent).toBe('当前');
});

/** fork 会话行渲染 Fork 徽标并透传父标题 */
it('fork 会话行渲染 Fork 徽标与父标题提示', () => {
	const { container } = renderItem(
		makeThread({ id: 't2', forkedFromThreadId: 'p1' }),
		{ currentId: 't1', forkParentTitle: '父会话' },
	);
	const forkBadge = container.querySelector<HTMLElement>('.ref-thread-badge--fork');
	expect(forkBadge?.textContent).toBe('分叉');
	expect(forkBadge?.getAttribute('title')).toBe('从「父会话」分叉');
});

/** 普通行不渲染任何徽标 */
it('普通会话行不渲染徽标', () => {
	const { container } = renderItem(makeThread({ id: 't3' }), { currentId: 't1' });
	expect(container.querySelector('.ref-thread-badge')).toBeNull();
});

/** 末轮状态与置顶透传到行内徽标 */
it('会话行按真实 turnStatus/pinned 渲染状态徽标', () => {
	const { container } = renderItem(
		makeThread({ id: 't4', turnStatus: 'interrupted', pinned: true }),
		{ currentId: 't1' },
	);
	expect(container.querySelector('.ref-thread-badge--interrupted')?.textContent).toBe('已中断');
	expect(container.querySelector('.ref-thread-badge--pinned')?.textContent).toBe('置顶');
});

/** 缺省 turnStatus 时不渲染状态徽标 */
it('缺省 turnStatus 时不渲染状态徽标', () => {
	const { container } = renderItem(makeThread({ id: 't5' }), { currentId: 't1' });
	expect(container.querySelector('.ref-thread-badge--interrupted')).toBeNull();
	expect(container.querySelector('.ref-thread-badge--error')).toBeNull();
	expect(container.querySelector('.ref-thread-badge--aborted')).toBeNull();
});
