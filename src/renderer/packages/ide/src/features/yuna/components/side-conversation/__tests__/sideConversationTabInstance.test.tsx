/** Tab 实例：保活/激活渲染、模型覆盖态、回调透传 */
import { cleanup, render, screen, act } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { SideConversationTabInstance } from '../SideConversationTabInstance';
import type { SideConversationTab } from '../../../../../../../agent-chat/src/types/threadTypes';
import type { SideConversationChatDeps } from '../../../hooks/sideConversationChat/useSideConversationChat';

// info 会话 hook 打桩：断言参数透传，不验证流式内部
jest.mock('../../../hooks/sideConversationChat/useSideConversationChat', () => ({
	useSideConversationChat: jest.fn(() => ({
		messages: [],
		liveStream: { text: '', thinking: '', toolPreview: null, blocks: { blocks: [] } },
		isStreaming: false,
		send: jest.fn(() => Promise.resolve()),
		stop: jest.fn(() => Promise.resolve()),
	})),
}));
jest.mock('../SideConversationPanel', () => ({
	SideConversationPanel: jest.fn(() => <div data-testid="side-panel-stub" />),
}));
import { useSideConversationChat } from '../../../hooks/sideConversationChat/useSideConversationChat';
import { SideConversationPanel } from '../SideConversationPanel';

const useChatMock = useSideConversationChat as unknown as jest.Mock;
const PanelMock = SideConversationPanel as unknown as jest.Mock;

/** 标准 Tab 数据 */
const baseTab: SideConversationTab = {
	threadId: 'side-t1',
	title: '支线一',
	createdAt: 1000,
};

/** 宿主依赖桩 */
const baseDeps: SideConversationChatDeps = {
	t: (key: string) => key,
	defaultModel: 'model-a',
	modelEntries: [
		{ id: 'model-a', providerId: 'p', displayName: '模型甲', requestName: 'model-a' },
	],
};

/** 挂载实例 */
function mountInstance(
	props: {
		isActive?: boolean;
		variant?: 'agent' | 'editor';
		deps?: SideConversationChatDeps;
	} = {}
) {
	return render(
		<I18nProvider>
			<SideConversationTabInstance
				shell={undefined}
				tab={baseTab}
				variant={props.variant ?? 'agent'}
				isActive={props.isActive ?? true}
				deps={props.deps ?? baseDeps}
				onSummaryInsert={onSummaryInsertMock}
				onCloseRequest={onCloseRequestMock}
				onCreateSide={onCreateSideMock}
			/>
		</I18nProvider>,
	);
}

const onSummaryInsertMock = jest.fn();
const onCloseRequestMock = jest.fn();
const onCreateSideMock = jest.fn();

beforeEach(() => {
	jest.clearAllMocks();
});

afterEach(() => {
	cleanup();
});

it('激活时正常渲染 Panel，非激活时保活隐藏', () => {
	const active = mountInstance({ isActive: true });
	const slot = active.container.firstElementChild as HTMLElement;
	expect(slot).not.toHaveAttribute('hidden');
	expect(screen.getByTestId('side-panel-stub')).toBeInTheDocument();
	cleanup();

	const inactive = mountInstance({ isActive: false });
	const hiddenSlot = inactive.container.firstElementChild as HTMLElement;
	expect(hiddenSlot).toHaveAttribute('hidden');
	expect(hiddenSlot.style.display).toBe('none');
});

it('hook 参数透传：shell / threadId / 依赖 / active 原样传入', () => {
	mountInstance();
	const [input] = useChatMock.mock.calls.at(-1) as unknown as [
		{
			shell: undefined;
			threadId: string;
			deps: SideConversationChatDeps;
			active: boolean;
		},
	];
	expect(input.shell).toBeUndefined();
	expect(input.threadId).toBe('side-t1');
	expect(input.deps).toMatchObject({ defaultModel: 'model-a' });
	expect(input.active).toBe(true);
});

it('非激活 Tab 向 hook 传 active=false', () => {
	mountInstance({ isActive: false });
	const [input] = useChatMock.mock.calls.at(-1) as unknown as [{ active: boolean }];
	expect(input.active).toBe(false);
});

it('编辑器变体追加 is-editor 类名', () => {
	const view = mountInstance({ variant: 'editor' });
	const slot = view.container.firstElementChild as HTMLElement;
	expect(slot.className).toContain('is-editor');
});

it('主对话模型覆盖时默认选中该模型', () => {
	mountInstance({ deps: { ...baseDeps, currentThreadModelId: 'model-b' } });
	const panelProps = PanelMock.mock.calls.at(-1)?.[0] as { selectedModelId?: string };
	expect(panelProps.selectedModelId).toBe('model-b');
});

it('主对话模型覆盖为空串时回落到全局默认模型', () => {
	mountInstance({ deps: { ...baseDeps, currentThreadModelId: '' } });
	const panelProps = PanelMock.mock.calls.at(-1)?.[0] as { selectedModelId?: string };
	expect(panelProps.selectedModelId).toBe('model-a');
});

it('选择模型后写入覆盖态并透传给 hook 与 Panel', () => {
	mountInstance();
	// info 先取 Panel 的 onSelectModel 再触发，验证 selectedModelId 联动
	const panelProps = PanelMock.mock.calls.at(-1)?.[0] as {
		onSelectModel: (id: string) => void;
		selectedModelId?: string;
	};
	expect(panelProps.selectedModelId).toBe('model-a');
	act(() => {
		panelProps.onSelectModel('model-b');
	});
	const hookInput = useChatMock.mock.calls.at(-1)?.[0] as {
		deps: SideConversationChatDeps;
	};
	expect(hookInput.deps.currentThreadModelId).toBe('model-b');
	const nextPanelProps = PanelMock.mock.calls.at(-1)?.[0] as { selectedModelId: string };
	expect(nextPanelProps.selectedModelId).toBe('model-b');
});

it('关闭与摘要回调透传给 Panel', () => {
	mountInstance();
	const panelProps = PanelMock.mock.calls.at(-1)?.[0] as {
		onClose: () => void;
		onSummaryInsert: (summary: string) => void;
		onNewThread: () => void;
	};
	panelProps.onClose();
	expect(onCloseRequestMock).toHaveBeenCalledTimes(1);
	panelProps.onSummaryInsert('S');
	expect(onSummaryInsertMock).toHaveBeenCalledWith('S');
	panelProps.onNewThread();
	expect(onCreateSideMock).toHaveBeenCalledTimes(1);
});
