/**
 * AgentChatPanel 模型选择浮层契约：
 * 传入 onModelChange 时点击模型胶囊打开浮层、选择模型回调、浮层挂载在 .yuna-scope；
 * 未传 onModelChange 时保持 IDE 既有行为（不渲染面板内浮层）。
 */
import { createRef, useMemo, useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { AgentChatPanel, type AgentChatPanelProps } from '../../../../../../../agent-chat/src/components/panel/AgentChatPanel';
import { createTranslate, I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import type { ModelPickerItem } from '../../../../../../../agent-chat/src/components/menus/ModelPickerDropdown';
import type { ModelPickerOptionsCapability } from '../../../../../../../agent-chat/src/components/panel/ModelPickerPopover';
import { PLUGIN_MODEL_GROUP } from '../../../../../../../agent-chat/src/utils/modelSelectorIndex';

// info 富输入依赖 react-dom/server，与模型浮层契约无关，替换为空壳
jest.mock('../../../../../../../agent-chat/src/components/panel/ComposerRichInput', () => ({
	ComposerRichInput: () => <div data-testid="composer-rich-input" />,
}));
// info DEV 日志判定依赖 import.meta，Jest 无法解析，直接关闭
jest.mock('../../../../../../../agent-chat/src/components/panel/devEnv', () => ({ isDevEnv: false }));
jest.mock('../../../../../../../agent-chat/src/utils/debugLog', () => ({ debugLog: () => undefined }));
// info pretext 依赖 ESM 文本测量包，jsdom 下不需要真实排版
jest.mock('../../../../../../../agent-chat/src/utils/pretextLayout', () => ({
	estimateAtMenuContentHeightPx: () => 100,
}));
jest.mock('../../../../../../../agent-chat/src/components/panel/ChatMarkdown', () => ({ ChatMarkdown: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/ChangeReviewBar', () => ({ ChangeReviewBar: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/ChangeSummaryBar', () => ({ ChangeSummaryBar: () => null }));
// info 团队/文件图标依赖资源清单或 react-dom/server，与模型浮层无关
jest.mock('../../../../../../../agent-chat/src/components/panel/TeamPlanReviewPanel', () => ({ TeamPlanReviewPanel: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/TeamPlanRevisionCard', () => ({ TeamPlanRevisionCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/common/TeamRoleAvatar', () => ({ TeamRoleAvatar: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/common/fileTypeIcons', () => ({
	FileTypeIcon: () => null,
	fileTypeIconHtmlForRelPath: () => '',
	isRasterImageRelPath: () => false,
}));
// info 面板子视图各自订阅 store/网络，替换为空
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentChatAcpBadge', () => ({ AgentChatAcpBadge: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentChatAcpStream', () => ({ AgentChatAcpStream: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentChatAcpPermissionCard', () => ({ AgentChatAcpPermissionCard: () => null }));
	jest.mock('../../../../../../../agent-chat/src/components/panel/AgentChatAcpElicitationCard', () => ({ AgentChatAcpElicitationCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentChatAcpQueueBar', () => ({ AgentChatAcpQueueBar: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentChatAcpStatusCard', () => ({ AgentChatAcpStatusCard: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentChatUsageBar', () => ({ AgentChatUsageBar: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/services/ServiceListPanel', () => ({ ServiceListMount: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/ComposerGitBranchRow', () => ({ ComposerGitBranchRow: () => null }));
// info 壳上下文与流式 store：测试只关心模型浮层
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

// info 模型选择项：第二个用于验证切换
const MODEL_ITEMS: ModelPickerItem[] = [
	{ id: 'model-1', label: 'Model 1', description: '第一个模型' },
	{ id: 'model-2', label: 'Model 2', description: '第二个模型' },
];

/** 构造面板必填 props：模型浮层测试不关心业务回调，统一空实现 */
function buildPanelProps(): AgentChatPanelProps {
	const noop = () => undefined;
	const divRef = () => createRef<HTMLDivElement>();
	return {
		t: createTranslate('zh-CN'), hasConversation: true, persistedMessages: [],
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

// info 面板桩：由宿主控制 modelPickerOpen，模拟 yunaPanel 的受控浮层状态
interface HarnessProps {
	items: ModelPickerItem[];
	defaultModel: string;
	onModelChange?: (modelId: string) => void;
	// info 模型编辑能力（传入后浮层展示「编辑」入口）
	modelOptions?: ModelPickerOptionsCapability;
}

function ModelPickerHarness({ items, defaultModel, onModelChange, modelOptions }: HarnessProps) {
	const [modelPickerOpen, setModelPickerOpen] = useState(false);
	const base = useMemo(() => buildPanelProps(), []);
	const sharedComposerProps = useMemo(
		() => ({ ...base.sharedComposerProps, modelPickerOpen, setModelPickerOpen }),
		[base.sharedComposerProps, modelPickerOpen]
	);
	return (
		<AgentChatPanel
			{...base}
			sharedComposerProps={sharedComposerProps}
			defaultModel={defaultModel}
			modelPickerItems={items}
			onModelChange={onModelChange}
			modelOptions={modelOptions}
		/>
	);
}

// info 渲染面板并包裹 yuna 作用域：浮层容器断言依赖真实 .yuna-scope
function renderPanel(harness: HarnessProps) {
	return render(
		<div className="yuna-scope">
			<I18nProvider>
				<ModelPickerHarness {...harness} />
			</I18nProvider>
		</div>
	);
}

describe('AgentChatPanel 模型选择浮层', () => {
	it('点击模型胶囊在 .yuna-scope 内渲染浮层，选择模型触发回调并关闭', () => {
		const onModelChange = jest.fn();
		const { container } = renderPanel({
			items: MODEL_ITEMS,
			defaultModel: 'model-1',
			onModelChange,
		});

		fireEvent.click(container.querySelector('.ref-model-pill')!);
		const popover = screen.getByTestId('model-picker-popover');
		expect(popover).toBeTruthy();
		expect(container.querySelector('.yuna-scope')?.contains(popover)).toBe(true);

		// info 当前模型高亮
		expect(screen.getByRole('option', { name: /Model 1/ }).getAttribute('aria-selected')).toBe('true');

		fireEvent.click(screen.getByRole('option', { name: /Model 2/ }));
		expect(onModelChange).toHaveBeenCalledWith('model-2');
		expect(screen.queryByTestId('model-picker-popover')).toBeNull();
	});

	it('无模型时浮层展示空态提示，仍挂载在 .yuna-scope 内', () => {
		const { container } = renderPanel({ items: [], defaultModel: '', onModelChange: jest.fn() });

		fireEvent.click(container.querySelector('.ref-model-pill')!);

		const popover = screen.getByTestId('model-picker-popover');
		// info 空态使用专用文案：指向已存在的模型胶囊与设置页，不引导点击不存在的「添加模型」
		expect(popover.querySelector('.ref-model-dd-empty-text')?.textContent).toBe(
			createTranslate('zh-CN')('app.noModelSelected')
		);
		expect(popover.textContent).not.toContain('添加模型');
		expect(popover.querySelectorAll('[role="option"]')).toHaveLength(0);
		expect(container.querySelector('.yuna-scope')?.contains(popover)).toBe(true);
	});

	it('打开后聚焦首个选项，方向键切换并用 Enter 完成选择', () => {
		const onModelChange = jest.fn();
		const { container } = renderPanel({
			items: MODEL_ITEMS,
			defaultModel: 'model-1',
			onModelChange,
		});

		fireEvent.click(container.querySelector('.ref-model-pill')!);
		const options = screen.getAllByRole('option');
		expect(document.activeElement).toBe(options[0]);

		fireEvent.keyDown(options[0]!, { key: 'ArrowDown' });
		expect(document.activeElement).toBe(options[1]);

		fireEvent.keyDown(options[1]!, { key: 'Enter' });
		expect(onModelChange).toHaveBeenCalledWith('model-2');
		expect(screen.queryByTestId('model-picker-popover')).toBeNull();
	});

	it('传入 modelOptions 时「编辑」展开选项面板并回写开关，返回后回到模型列表', () => {
		const onMultimodalChange = jest.fn();
		const onMaxContextChange = jest.fn();
		const modelOptions: ModelPickerOptionsCapability = {
			getThinkingLevel: () => 'high',
			onThinkingLevelChange: jest.fn(),
			getMaxContext: () => false,
			onMaxContextChange,
			getMultimodal: () => false,
			onMultimodalChange,
		};
		const { container } = renderPanel({
			items: MODEL_ITEMS,
			defaultModel: 'model-1',
			onModelChange: jest.fn(),
			modelOptions,
		});

		fireEvent.click(container.querySelector('.ref-model-pill')!);
		// info 第一行「编辑」进入选项面板
		fireEvent.click(container.querySelector('.ref-model-dd-edit')!);
		expect(container.querySelector('.ref-model-dd-inner')).toBeNull();
		expect(container.querySelector('.ref-model-opts-toggle-row')).toBeTruthy();

		// info 多模态开关位于第二个 switchblock，写入当前编辑模型
		const switches = container.querySelectorAll('[role="switch"]');
		fireEvent.click(switches[1]!);
		expect(onMultimodalChange).toHaveBeenCalledWith('model-1', true);

		// info 返回模型列表
		fireEvent.click(container.querySelector('.ref-model-opts-collapse')!);
		expect(container.querySelector('.ref-model-dd-inner')).toBeTruthy();
	});

	it('插件模型行同样可选中并编辑多模态/更大上下文开关', () => {
		const onModelChange = jest.fn();
		const onMultimodalChange = jest.fn();
		const onMaxContextChange = jest.fn();
		const modelOptions: ModelPickerOptionsCapability = {
			getThinkingLevel: () => 'high',
			onThinkingLevelChange: jest.fn(),
			getMaxContext: () => false,
			onMaxContextChange,
			getMultimodal: () => false,
			onMultimodalChange,
		};
		const { container } = renderPanel({
			items: [
				MODEL_ITEMS[0]!,
				{ id: 'plm-acme:m1', label: 'Plugin Model', description: '', providerLabel: 'Acme', group: PLUGIN_MODEL_GROUP },
			],
			defaultModel: 'model-1',
			onModelChange,
			modelOptions,
		});

		fireEvent.click(container.querySelector('.ref-model-pill')!);
		const pluginRow = screen.getByRole('option', { name: /Plugin Model/ });
		expect(pluginRow.getAttribute('aria-disabled')).toBeNull();
		fireEvent.click(pluginRow);
		expect(onModelChange).toHaveBeenCalledWith('plm-acme:m1');

		// info 重新打开并编辑插件模型：多模态与更大上下文开关均写入该插件条目 id
		fireEvent.click(container.querySelector('.ref-model-pill')!);
		const pluginRowAgain = screen.getByRole('option', { name: /Plugin Model/ });
		fireEvent.click(pluginRowAgain.querySelector('.ref-model-dd-edit')!);
		const switches = container.querySelectorAll('[role="switch"]');
		fireEvent.click(switches[1]!);
		expect(onMultimodalChange).toHaveBeenCalledWith('plm-acme:m1', true);
		fireEvent.click(switches[2]!);
		expect(onMaxContextChange).toHaveBeenCalledWith('plm-acme:m1', true);
	});

	it('未传 onModelChange 时点击胶囊不渲染面板内浮层（IDE 既有行为不变）', () => {
		const { container } = renderPanel({ items: MODEL_ITEMS, defaultModel: 'model-1' });

		fireEvent.click(container.querySelector('.ref-model-pill')!);

		expect(screen.queryByTestId('model-picker-popover')).toBeNull();
	});
});

