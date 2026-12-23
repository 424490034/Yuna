// 侧边对话组合容器测试：开关/创建/关闭确认流/skip 直删/删除失败移除/Tab 激活联动
// 子组件与外部依赖全部打桩，只验证 Area 自身的编排逻辑
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef, type ReactNode, type RefObject } from 'react';
import {
	SideConversationArea,
	type SideConversationAreaHandle,
	type SideConversationAreaProps,
} from '../SideConversationArea';
import type { SideConversationChatDeps } from '../../../hooks/sideConversationChat/useSideConversationChat';
import type { SideConversationTab } from '../../../../../../../agent-chat/src/types/threadTypes';

// info 会话状态 hook 打桩：由用例注入 tabs/activeId/回调
jest.mock('../../../../../../../agent-chat/src/hooks/useSideConversations', () => ({
	useSideConversations: jest.fn(),
}));

// info 删除 API 打桩：断言删除调用与失败路径
jest.mock('../../../../../../../agent-chat/src/apis/sideConversationApi', () => ({
	deleteSideConversation: jest.fn(() => Promise.resolve()),
}));

// info 关闭确认跳过标记打桩：控制确认流/直删两条路径
jest.mock('../../../../../../../agent-chat/src/utils/sideConversationStorage', () => ({
	shouldSkipDeleteConfirm: jest.fn(() => false),
	setSkipDeleteConfirm: jest.fn(),
	loadSidePanelWidth: jest.fn(() => 420),
	saveSidePanelWidth: jest.fn(),
	DEFAULT_SIDE_PANEL_WIDTH: 420,
}));

// info i18n 打桩：直接回显键名
jest.mock('../../../../../../../agent-chat/src/i18n', () => ({
	useI18n: jest.fn(() => ({ t: (key: string) => key })),
}));

// info Tabs 打桩：渲染选择/关闭/新建按钮供交互
jest.mock('../SideConversationTabs', () => ({
	SideConversationTabs: (props: {
		tabs: SideConversationTab[];
		onSelect: (id: string) => void;
		onClose: (id: string) => void;
		onCreate: () => void;
	}) => (
		<div data-testid="side-tabs">
			<button type="button" data-testid="tabs-create" onClick={props.onCreate}>
				create
			</button>
			{props.tabs.map((tab) => (
				<div key={tab.threadId} data-testid={`tabs-item-${tab.threadId}`}>
					<button
						type="button"
						data-testid={`tabs-select-${tab.threadId}`}
						onClick={() => props.onSelect(tab.threadId)}
					>
						select
					</button>
					<button
						type="button"
						data-testid={`tabs-close-${tab.threadId}`}
						onClick={() => props.onClose(tab.threadId)}
					>
						close
					</button>
				</div>
			))}
		</div>
	),
}));

// info Host 打桩：透传 open 标记与子内容
jest.mock('../SideConversationHost', () => ({
	SIDE_HOST_MIN_WIDTH: 380,
	SideConversationHost: (props: { open: boolean; children: ReactNode }) => (
		<div data-testid="side-host" data-open={String(props.open)}>
			{props.children}
		</div>
	),
}));

// info Tab 实例打桩：渲染激活标记与关闭请求按钮
jest.mock('../SideConversationTabInstance', () => ({
	SideConversationTabInstance: (props: {
		tab: SideConversationTab;
		isActive: boolean;
		onCloseRequest: () => void;
	}) => (
		<div data-testid={`inst-${props.tab.threadId}`} data-active={String(props.isActive)}>
			<button type="button" data-testid={`inst-close-${props.tab.threadId}`} onClick={props.onCloseRequest}>
				close
			</button>
		</div>
	),
}));

// info 关闭确认弹窗打桩：渲染确认/取消按钮驱动回调
jest.mock('../SideConversationCloseConfirm', () => ({
	SideConversationCloseConfirm: (props: {
		open: boolean;
		title: string;
		confirmLoading?: boolean;
		onConfirm: () => void;
		onCancel: () => void;
	}) => (
		<div data-testid="close-confirm" data-open={String(props.open)} data-busy={String(props.confirmLoading ?? false)}>
			<span data-testid="close-confirm-title">{props.title}</span>
			<button type="button" data-testid="close-confirm-ok" onClick={props.onConfirm}>
				ok
			</button>
			<button type="button" data-testid="close-confirm-cancel" onClick={props.onCancel}>
				cancel
			</button>
		</div>
	),
}));

import { useSideConversations } from '../../../../../../../agent-chat/src/hooks/useSideConversations';
import { deleteSideConversation } from '../../../../../../../agent-chat/src/apis/sideConversationApi';
import { shouldSkipDeleteConfirm } from '../../../../../../../agent-chat/src/utils/sideConversationStorage';

const useSideMock = useSideConversations as unknown as jest.Mock;
const deleteMock = deleteSideConversation as unknown as jest.Mock;
const skipMock = shouldSkipDeleteConfirm as unknown as jest.Mock;

/** 会话 hook 可控状态（用例直接读写） */
let sideState: {
	tabs: SideConversationTab[];
	activeId: string | null;
	canOpenMore: boolean;
	openSide: jest.Mock;
	closeSide: jest.Mock;
	setActive: jest.Mock;
};

/** 构造一条侧边 Tab */
function makeTab(threadId: string, title = threadId): SideConversationTab {
	return { threadId, title, createdAt: 1 };
}

/** 假 shell（删除 API 已打桩，不触发真实 invoke） */
const fakeShell = { invoke: jest.fn() } as unknown as NonNullable<Window['yunaShell']>;

/** 会话依赖桩 */
const baseDeps: SideConversationChatDeps = {
	t: (key: string) => key,
	defaultModel: 'model-a',
	modelEntries: [{ id: 'model-a', providerId: 'p', displayName: '模型甲', requestName: 'model-a' }],
};

/** 摘要回传桩 */
const onSummaryInsertMock = jest.fn();

beforeEach(() => {
	sideState = {
		tabs: [],
		activeId: null,
		canOpenMore: true,
		openSide: jest.fn(() => Promise.resolve(true)),
		closeSide: jest.fn(),
		setActive: jest.fn(),
	};
	useSideMock.mockReset();
	useSideMock.mockImplementation(() => sideState);
	deleteMock.mockReset();
	deleteMock.mockImplementation(() => Promise.resolve());
	skipMock.mockReset();
	skipMock.mockImplementation(() => false);
});

/** 挂载组合容器 */
function mountArea(overrides: Partial<SideConversationAreaProps> = {}) {
	return render(
		<SideConversationArea
			shell={fakeShell}
			currentThreadId="main-1"
			variant="agent"
			deps={baseDeps}
			onSummaryInsert={onSummaryInsertMock}
			{...overrides}
		/>,
	);
}

/** 命令式句柄暴露容器（供用例直接调用 ref） */
let exposedRef: RefObject<SideConversationAreaHandle | null>;

/** 挂载并暴露命令式句柄 */
function mountAreaWithRef() {
	function Harness() {
		const ref = useRef<SideConversationAreaHandle>(null);
		exposedRef = ref;
		return (
			<SideConversationArea
				ref={ref}
				shell={fakeShell}
				currentThreadId="main-1"
				variant="agent"
				deps={baseDeps}
				onSummaryInsert={onSummaryInsertMock}
			/>
		);
	}
	return render(<Harness />);
}

it('空态渲染引导卡（标题/说明/CTA/提示行），点击新建调用 openSide 并展开', () => {
	const view = mountArea();
	expect(screen.getByTestId('side-host')).toHaveAttribute('data-open', 'false');
	// info 空态引导卡文案键：guideTitle/guideDesc/guideCta/guideHint（DESIGN.md 空态节）
	expect(screen.getByText('sideConversation.guideTitle')).toBeInTheDocument();
	expect(screen.getByText('sideConversation.guideDesc')).toBeInTheDocument();
	expect(screen.getByText('sideConversation.guideCta')).toBeInTheDocument();
	expect(screen.getByText('sideConversation.guideHint')).toBeInTheDocument();
	fireEvent.click(screen.getByTestId('side-empty-create'));
	expect(sideState.openSide).toHaveBeenCalledWith({});
	expect(view.getByTestId('side-host')).toHaveAttribute('data-open', 'true');
});

it('命令式 openSide 透传入参并展开面板', async () => {
	mountAreaWithRef();
	await act(async () => {
		await exposedRef.current?.openSide({ anchorMessageId: 'm1' });
	});
	expect(sideState.openSide).toHaveBeenCalledWith({ anchorMessageId: 'm1' });
	expect(screen.getByTestId('side-host')).toHaveAttribute('data-open', 'true');
});

it('未勾选跳过时关闭走确认流，确认后删除并移除', async () => {
	sideState.tabs = [makeTab('side-t1', '调试摘要')];
	mountArea();
	fireEvent.click(screen.getByTestId('inst-close-side-t1'));
	expect(screen.getByTestId('close-confirm')).toHaveAttribute('data-open', 'true');
	expect(screen.getByTestId('close-confirm-title')).toHaveTextContent('调试摘要');
	expect(deleteMock).not.toHaveBeenCalled();
	fireEvent.click(screen.getByTestId('close-confirm-ok'));
	await waitFor(() => {
		expect(deleteMock).toHaveBeenCalledWith(fakeShell, 'side-t1');
	});
	expect(sideState.closeSide).toHaveBeenCalledWith('side-t1');
	expect(screen.getByTestId('close-confirm')).toHaveAttribute('data-open', 'false');
});

it('取消确认弹窗不删除', () => {
	sideState.tabs = [makeTab('side-t1')];
	mountArea();
	fireEvent.click(screen.getByTestId('inst-close-side-t1'));
	fireEvent.click(screen.getByTestId('close-confirm-cancel'));
	expect(screen.getByTestId('close-confirm')).toHaveAttribute('data-open', 'false');
	expect(deleteMock).not.toHaveBeenCalled();
	expect(sideState.closeSide).not.toHaveBeenCalled();
});

it('勾选跳过确认后直接删除（无弹窗）', async () => {
	skipMock.mockImplementation(() => true);
	sideState.tabs = [makeTab('side-t1')];
	mountArea();
	fireEvent.click(screen.getByTestId('inst-close-side-t1'));
	await waitFor(() => {
		expect(deleteMock).toHaveBeenCalledWith(fakeShell, 'side-t1');
	});
	expect(screen.getByTestId('close-confirm')).toHaveAttribute('data-open', 'false');
	expect(sideState.closeSide).toHaveBeenCalledWith('side-t1');
});

it('删除失败仍从界面移除并复位弹窗', async () => {
	deleteMock.mockImplementation(() => Promise.reject(new Error('rpc')));
	sideState.tabs = [makeTab('side-t1')];
	mountArea();
	fireEvent.click(screen.getByTestId('inst-close-side-t1'));
	fireEvent.click(screen.getByTestId('close-confirm-ok'));
	await waitFor(() => {
		expect(sideState.closeSide).toHaveBeenCalledWith('side-t1');
	});
	expect(screen.getByTestId('close-confirm')).toHaveAttribute('data-busy', 'false');
	expect(screen.getByTestId('close-confirm')).toHaveAttribute('data-open', 'false');
});

it('多个 Tab 按激活态联动渲染实例', () => {
	sideState.tabs = [makeTab('side-t1'), makeTab('side-t2')];
	sideState.activeId = 'side-t2';
	mountArea();
	expect(screen.getByTestId('inst-side-t1')).toHaveAttribute('data-active', 'false');
	expect(screen.getByTestId('inst-side-t2')).toHaveAttribute('data-active', 'true');
	fireEvent.click(screen.getByTestId('tabs-select-side-t1'));
	expect(sideState.setActive).toHaveBeenCalledWith('side-t1');
});

it('useSideConversations 绑定当前主线程并注入快捷键开关', () => {
	sideState.canOpenMore = false;
	mountArea();
	expect(screen.getByTestId('tabs-create')).toBeInTheDocument();
	expect(useSideMock).toHaveBeenCalledWith('main-1', expect.objectContaining({ onToggleFocus: expect.any(Function) }));
});
