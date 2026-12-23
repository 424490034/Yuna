/** 侧边对话面板：消息渲染 / 摘要回传 / composer 发送接线 */
import { cleanup, fireEvent, render, screen, waitFor, act } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { SideConversationPanel } from '../SideConversationPanel';
import { composerSegmentsStore } from '../../../../../../../agent-chat/src/utils/composerStore';
import type { ComposerSegment } from '../../../../../../../agent-chat/src/utils/composerSegments';
import type { ComposerActionsValue } from '../../../../../../../agent-chat/src/components/shell/ComposerActionsContext';
import type { ChatMessage, SideConversationTab } from '../../../../../../../agent-chat/src/types/threadTypes';
import type { SideConversationChatApi } from '../../../hooks/sideConversationChat/useSideConversationChat';
import type { UserModelEntry } from '../../../../../../../agent-chat/src/utils/modelCatalog';

/** Context 探针暂存位（模块工厂内写入，测试断言读取） */
const actionsHolder = globalThis as { __sideComposerActions?: ComposerActionsValue };

// info 沉重子树打桩：ChatComposer 桩渲染 topSlot（摘要按钮）并经真实 Context 捕获动作集
jest.mock('../../../../../../../agent-chat/src/components/panel/ChatComposer', () => {
	const React = jest.requireActual('react');
	const { ComposerActionsContext } = jest.requireActual('../../../../../../../agent-chat/src/components/shell/ComposerActionsContext');
	return {
		ChatComposer: jest.fn((props: { topSlot?: React.ReactNode }) => {
			const actions = React.useContext(ComposerActionsContext);
			actionsHolder.__sideComposerActions = actions;
			return <div data-testid="side-composer-stub">{props.topSlot}</div>;
		}),
	};
});
jest.mock('../../../../../../../agent-chat/src/components/panel/ChatMarkdown', () => ({
	ChatMarkdown: jest.fn(({ content, thinking }) => (
		<div data-testid="chat-markdown" data-content={content} data-thinking={thinking ?? ''} />
	)),
}));
jest.mock('../../../../../../../agent-chat/src/components/panel/ComposerOverlaysMount', () => ({
	ComposerOverlaysMount: jest.fn(() => null),
}));
jest.mock('../../../../../../../agent-chat/src/components/panel/ModelPickerPopover', () => ({
	ModelPickerPopover: jest.fn(({ open, selectedId, onSelectModel }) =>
		open ? (
			<div data-testid="model-picker" data-selected={selectedId}>
				<button type="button" data-testid="pick-model-b" onClick={() => onSelectModel('model-b')} />
			</div>
		) : null
	),
}));
jest.mock('../../../../../../../agent-chat/src/apis/sideConversationApi', () => ({
	generateSideSummary: jest.fn(),
}));
import { generateSideSummary } from '../../../../../../../agent-chat/src/apis/sideConversationApi';
import { ChatComposer } from '../../../../../../../agent-chat/src/components/panel/ChatComposer';

const ComposerMock = ChatComposer as unknown as jest.Mock;
const generateSideSummaryMock = generateSideSummary as jest.Mock;

/** 标准 Tab 数据 */
const baseTab: SideConversationTab = {
	threadId: 'side-t1',
	title: '支线一',
	createdAt: 1000,
};

/** 模型目录桩 */
const modelEntries: UserModelEntry[] = [
	{ id: 'model-a', providerId: 'p', displayName: '模型甲', requestName: 'model-a' },
	{ id: 'model-b', providerId: 'p', displayName: '模型乙', requestName: 'model-b' },
];

/** 会话控制面桩 */
function makeChatApi(overrides: Partial<SideConversationChatApi> = {}): SideConversationChatApi {
	const send = jest.fn(() => Promise.resolve());
	const stop = jest.fn(() => Promise.resolve());
	const editResend = jest.fn(() => Promise.resolve());
	const continueTurn = jest.fn(() => Promise.resolve());
	const reload = jest.fn(() => Promise.resolve());
	return {
		messages: [],
		liveStream: {
			text: '',
			thinking: '',
			toolPreview: null,
			blocks: { blocks: [] },
		},
		isStreaming: false,
		streamStartedAt: null,
		send: send as unknown as SideConversationChatApi['send'],
		editResend: editResend as unknown as SideConversationChatApi['editResend'],
		continueTurn: continueTurn as unknown as SideConversationChatApi['continueTurn'],
		reload: reload as unknown as SideConversationChatApi['reload'],
		stop: stop as unknown as SideConversationChatApi['stop'],
		...overrides,
	};
}

/** 历史消息桩 */
function makeMessages(): ChatMessage[] {
	return [
		{ id: 'm-u1', role: 'user', content: '帮我看下这段' },
		{ id: 'm-a1', role: 'assistant', content: '好的，结论如下', thinking: '先梳理上下文' },
	];
}

const onSelectModelMock = jest.fn();
const onCloseMock = jest.fn();
const onSummaryInsertMock = jest.fn();
const onNewThreadMock = jest.fn();

/** 挂载面板 */
function mountPanel(props: {
	tab?: SideConversationTab;
	chat?: SideConversationChatApi;
	onSummaryInsert?: (summary: string) => void;
	selectedModelId?: string;
} = {}) {
	return render(
		<I18nProvider>
			<SideConversationPanel
				tab={props.tab ?? baseTab}
				chat={props.chat ?? makeChatApi()}
				composerScope="side:side-t1"
				modelEntries={modelEntries}
				selectedModelId={props.selectedModelId ?? 'model-a'}
				onSelectModel={onSelectModelMock}
				onClose={onCloseMock}
				onSummaryInsert={props.onSummaryInsert ?? onSummaryInsertMock}
				onNewThread={onNewThreadMock}
				shell={undefined}
			/>
		</I18nProvider>,
	);
}

beforeEach(() => {
	// info 仅清空调用记录，保留模块工厂内联实现（ChatComposer/ChatMarkdown 等桩）
	jest.clearAllMocks();
	// info 清空本作用域残留草稿，保证用例互不串扰
	composerSegmentsStore.forScope('side:side-t1').setMain([]);
});

afterEach(() => {
	cleanup();
});

it('渲染标题、上下文标签与消息列表（用户气泡 / 助手 ChatMarkdown）', () => {
	const chat = makeChatApi({ messages: makeMessages() });
	mountPanel({ chat });
	expect(screen.getByText('支线一')).toBeInTheDocument();
	expect(screen.getByText('来自主对话')).toBeInTheDocument();
	expect(screen.getByText('帮我看下这段')).toBeInTheDocument();
	// info user 气泡与主对话同口径：外壳为 conversation-shared UserMessageBubble（ref-msg-user 类）
	expect(screen.getByText('帮我看下这段').closest('button')).toHaveClass('ref-msg-user');
	const markdowns = screen.getAllByTestId('chat-markdown');
	expect(markdowns).toHaveLength(1);
	expect(markdowns[0]?.dataset.content).toBe('好的，结论如下');
	expect(markdowns[0]?.dataset.thinking).toBe('先梳理上下文');
	// info assistant 正文外壳与主对话同口径：conversation-shared AssistantMessageBody
	expect(markdowns[0]?.closest('.ref-msg-assistant-body')).not.toBeNull();
});

it('用户消息带 parts 时按技能标签渲染，不展示裸 ./slug 文本', () => {
	const chat = makeChatApi({
		messages: [
			{
				id: 'm-u1',
				role: 'user',
				content: './dynamic-ui 帮我看下',
				parts: [
					{ kind: 'skill_invoke', slug: 'dynamic-ui', name: '动态可视化' },
					{ kind: 'text', text: ' 帮我看下' },
				],
			},
		],
	});
	mountPanel({ chat });
	expect(screen.getByText('动态可视化')).toBeInTheDocument();
	expect(screen.queryByText('./dynamic-ui 帮我看下')).toBeNull();
});

it('持久化消息渲染操作栏（复制/重试本轮可用）', () => {
	const chat = makeChatApi({
		messages: [
			{ id: 'm-u1', role: 'user', content: '问题' },
			{ id: 'm-a1', role: 'assistant', content: '回答' },
		],
	});
	mountPanel({ chat });
	expect(screen.getAllByRole('button', { name: '复制' }).length).toBeGreaterThan(0);
	expect(screen.getAllByRole('button', { name: '重试本轮' }).length).toBeGreaterThan(0);
});

it('空会话渲染空态文案', () => {
	mountPanel();
	expect(screen.getByText('侧边对话')).toBeInTheDocument();
	expect(screen.getByText('围绕主对话开辟一条支线：不影响主对话上下文，讨论完可把结论带回。')).toBeInTheDocument();
});

it('起始上下文注入消息不渲染为用户气泡，仍保持空态', () => {
	const chat = makeChatApi({
		messages: [
			{
				id: 'ctx-1',
				role: 'user',
				content: '注入的父线程上下文摘要',
				meta: { sideContext: true },
			},
		],
	});
	mountPanel({ chat });
	expect(screen.queryByText('注入的父线程上下文摘要')).toBeNull();
	expect(document.querySelector('.ref-msg-user')).toBeNull();
	expect(screen.getByText('侧边对话')).toBeInTheDocument();
});

it('摘要按钮成功：结果回传主输入框并展示成功状态', async () => {
	generateSideSummaryMock.mockResolvedValue('进展摘要');
	mountPanel();
	fireEvent.click(screen.getByRole('button', { name: '总结并带回主对话' }));
	await waitFor(() => expect(onSummaryInsertMock).toHaveBeenCalledWith('进展摘要'));
	expect(screen.getByText('摘要已填入主对话输入框')).toBeInTheDocument();
});

it('摘要失败：展示失败状态且不回传', async () => {
	generateSideSummaryMock.mockRejectedValue(new Error('side-summary-failed'));
	mountPanel();
	fireEvent.click(screen.getByRole('button', { name: '总结并带回主对话' }));
	await waitFor(() => expect(screen.getByText('摘要生成失败，请重试')).toBeInTheDocument());
	expect(onSummaryInsertMock).not.toHaveBeenCalled();
});

it('摘要空内容：展示无内容状态', async () => {
	generateSideSummaryMock.mockRejectedValue(new Error('no-content'));
	mountPanel();
	fireEvent.click(screen.getByRole('button', { name: '总结并带回主对话' }));
	await waitFor(() => expect(screen.getByText('当前对话还没有可总结的内容')).toBeInTheDocument());
	expect(onSummaryInsertMock).not.toHaveBeenCalled();
});

it('摘要请求期间按钮禁用（loading 门控）', async () => {
	let resolveSummary!: (value: string) => void;
	generateSideSummaryMock.mockReturnValue(
		new Promise((resolve) => {
			resolveSummary = resolve;
		}),
	);
	mountPanel();
	fireEvent.click(screen.getByRole('button', { name: '总结并带回主对话' }));
	expect(screen.getByRole('button', { name: '正在生成摘要...' })).toBeDisabled();
	await act(async () => {
		resolveSummary('S');
	});
	// info 等待异步状态收敛，避免 act 警告
	await waitFor(() => expect(onSummaryInsertMock).toHaveBeenCalledWith('S'));
});

it('composer 发送：读取作用域片段 → wire 文本 → 清空 → chat.send', async () => {
	const send = jest.fn(() => Promise.resolve());
	mountPanel({ chat: makeChatApi({ send: send as unknown as SideConversationChatApi['send'] }) });
	const segments: ComposerSegment[] = [
		{ id: 's1', kind: 'text', text: '帮我看下这段' },
	];
	composerSegmentsStore.forScope('side:side-t1').setMain(segments);
	await act(async () => {
		actionsHolder.__sideComposerActions?.onSend();
	});
	expect(send).toHaveBeenCalledWith('帮我看下这段', { segments });
	expect(composerSegmentsStore.forScope('side:side-t1').getMain()).toHaveLength(0);
});

it('composer 中止：经 Context onAbort 调用 chat.stop', async () => {
	const stop = jest.fn(() => Promise.resolve());
	mountPanel({ chat: makeChatApi({ stop: stop as unknown as SideConversationChatApi['stop'] }) });
	await act(async () => {
		await actionsHolder.__sideComposerActions?.onAbort();
	});
	expect(stop).toHaveBeenCalledTimes(1);
});

it('composer Context 动作接线：onNewThread / awaitingReply', () => {
	const chat = makeChatApi({ isStreaming: true });
	mountPanel({ chat });
	expect(actionsHolder.__sideComposerActions).toMatchObject({
		onNewThread: expect.any(Function),
	});
	// info awaitingReply 通过 ChatComposer props 透传
	const composerProps = ComposerMock.mock.calls.at(-1)?.[0] as { awaitingReply: boolean };
	expect(composerProps.awaitingReply).toBe(true);
});

it('模型选择器打开后选择模型回调生效', async () => {
	mountPanel();
	const composerProps = ComposerMock.mock.calls.at(-1)?.[0] as {
		setModelPickerOpen: (open: boolean) => void;
	};
	await act(async () => {
		composerProps.setModelPickerOpen(true);
	});
	expect(screen.getByTestId('model-picker')).toHaveAttribute('data-selected', 'model-a');
	fireEvent.click(screen.getByTestId('pick-model-b'));
	expect(onSelectModelMock).toHaveBeenCalledWith('model-b');
});
