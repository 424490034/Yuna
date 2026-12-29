/**
 * AgentChatPanel 四个通用插槽契约：
 * headerExtra / aboveMessages / senderPrefix / footer 分别落在预期容器内；
 * 未传宿主插槽时不渲染宿主扩展节点；会话信息入口位于每条助手消息操作栏。
 */
import { createRef } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AgentChatPanel, type AgentChatPanelProps } from '../../../../../../../agent-chat/src/components/panel/AgentChatPanel';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import type { ChatMessage } from '../../../../../../../agent-chat/src/types/threadTypes';

jest.mock('../../../../../../../agent-chat/src/apis/voice', () => ({
	...jest.requireActual('../../../../../../../agent-chat/src/apis/voice'),
	useSpeakVoice: () => [{}, jest.fn().mockResolvedValue({ data: { ok: true } })],
	useStopVoice: () => [{}, jest.fn().mockResolvedValue({ data: { ok: true } })],
}));

// 富输入依赖 react-dom/server，与插槽契约无关，替换为空壳
jest.mock('../../../../../../../agent-chat/src/components/panel/ComposerRichInput', () => ({
	ComposerRichInput: () => <div data-testid="composer-rich-input" />,
}));
// DEV 日志判定/日志器：Jest（CJS）不可解析 import.meta，直接置为关闭
jest.mock('../../../../../../../agent-chat/src/components/panel/devEnv', () => ({ isDevEnv: false }));
jest.mock('../../../../../../../agent-chat/src/utils/debugLog', () => ({ debugLog: () => undefined }));
// info pretext 依赖 ESM 文本测量包，jsdom 下不需要真实排版
jest.mock('../../../../../../../agent-chat/src/utils/pretextLayout', () => ({
	estimateAtMenuContentHeightPx: () => 100,
}));
jest.mock('../../../../../../../agent-chat/src/components/panel/ChatMarkdown', () => ({ ChatMarkdown: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/ChangeReviewBar', () => ({ ChangeReviewBar: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/ChangeSummaryBar', () => ({ ChangeSummaryBar: () => null }));
// 文件图标依赖 react-dom/server（当前测试环境缺 MessageChannel），与插槽契约无关
jest.mock('../../../../../../../agent-chat/src/components/common/fileTypeIcons', () => ({
	FileTypeIcon: () => null,
	fileTypeIconHtmlForRelPath: () => '',
	isRasterImageRelPath: () => false,
}));
// 面板子视图各自订阅 store/网络，插槽测试无关，替换为空
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentChatAcpBadge', () => ({ AgentChatAcpBadge: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentChatAcpStream', () => ({ AgentChatAcpStream: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentChatAcpPermissionCard', () => ({ AgentChatAcpPermissionCard: () => null }));
	jest.mock('../../../../../../../agent-chat/src/components/panel/AgentChatAcpElicitationCard', () => ({ AgentChatAcpElicitationCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentChatAcpQueueBar', () => ({ AgentChatAcpQueueBar: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentChatAcpStatusCard', () => ({ AgentChatAcpStatusCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentChatUsageBar', () => ({ AgentChatUsageBar: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/services/ServiceListPanel', () => ({ ServiceListMount: () => null }));
// 输入区底部控件行订阅壳 Git/Settings 上下文，与插槽位置无关；保留可查询标记校验挂载位置
jest.mock('../../../../../../../agent-chat/src/components/panel/ComposerGitBranchRow', () => ({
	ComposerGitBranchRow: () => <div data-testid="composer-git-branch-row" />,
}));
// 壳上下文与流式 store：测试只关心插槽位置
jest.mock('../../../../../../../agent-chat/src/components/shell/appShellContexts', () => ({
	...jest.requireActual('../../../../../../../agent-chat/src/components/shell/appShellContexts'),
	useAppShellChromeCore: () => ({
		shell: undefined,
		t: (key: string) => key,
		setLocale: () => undefined,
		locale: 'zh-CN',
	}),
	useAppShellGitMeta: () => ({ gitStatusOk: false }),
	useAppShellGitFiles: () => ({ gitChangedPaths: [], diffPreviews: {} }),
	useAppShellSettings: () => ({ agentCustomization: {} }),
}));
jest.mock('../../../../../../../agent-chat/src/utils/streamingStore', () => ({
	useStreaming: () => '',
	useStreamingThinking: () => '',
	useStreamingToolPreview: () => null,
	useLiveAssistantBlocks: () => ({ blocks: [] }),
	useThinkingTick: () => 0,
	useLiveAssistantActive: () => false,
	useLiveAssistantTodos: () => [],
}));

/** 构造面板必填 props：插槽测试不关心业务回调，统一空实现 */
function buildPanelProps(): AgentChatPanelProps {
	const noop = () => undefined;
	const divRef = () => createRef<HTMLDivElement>();
	return {
		t: (key: string) => key, hasConversation: true, persistedMessages: [],
		messagesThreadId: 'thread-1', currentId: 'thread-1',
		messagesViewportRef: divRef(), messagesTrackRef: divRef(), inlineResendRootRef: divRef(),
		onMessagesScroll: noop, awaitingReply: false,
		streamStartedAtRef: createRef<number>(), firstTokenAtRef: createRef<number>(),
		thoughtSecondsByThread: {}, lastTurnUsage: null,
		composerMode: 'ask', workspace: null, workspaceBasename: '', knownSlashCommands: [],
		revertedFiles: new Set<string>(), revertedChangeKeys: new Set<string>(),
		resendFromUserIndex: null, composerSendReady: false,
		sharedComposerProps: {
			canSendReady: false,
			composerRichHeroRef: divRef(), composerRichBottomRef: divRef(), composerRichInlineRef: divRef(),
			plusAnchorHeroRef: divRef(), plusAnchorBottomRef: divRef(), plusAnchorInlineRef: divRef(),
			modelPillHeroRef: divRef(), modelPillBottomRef: divRef(), modelPillInlineRef: divRef(),
			composerMode: 'ask', hasConversation: true,
			composerPlaceholder: 'placeholder', followUpComposerPlaceholder: 'placeholder',
			plusMenuOpen: false, modelPickerOpen: false, modelPillLabel: 'model',
			awaitingReply: false, resendFromUserIndex: null,
			composerGitBranchAnchorRef: createRef<HTMLButtonElement>(),
			setPlusMenuAnchorSlot: noop, setModelPickerOpen: noop, setPlusMenuOpen: noop,
			setModelPickerAnchorSlot: noop, onAbort: noop, onSend: noop, onNewThread: noop,
			onExplorerOpenFile: noop, onPickImages: noop, imageUploadSupported: false, pickingImages: false,
			persistComposerAttachments: async () => [], syncComposerOverlays: noop,
			setResendFromUserIndex: noop, setInlineResendSegments: noop,
			slashCommandKeyDown: () => false, atMentionKeyDown: () => false, urlCompletionKeyDown: () => false,
		},
		onStartInlineResend: noop, onOpenWorkspaceFile: noop, onOpenAgentConversationFile: noop, onRunCommand: noop,
		pendingAgentPatches: [], agentReviewBusy: false,
		onApplyAgentPatchOne: noop, onApplyAgentPatchesAll: noop, onDiscardAgentReview: noop,
		planQuestion: null, onPlanQuestionSubmit: noop, onPlanQuestionSkip: noop,
		userInputRequest: null, onUserInputSubmit: async () => undefined,
		wizardPending: null, setWizardPending: noop,
		executeSkillCreatorSend: noop, executeRuleWizardSend: noop, executeSubagentWizardSend: noop,
		mistakeLimitRequest: null, respondMistakeLimit: noop,
		firstChunkGateRequest: null, respondFirstChunkGate: noop,
		agentPlanEffectivePlan: null, editorPlanReviewDismissed: false,
		planFileRelPath: null, planFilePath: null, defaultModel: '',
		modelPickerItems: [], planReviewIsBuilt: false,
		onPlanBuild: noop, onPlanReviewClose: noop, onPlanTodoToggle: noop,
		toolApprovalRequest: null, respondToolApproval: noop,
		cfgApprovalRequest: null, respondCfgApproval: noop, cfgApprovalSubmitting: false,
		dismissedFiles: new Set<string>(), snapshotPaths: new Set<string>(), revertableSnapshotPaths: new Set<string>(),
		revertNotice: null, onDismissRevertNotice: noop,
		onKeepTurnEdits: async () => 0, onRevertTurnEdits: async () => 0, turnReviewBusy: false,
		onOpenAiChangesTurn: noop, onKeepFileEdit: noop, onRevertFileEdit: noop,
		showScrollToBottomButton: false, scrollMessagesToBottom: noop, scheduleMessagesScrollToBottom: noop,
		agentPlanSummaryCard: null, teamSession: null, onSelectTeamExpert: noop,
		agentSession: null, onSelectAgentSession: noop,
		onTeamPlanApprove: noop, onTeamPlanReject: noop, onChatPanelDropFiles: async () => undefined,
	};
}

/** 渲染面板：layout 与空态可切换，默认 editor-rail 有会话 */
function renderPanel(
	slots: Partial<AgentChatPanelProps> = {},
	layout: 'agent-center' | 'editor-rail' = 'editor-rail',
	hasConversation = true
) {
	return render(
		<I18nProvider>
			<AgentChatPanel layout={layout} {...buildPanelProps()} hasConversation={hasConversation} {...slots} />
		</I18nProvider>
	);
}

it('editor-rail 有会话：四个插槽分别落入预期容器', () => {
	renderPanel({
		headerExtra: <span>SLOT-HEADER</span>,
		senderPrefix: <span>SLOT-PREFIX</span>,
		aboveMessages: <span>SLOT-ABOVE</span>,
		footer: <span>SLOT-FOOTER</span>,
	});
	const headerWrap = screen.getByText('SLOT-HEADER').closest('.ref-chat-header-extra');
	const prefixWrap = screen.getByText('SLOT-PREFIX').closest('.ref-composer-sender-prefix');
	const aboveWrap = screen.getByText('SLOT-ABOVE').closest('.ref-chat-above-messages');
	const footerWrap = screen.getByText('SLOT-FOOTER').closest('.ref-composer-footer');
	expect(headerWrap).not.toBeNull();
	expect(prefixWrap?.closest('.ref-capsule-bar-start')).not.toBeNull();
	// 前缀位于输入栏既有模式胶囊之前
	expect(prefixWrap?.nextElementSibling?.classList.contains('ref-plus-anchor')).toBe(true);
	// 消息区上方条紧邻消息列表之前
	expect(aboveWrap?.nextElementSibling).toBe(document.querySelector('.ref-messages'));
	// footer 位于输入胶囊之后（底部控件行位于二者之间）
	const footerPrev = footerWrap?.previousElementSibling;
	const beforeFooter =
		footerPrev instanceof HTMLElement && footerPrev.dataset.testid === 'composer-git-branch-row'
			? footerPrev.previousElementSibling
			: footerPrev;
	expect(beforeFooter?.classList.contains('ref-capsule')).toBe(true);
});

it('agent-center：headerExtra 与 aboveMessages 位于面板顶部、消息列表之前', () => {
	const { container } = renderPanel(
		{ headerExtra: <span>SLOT-HEADER-AC</span>, aboveMessages: <span>SLOT-ABOVE-AC</span> },
		'agent-center'
	);
	const dropZone = container.querySelector('.ref-chat-drop-zone');
	const headerWrap = screen.getByText('SLOT-HEADER-AC').closest('.ref-chat-header-extra');
	const aboveWrap = screen.getByText('SLOT-ABOVE-AC').closest('.ref-chat-above-messages');
	expect(headerWrap?.parentElement).toBe(dropZone);
	expect(dropZone?.firstElementChild).toBe(headerWrap);
	expect(headerWrap?.nextElementSibling).toBe(aboveWrap);
	expect(aboveWrap?.nextElementSibling).toBe(container.querySelector('.ref-messages'));
});

it('editor-rail 空态：hero 输入区渲染 senderPrefix，header/above 插入点不变', () => {
	const { container } = renderPanel(
		{
			headerExtra: <span>SLOT-HEADER-EMPTY</span>,
			senderPrefix: <span>SLOT-PREFIX-EMPTY</span>,
			aboveMessages: <span>SLOT-ABOVE-EMPTY</span>,
		},
		'editor-rail',
		false
	);
	const body = container.querySelector('.ref-editor-chat-body');
	const headerWrap = screen.getByText('SLOT-HEADER-EMPTY').closest('.ref-chat-header-extra');
	const aboveWrap = screen.getByText('SLOT-ABOVE-EMPTY').closest('.ref-chat-above-messages');
	const prefixWrap = screen.getByText('SLOT-PREFIX-EMPTY').closest('.ref-composer-sender-prefix');
	expect(body?.firstElementChild).toBe(headerWrap);
	expect(headerWrap?.nextElementSibling).toBe(container.querySelector('.ref-editor-rail-context-strip'));
	expect(aboveWrap?.nextElementSibling).toBe(container.querySelector('.ref-editor-rail-message-spring'));
	expect(prefixWrap?.closest('.ref-editor-rail-bar-left')).not.toBeNull();
	expect(prefixWrap?.nextElementSibling?.classList.contains('ref-plus-anchor')).toBe(true);
});

it('不传宿主插槽时不渲染头部扩展，会话信息入口落在每条助手消息操作栏', () => {
	const messages: ChatMessage[] = [
		{ id: 'a-1', role: 'assistant', content: '回复一' },
		{ id: 'a-2', role: 'assistant', content: '回复二' },
	];
	const { container } = renderPanel({ persistedMessages: messages });
	expect(container.querySelector('.ref-chat-header-extra')).toBeNull();
	const triggers = container.querySelectorAll(
		'.ref-msg-actions-row .ref-turn-actions__btn[aria-label="agent.sessionInfo.trigger"]',
	);
	expect(triggers).toHaveLength(2);
	expect(container.querySelector('.ref-chat-above-messages')).toBeNull();
	expect(container.querySelector('.ref-composer-sender-prefix')).toBeNull();
	expect(container.querySelector('.ref-composer-footer')).toBeNull();
	// 既有结构不受影响
	expect(container.querySelector('.ref-messages')).not.toBeNull();
	expect(container.querySelector('.ref-capsule')).not.toBeNull();
});

it('后台任务结果不渲染内联卡片，入口落在后台结果触发的回复操作栏', () => {
	const messages: ChatMessage[] = [
		{ id: 'u-1', role: 'user', content: '开始' },
		{ id: 'a-1', role: 'assistant', content: '普通回复' },
		{
			id: 'u-job',
			role: 'user',
			content: '后台任务输出',
			meta: {
				asyncJob: {
					jobId: 'job-1',
					type: 'bash',
					status: 'completed',
					startTime: 1,
					label: 'pnpm test',
					initiatesTurn: true,
				},
			},
		},
		{ id: 'a-2', role: 'assistant', content: '后台结果回复' },
	];
	const onOpenAsyncJobs = jest.fn();
	const { container } = renderPanel({ persistedMessages: messages, onOpenAsyncJobs });
	expect(container.querySelector('.ref-msg-aside')).toBeNull();
	const triggers = container.querySelectorAll(
		'.ref-msg-actions-row [data-async-job-id="job-1"]',
	);
	expect(triggers).toHaveLength(1);
	fireEvent.click(triggers[0] as HTMLElement);
	expect(onOpenAsyncJobs).toHaveBeenCalledWith('job-1');
});

// editor-rail 有会话：底部控件行与 Agent 页面保持一致
it('editor-rail 有会话渲染底部控件行', () => {
	renderPanel();
	expect(screen.getByTestId('composer-git-branch-row')).not.toBeNull();
});

// editor-rail 空会话：hero 输入区同样渲染底部控件行
it('editor-rail 空会话渲染底部控件行', () => {
	renderPanel({}, 'editor-rail', false);
	expect(screen.getByTestId('composer-git-branch-row')).not.toBeNull();
});

// agent-center：底部控件行保持原行为
it('agent-center 渲染底部控件行', () => {
	renderPanel({}, 'agent-center');
	expect(screen.getByTestId('composer-git-branch-row')).not.toBeNull();
});

it('CUA 首次使用说明不重复渲染通用 ask 表单，普通提问仍保留', () => {
	const firstUseRequest: NonNullable<AgentChatPanelProps['userInputRequest']> = {
		requestId: 'req-first-use',
		agentId: 'ide-agent',
		agentTitle: 'IDE Agent',
		html: '',
		form: { sections: [], fields: [], hidden: [] },
		createdAt: 1,
		questions: [
			{
				id: 'cua-first-use',
				question: 'New feature: computer use',
				detail:
					'DeepSeek Harness can now operate desktop apps for you. You will be asked to approve any app before the agent accesses it, actions run in the background whenever possible without taking over your mouse or keyboard unless you allow it, and pressing Stop in the conversation stops all operations. In Plugins → Computer use, you can turn this feature on or off and configure app permissions and preferences.',
				options: [{ label: 'Got it' }],
			},
		],
	};
	const firstView = renderPanel({ userInputRequest: firstUseRequest });
	expect(firstView.container.querySelector('.ref-ask-form')).toBeNull();
	firstView.unmount();

	const regularView = renderPanel({
		userInputRequest: {
			...firstUseRequest,
			requestId: 'req-regular',
			questions: [{ id: 'cua-first-use', question: '自行输入的问题', options: [{ label: 'Got it' }] }],
		},
	});
	expect(regularView.container.querySelector('.ref-ask-form')).not.toBeNull();
});

// info 语音讨论集成（Task 14）：入口按钮渲染 + 点击开模态；Brief 就绪后消息流尾部出现 Brief 卡
describe('AgentChatPanel 语音讨论集成', () => {
	beforeEach(() => {
		// info VoiceDiscussionModal 的 EditorThemeModal 挂载点
		document.body.innerHTML = '<div id="root"></div>';
	});

	it('输入区渲染语音讨论入口按钮且点击后模态出现', async () => {
		const { container } = renderPanel();
		const entry = container.querySelector<HTMLButtonElement>(
			'[data-role="composer-voice-discussion-btn"]'
		);
		expect(entry).not.toBeNull();
		fireEvent.click(entry as HTMLButtonElement);
		// info 模态挂 #root（异步开窗后容器出现子节点即视为挂载成功）
		await waitFor(() => {
			expect(document.getElementById('root')?.childElementCount).toBeGreaterThan(0);
		});
	});

	it('无会话 hero 输入区同样渲染语音讨论入口按钮', () => {
		const { container } = renderPanel({}, 'editor-rail', false);
		expect(
			container.querySelector('[data-role="composer-voice-discussion-btn"]')
		).not.toBeNull();
	});

	it('持久化的 Brief 消息作为本轮对话内容内联渲染且不占消息流尾部插槽', () => {
		const briefMessages: ChatMessage[] = [
			{ id: 'u-1', role: 'user', content: '先聊聊需求' },
			{
				id: 'b-1',
				role: 'user',
				content: '',
				meta: {
					voiceBrief: {
						sessionId: 'disc-inline-1',
						markdown: '## Design Brief\n\n### 1. 目标与边界\n- 范围说明',
						rootQuestion: '如何展示卡片？',
						changeCount: 0,
						injected: false,
						checkpointPath: '.yuna/discussions/disc-inline-1',
					},
				},
			},
			{ id: 'a-1', role: 'assistant', content: '后续回复' },
		];
		const { container } = renderPanel({ persistedMessages: briefMessages });
		const inlineSlot = container.querySelector('.ref-msg-slot--user.ref-voice-brief-slot');
		expect(inlineSlot).not.toBeNull();
		expect(inlineSlot?.querySelector('.ref-vb-card')).not.toBeNull();
		expect(inlineSlot?.textContent).toContain('范围说明');
		// info 旧的消息流尾部固定插槽不再渲染 Brief
		expect(container.querySelector('[data-content-bottom="true"] .ref-vb-card')).toBeNull();
		// info 卡片消息不渲染为普通用户气泡
		expect(screen.queryByText('先聊聊需求')?.closest('.ref-voice-brief-slot')).toBeNull();
	});
});
