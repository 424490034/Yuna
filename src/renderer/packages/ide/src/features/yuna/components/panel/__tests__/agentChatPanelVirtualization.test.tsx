/**
 * 长会话消息窗口测试：
 * 1. 首次渲染按视口高度预算窗口化，不挂载整段历史，末尾消息始终在窗口内；
 * 2. 追加消息时既有行基于稳定 key 复用同一 DOM 实例；
 * 3. 历史消息正文保持真实绘制，避免 content-visibility 展开造成滚动跳位。
 */
import { createRef } from 'react';
import { render, waitFor } from '@testing-library/react';
import { AgentChatPanel, type AgentChatPanelProps } from '../../../../../../../agent-chat/src/components/panel/AgentChatPanel';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import type { ChatMessage } from '../../../../../../../agent-chat/src/types/threadTypes';

// 富输入依赖 react-dom/server，与本用例无关，替换为空壳
jest.mock('../../../../../../../agent-chat/src/components/panel/ComposerRichInput', () => ({
	ComposerRichInput: () => <div data-testid="composer-rich-input" />,
}));
// DEV 日志判定/日志器：Jest（CJS）不可解析 import.meta，直接置为关闭
jest.mock('../../../../../../../agent-chat/src/components/panel/devEnv', () => ({ isDevEnv: false }));
jest.mock('../../../../../../../agent-chat/src/utils/debugLog', () => ({ debugLog: () => undefined }));
// pretext 依赖 ESM 文本测量包，jsdom 下不需要真实排版
jest.mock('../../../../../../../agent-chat/src/utils/pretextLayout', () => ({
	estimateAtMenuContentHeightPx: () => 100,
	countAgentDiffLinesForPreviewPx: () => 1,
	sliceAgentEditPreviewLines: () => [],
}));
// 消息正文只暴露文本，便于断言挂载窗口与正文绘制状态
jest.mock('../../../../../../../agent-chat/src/components/panel/ChatMarkdown', () => ({
	ChatMarkdown: ({ content }: { content: string }) => <span>{content}</span>,
}));
jest.mock('../../../../../../../agent-chat/src/components/panel/ChangeReviewBar', () => ({ ChangeReviewBar: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/ChangeSummaryBar', () => ({ ChangeSummaryBar: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/TeamPlanReviewPanel', () => ({ TeamPlanReviewPanel: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/TeamPlanRevisionCard', () => ({ TeamPlanRevisionCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/common/TeamRoleAvatar', () => ({ TeamRoleAvatar: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/common/fileTypeIcons', () => ({
	FileTypeIcon: () => null,
	fileTypeIconHtmlForRelPath: () => '',
	isRasterImageRelPath: () => false,
}));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentChatAcpBadge', () => ({ AgentChatAcpBadge: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentChatAcpStream', () => ({ AgentChatAcpStream: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentChatAcpPermissionCard', () => ({ AgentChatAcpPermissionCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentChatAcpElicitationCard', () => ({ AgentChatAcpElicitationCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentChatAcpQueueBar', () => ({ AgentChatAcpQueueBar: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentChatAcpStatusCard', () => ({ AgentChatAcpStatusCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentChatUsageBar', () => ({ AgentChatUsageBar: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/services/ServiceListPanel', () => ({ ServiceListMount: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/ComposerGitBranchRow', () => ({
	ComposerGitBranchRow: () => <div data-testid="composer-git-branch-row" />,
}));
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

// info jsdom 无排版：为消息视口/轨道提供确定的高度，驱动窗口预算计算
let originalClientHeight: PropertyDescriptor | undefined;
let originalScrollHeight: PropertyDescriptor | undefined;
const originalIntersectionObserver = globalThis.IntersectionObserver;

/** 最小 IntersectionObserver 替身：只满足组件挂载，不产生交集回调 */
class NoopIntersectionObserver {
	readonly root: Element | Document | null = null;
	readonly rootMargin = '';
	readonly thresholds: readonly number[] = [];
	observe(): void {}
	unobserve(): void {}
	disconnect(): void {}
	takeRecords(): IntersectionObserverEntry[] {
		return [];
	}
}

beforeAll(() => {
	globalThis.IntersectionObserver =
		NoopIntersectionObserver as unknown as typeof IntersectionObserver;
	originalClientHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
	originalScrollHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollHeight');
	Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
		configurable: true,
		get(this: HTMLElement) {
			return this.classList?.contains('ref-messages') ? 600 : 0;
		},
	});
	Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
		configurable: true,
		get(this: HTMLElement) {
			return this.classList?.contains('ref-messages-track')
				? this.childElementCount * 4000
				: 0;
		},
	});
});

afterAll(() => {
	globalThis.IntersectionObserver = originalIntersectionObserver;
	if (originalClientHeight) {
		Object.defineProperty(HTMLElement.prototype, 'clientHeight', originalClientHeight);
	} else {
		delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientHeight;
	}
	if (originalScrollHeight) {
		Object.defineProperty(HTMLElement.prototype, 'scrollHeight', originalScrollHeight);
	} else {
		delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollHeight;
	}
});

/** 构造面板必填 props：窗口测试不关心业务回调 */
function buildPanelProps(messages: ChatMessage[]): AgentChatPanelProps {
	const noop = () => undefined;
	const divRef = () => createRef<HTMLDivElement>();
	return {
		t: (key: string) => key, hasConversation: messages.length > 0, persistedMessages: messages,
		messagesThreadId: 'thread-1', currentId: 'thread-1',
		messagesViewportRef: divRef(), messagesTrackRef: divRef(), inlineResendRootRef: divRef(),
		onMessagesScroll: noop, awaitingReply: false,
		streamStartedAtRef: createRef<number>(), firstTokenAtRef: createRef<number>(),
		thoughtSecondsByThread: {}, lastTurnUsage: null,
		composerMode: 'ask', workspace: null, workspaceBasename: '', knownSlashCommands: [],
		revertedFiles: new Set<string>(), revertedChangeKeys: new Set<string>(),
		resendFromUserIndex: null,
		composerSendReady: false,
		sharedComposerProps: {
			composerRichHeroRef: divRef(), composerRichBottomRef: divRef(), composerRichInlineRef: divRef(),
			plusAnchorHeroRef: divRef(), plusAnchorBottomRef: divRef(), plusAnchorInlineRef: divRef(),
			modelPillHeroRef: divRef(), modelPillBottomRef: divRef(), modelPillInlineRef: divRef(),
			composerMode: 'ask', hasConversation: messages.length > 0,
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

/** 渲染面板：固定 editor-rail 布局，便于 querySelector 断言行节点 */
function renderPanel(messages: ChatMessage[]) {
	return render(
		<I18nProvider>
			<AgentChatPanel layout="editor-rail" {...buildPanelProps(messages)} />
		</I18nProvider>
	);
}

/** 构造交替的 user/assistant 历史消息 */
function buildHistoryMessages(turnCount: number): ChatMessage[] {
	const messages: ChatMessage[] = [];
	for (let i = 0; i < turnCount; i++) {
		messages.push({ id: `u-${i}`, role: 'user', content: `提问 ${i}` });
		messages.push({ id: `a-${i}`, role: 'assistant', content: `回复 ${i}` });
	}
	return messages;
}

describe('AgentChatPanel 长会话窗口', () => {
	it('首次渲染只挂载预算内历史行，末尾消息仍在窗口内', async () => {
		const messages = buildHistoryMessages(150);
		const { container } = renderPanel(messages);
		const lastIndex = String(messages.length - 1);
		// info 挂载的窗口行数远小于消息总数（不铺满整段历史）
		await waitFor(() => {
			const mounted = container.querySelectorAll('.ref-msg-row-measure[data-msg-index]');
			expect(mounted.length).toBeGreaterThan(0);
			expect(mounted.length).toBeLessThan(60);
		});
		expect(
			container.querySelector(`.ref-msg-row-measure[data-msg-index="${lastIndex}"]`)
		).not.toBeNull();
		expect(
			container.querySelector('.ref-msg-row-measure[data-msg-index="0"]')
		).toBeNull();
	});

	it('历史消息正文保持真实绘制，稳定 key 保证追加消息不重挂载既有行', () => {
		const messages = buildHistoryMessages(2);
		const { container, rerender } = renderPanel(messages);
		const firstRowSelector = '[data-row-id="row-thread-1:ask-msg-u-0"]';
		const firstRow = container.querySelector(firstRowSelector);
		expect(firstRow).not.toBeNull();
		expect(firstRow?.querySelector('.ref-msg-user--lazy')).toBeNull();
		const secondRow = container.querySelector('[data-row-id="row-thread-1:ask-msg-a-0"]');
		expect(secondRow?.querySelector('.ref-msg-assistant-body--lazy')).toBeNull();

		// info 追加一条消息后，既有行仍是同一个 DOM 实例（稳定 key 生效）
		const appended = [...messages, { id: 'u-2', role: 'user' as const, content: '追问' }];
		rerender(
			<I18nProvider>
				<AgentChatPanel layout="editor-rail" {...buildPanelProps(appended)} />
			</I18nProvider>
		);
		expect(container.querySelector(firstRowSelector)).toBe(firstRow);
	});
});
