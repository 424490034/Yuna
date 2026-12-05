/**
 * Harness composer 宿主：装配 ChatComposer（@ 菜单 / 图片上传 / 语音输入 / 语音讨论 / 模型选择）
 * 发送经 segmentsToWireText 序列化后走 POST triggers/human（wire token 由执行器侧解析）
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { ChatComposer } from '../../yuna/components/panel/ChatComposer';
import { ComposerOverlaysMount, type ComposerOverlaysApi } from '../../yuna/components/panel/ComposerOverlaysMount';
import { ModelPickerPopover } from '../../yuna/components/panel/ModelPickerPopover';
import { ComposerActionsProvider, type ComposerActionsValue } from '../../yuna/components/shell/ComposerActionsContext';
import { AppShellChromeCoreProvider, AppShellWorkspaceProvider } from '../../yuna/components/shell/appShellContexts';
import { composerSegmentsStore, type ComposerScope } from '../../yuna/utils/composerStore';
import { segmentsToWireText, segmentsTrimmedEmpty } from '../../yuna/utils/composerSegments';
import { useWorkspaceManager } from '../../yuna/hooks/useWorkspaceManager';
import { useComposerAttachments } from '../../yuna/hooks/useComposerAttachments';
import { useI18n } from '../../yuna/i18n';
import { VoiceDiscussionModal } from '../../yuna/voice-discussion/components/VoiceDiscussionModal';
import type { McpServerConfig, McpServerStatus } from '../../yuna/types/mcpTypes';
import type { ComposerAnchorSlot } from '../../yuna/components/panel/ChatComposer';
import { IpcMainKey } from '../../../../../../../main/consts';
import { useSuperAgentAction } from '../hooks/useSuperAgentAction';
import { useHarnessComposerEnv } from '../hooks/useHarnessComposerEnv';
import { useHarnessDefaultModel } from '../hooks/useHarnessDefaultModel';
import { useHarnessModelOptions } from '../hooks/useHarnessModelOptions';
import { openWorkspaceFileRel } from '../utils/openWorkspaceFile';
import { HarnessAgentStatusBar } from './HarnessAgentStatusBar';

/** 输入片段作用域（与 IDE 主输入框隔离） */
const HARNESS_SCOPE: ComposerScope = 'harness:home';

/** HarnessComposer Props */
export interface HarnessComposerProps {
	/** 发送受理回执（threadKey/triggerId/fanout） */
	onSent: (receipt: { threadKey: string; triggerId: string; fanout: string[] }) => void;
	/** 发送原文（对话视图乐观渲染用户气泡用） */
	onSentText?: (triggerId: string, text: string) => void;
	/** 打开控制台执行页（透传给状态条） */
	onOpenExecution?: () => void;
}

/** Harness composer 宿主组件 */
export function HarnessComposer({ onSent, onSentText, onOpenExecution }: HarnessComposerProps) {
	const { t } = useI18n();
	/** 输入片段作用域动作集（发送读取 + 浮层写回） */
	const scopedSegments = useMemo(() => composerSegmentsStore.forScope(HARNESS_SCOPE), []);
	/** 环境装配（agentCustomization / capabilitySettings / 模型多模态/思考/上下文开关） */
	const env = useHarnessComposerEnv();
	/** 默认模型（superagent 目录 + IDE 设置合并，选中态继承 IDE 全局） */
	const modelState = useHarnessDefaultModel();
	/** 模型编辑能力（思考档位 / 更大上下文 / 多模态，与 IDE 设置同源） */
	const modelOptions = useHarnessModelOptions(env);
	/** shell 引用（IPC 通道与 IDE 同源） */
	const shell = typeof window === 'undefined' ? undefined : window.yunaShell;
	/** 工作区管理器（folders / searchFiles；挂载自动兜底全局根） */
	const workspaceManager = useWorkspaceManager(shell);

	// ── ChatComposer 必需的 9 个锚点引用 ─────────────────────────────────────
	const composerRichHeroRef = useRef<HTMLDivElement | null>(null);
	const composerRichBottomRef = useRef<HTMLDivElement | null>(null);
	const composerRichInlineRef = useRef<HTMLDivElement | null>(null);
	const plusAnchorHeroRef = useRef<HTMLDivElement | null>(null);
	const plusAnchorBottomRef = useRef<HTMLDivElement | null>(null);
	const plusAnchorInlineRef = useRef<HTMLDivElement | null>(null);
	const modelPillHeroRef = useRef<HTMLDivElement | null>(null);
	const modelPillBottomRef = useRef<HTMLDivElement | null>(null);
	const modelPillInlineRef = useRef<HTMLDivElement | null>(null);
	const composerGitBranchAnchorRef = useRef<HTMLButtonElement | null>(null);

	/** 面板内浮层 API（+ 菜单 / @ / 斜杠 / URL 补全） */
	const composerOverlaysApiRef = useRef<ComposerOverlaysApi | null>(null);
	/** 浮层锚点槽位（宿主只有 bottom 一个输入槽） */
	const [plusMenuAnchorSlot, setPlusMenuAnchorSlot] = useState<ComposerAnchorSlot>('bottom');
	const [, setModelPickerAnchorSlot] = useState<ComposerAnchorSlot>('bottom');
	/** 浮层开关 */
	const [plusMenuOpen, setPlusMenuOpen] = useState(false);
	const [modelPickerOpen, setModelPickerOpen] = useState(false);
	/** 语音讨论模态开关 */
	const [voiceDiscussionOpen, setVoiceDiscussionOpen] = useState(false);
	/** 图片选择进行中（防重入） */
	const [pickingImages, setPickingImages] = useState(false);
	/** 附件错误提示 */
	const [attachError, setAttachError] = useState<string | null>(null);
	/** 发送动作（busy + error） */
	const [sendState, send] = useSuperAgentAction('POST triggers/human');
	/** 在途发送中止控制器（停止按钮取消当前 triggers/human 请求） */
	const sendAbortRef = useRef<AbortController | null>(null);

	/** 附件错误提示（3s 自动清除） */
	const flashAttachError = useCallback((msg: string) => {
		setAttachError(msg);
		window.setTimeout(() => setAttachError(null), 3_000);
	}, []);

	// info MCP 状态桩：harness 不承载 MCP 菜单管理，仅满足附件 hook 入参
	const [mcpServersStub, setMcpServersStub] = useState<McpServerConfig[]>([]);
	const [, setMcpStatusesStub] = useState<McpServerStatus[]>([]);

	/** 附件/图片落盘与插入（走全局附件目录，无工作区也可用） */
	const attachments = useComposerAttachments({
		shell,
		workspace: workspaceManager.workspace,
		allowWithoutWorkspace: true,
		t,
		flashComposerAttachErr: flashAttachError,
		composerRichBottomRef,
		composerRichHeroRef,
		setComposerSegments: scopedSegments.setMain,
		mcpServers: mcpServersStub,
		setMcpServers: setMcpServersStub,
		setMcpStatuses: setMcpStatusesStub,
		plusMenuOpen: false,
	});

	/** 当前默认模型条目（图片上传门控与胶囊文案） */
	const selectedEntry = useMemo(
		() => env.modelEntries.find((entry) => entry.id === modelState.defaultModel),
		[env.modelEntries, modelState.defaultModel],
	);
	/** 当前模型是否支持图片输入 */
	const imageUploadSupported =
		selectedEntry?.supportsVision === true ||
		env.multimodalByModelId[modelState.defaultModel] === true;

	/** 纯文本直发（共用中止控制器；成功返回 true 供调用方清空草稿） */
	const runSendText = useCallback(
		async (text: string): Promise<boolean> => {
			const trimmed = text.trim();
			if (!trimmed) {
				return false;
			}
			const controller = new AbortController();
			sendAbortRef.current = controller;
			try {
				const result = await send({ body: { text: trimmed }, signal: controller.signal });
				if (!result) {
					return false;
				}
				onSent({
					threadKey: result.threadKey,
					triggerId: result.triggerId,
					fanout: result.fanout ?? [],
				});
				onSentText?.(result.triggerId, trimmed);
				return true;
			} finally {
				// info 请求收尾（含取消）后清空控制器引用，避免陈旧引用误取消下一次发送
				if (sendAbortRef.current === controller) {
					sendAbortRef.current = null;
				}
			}
		},
		[send, onSent, onSentText],
	);

	/** 发送：读取主槽片段 → wire 文本 → triggers/human → 成功后清空草稿并上抛回执 */
	const handleSend = useCallback(async () => {
		const segments = scopedSegments.getMain();
		if (segmentsTrimmedEmpty(segments)) {
			return;
		}
		const text = segmentsToWireText(segments);
		const ok = await runSendText(text);
		if (ok) {
			scopedSegments.setMain([]);
		}
	}, [scopedSegments, runSendText]);

	/** 纯文本直发（语音转写 / Brief 注入入口） */
	const handleSendText = useCallback(
		async (text: string) => {
			await runSendText(text);
		},
		[runSendText],
	);

	/** 停止发送：取消在途 triggers/human 请求（草稿保留，取消不报错） */
	const handleAbortSend = useCallback(() => {
		sendAbortRef.current?.abort();
	}, []);

	/** 文件/目录 chip 点击：探测根归属后用系统默认应用打开（探测逻辑见 openWorkspaceFile 工具） */
	const handleOpenComposerFile = useCallback(
		async (rel: string) => {
			const openError = await openWorkspaceFileRel(shell, workspaceManager.folders, rel);
			if (openError) {
				flashAttachError(openError);
			}
		},
		[shell, workspaceManager.folders, flashAttachError],
	);

	/** 新建会话（Shift+Tab）：harness 无会话列表，语义为清空当前草稿重新起草 */
	const handleNewThread = useCallback(() => {
		scopedSegments.setMain([]);
	}, [scopedSegments]);

	/** 图片选择入口（对话框 → 落盘 → 插入 file segment） */
	const handlePickImages = useCallback(async () => {
		if (pickingImages) {
			return;
		}
		setPickingImages(true);
		try {
			await attachments.pickComposerImagesFromDialog();
		} finally {
			setPickingImages(false);
		}
	}, [attachments, pickingImages]);

	/** 输入区核心动作集（显式 Provider，避免继承宿主上下文） */
	const composerActions = useMemo<ComposerActionsValue>(
		() => ({
			onSend: () => {
				void handleSend();
			},
			onSendText: handleSendText,
			// info 停止：取消在途 triggers/human 请求（草稿保留）
			onAbort: handleAbortSend,
			// info 新建会话：清空当前草稿重新起草
			onNewThread: handleNewThread,
			// info 文件 chip 点击：探测根归属后用系统默认应用打开
			onExplorerOpenFile: (rel) => {
				void handleOpenComposerFile(rel);
			},
		}),
		[handleSend, handleSendText, handleAbortSend, handleNewThread, handleOpenComposerFile],
	);

	/** @ 菜单文件树：按根读目录（fs:listDir） */
	const listDir = useCallback(
		async (rootKey: string, rel: string) => {
			if (!shell) {
				return null;
			}
			const response = (await shell.invoke('fs:listDir', rel, {
				rootKey,
				metadata: false,
				ignored: false,
				excludePatterns: [],
			})) as
				| { ok?: boolean; entries?: Array<{ name: string; isDirectory: boolean; rel: string }>; truncated?: boolean; total?: number }
				| undefined;
			if (!response || response.ok === false || !Array.isArray(response.entries)) {
				return null;
			}
			return {
				entries: response.entries,
				truncated: response.truncated === true,
				total: response.total ?? response.entries.length,
			};
		},
		[shell],
	);

	/** @ 菜单文件树：项目内文件名搜索 */
	const searchFilesInRoot = useCallback(
		async (query: string, rootKey: string, limit = 30) => {
			if (!shell) {
				return [];
			}
			const response = (await shell.invoke('workspace:searchFiles', { query, rootKey, limit })) as
				| { ok?: boolean; items?: Array<{ path: string; label: string; description: string }> }
				| undefined;
			return response?.ok && Array.isArray(response.items) ? response.items : [];
		},
		[shell],
	);

	/** 新增工作区：系统目录选择对话框 → workspace:addReference */
	const handleAddWorkspace = useCallback(async () => {
		if (!shell) {
			return;
		}
		const result = (await window.electron?.ipcRenderer.invokeMessage(IpcMainKey.DialogOpen, [
			{
				title: '选择要加入的工作区文件夹',
				buttonLabel: '加入工作区',
				properties: ['openDirectory', 'createDirectory'],
			},
		])) as { canceled: boolean; filePaths: string[] } | undefined;
		const picked = result && !result.canceled ? result.filePaths?.[0] : undefined;
		const absPath = typeof picked === 'string' && picked ? picked : '';
		if (!absPath) {
			return;
		}
		await workspaceManager.addReferenceFolder(absPath);
	}, [shell, workspaceManager]);

	/** 模型胶囊文案：目录命中展示名，未命中回落 id（未设置时提示先选模型） */
	const modelPillLabel = useMemo(() => {
		if (!modelState.defaultModel) {
			return '选择模型';
		}
		const hit = modelState.items.find((item) => item.id === modelState.defaultModel);
		return hit?.label ?? modelState.defaultModel;
	}, [modelState.defaultModel, modelState.items]);

	/** Chrome 核心桩：shell 用真实 yunaShell；文案经 I18n；语言切换在 harness 不承载（恒中文缺省） */
	const chromeCore = useMemo(
		() => ({ shell, t, setLocale: () => undefined, locale: 'zh-CN' as const }),
		[shell, t],
	);

	return (
		<div className="harness-composer-host">
			<ComposerActionsProvider value={composerActions}>
				<AppShellChromeCoreProvider value={chromeCore}>
					<AppShellWorkspaceProvider value={workspaceManager}>
					<ChatComposer
						slot="bottom"
						composerScope={HARNESS_SCOPE}
						showGitBranchRow={false}
						composerRichHeroRef={composerRichHeroRef}
						composerRichBottomRef={composerRichBottomRef}
						composerRichInlineRef={composerRichInlineRef}
						plusAnchorHeroRef={plusAnchorHeroRef}
						plusAnchorBottomRef={plusAnchorBottomRef}
						plusAnchorInlineRef={plusAnchorInlineRef}
						modelPillHeroRef={modelPillHeroRef}
						modelPillBottomRef={modelPillBottomRef}
						modelPillInlineRef={modelPillInlineRef}
						composerMode="agent"
						hasConversation={false}
						composerPlaceholder="对整体说一句：「梳理这两个工作区的 README 差异」…"
						followUpComposerPlaceholder="继续补充任务上下文…"
						plusMenuOpen={plusMenuOpen}
						modelPickerOpen={modelPickerOpen}
						modelPillLabel={modelPillLabel}
						modelSaving={modelState.saving}
						awaitingReply={sendState.busy}
						resendFromUserIndex={null}
						composerGitBranchAnchorRef={composerGitBranchAnchorRef}
						setPlusMenuAnchorSlot={setPlusMenuAnchorSlot}
						setModelPickerOpen={setModelPickerOpen}
						setPlusMenuOpen={setPlusMenuOpen}
						setModelPickerAnchorSlot={setModelPickerAnchorSlot}
						onPickImages={() => {
							void handlePickImages();
						}}
						imageUploadSupported={imageUploadSupported}
						pickingImages={pickingImages}
						persistComposerAttachments={attachments.persistComposerAttachments}
						syncComposerOverlays={(root, slot) => composerOverlaysApiRef.current?.syncComposerOverlays(root, slot)}
						setResendFromUserIndex={() => undefined}
						setInlineResendSegments={scopedSegments.setInline}
						slashCommandKeyDown={(e) => composerOverlaysApiRef.current?.slashCommandKeyDown(e) ?? false}
						atMentionKeyDown={(e) => composerOverlaysApiRef.current?.atMentionKeyDown(e) ?? false}
						urlCompletionKeyDown={(e) => composerOverlaysApiRef.current?.urlCompletionKeyDown(e) ?? false}
						onOpenVoiceDiscussion={() => setVoiceDiscussionOpen(true)}
						composerOverlaysEnabled
						footer={
							<div className="harness-composer-footer">
								{attachError ? <span className="harness-note is-error">{attachError}</span> : null}
								{sendState.error ? <span className="harness-note is-error">{sendState.error.message}</span> : null}
								{modelState.error ? <span className="harness-note is-error">{modelState.error}</span> : null}
								<HarnessAgentStatusBar onOpenExecution={onOpenExecution} onAddWorkspace={() => void handleAddWorkspace()} />
							</div>
						}
					/>
					{/* info 面板内浮层：+ 菜单 / @ 提及（文件树多工作区 + 知识库 + 电脑操作）/ 斜杠 / URL */}
					<ComposerOverlaysMount
						apiRef={composerOverlaysApiRef}
						slot={plusMenuAnchorSlot}
						plusMenuOpen={plusMenuOpen}
						setPlusMenuOpen={setPlusMenuOpen}
						composerMode="agent"
						disabledModes={['plan', 'team', 'debug', 'ask']}
						setComposerSegments={scopedSegments.setMain}
						setInlineResendSegments={scopedSegments.setInline}
						composerRichHeroRef={composerRichHeroRef}
						composerRichBottomRef={composerRichBottomRef}
						composerRichInlineRef={composerRichInlineRef}
						plusAnchorHeroRef={plusAnchorHeroRef}
						plusAnchorBottomRef={plusAnchorBottomRef}
						plusAnchorInlineRef={plusAnchorInlineRef}
						composerSettings={env.composerSettings}
						folders={workspaceManager.folders}
						foldersVersion={workspaceManager.foldersVersion}
						listDir={listDir}
						searchFilesInRoot={searchFilesInRoot}
					/>
					{/* info 面板内模型浮层：目录与 IDE 设置同源；编辑能力走 models 域同源设置 */}
					<ModelPickerPopover
						open={modelPickerOpen}
						anchorRef={modelPillBottomRef}
						items={modelState.items.map((item) => ({
							id: item.id,
							label: item.label,
							description: item.requestName || (item.contextWindow > 0 ? `${item.contextWindow} tokens` : ''),
							providerLabel: item.providerLabel,
						}))}
						selectedId={modelState.defaultModel}
						emptyHint="暂无可用模型（请在 IDE 设置中添加）"
						modelOptions={modelOptions}
						onSelectModel={(modelId) => {
							void modelState.selectModel(modelId);
						}}
						onClose={() => setModelPickerOpen(false)}
					/>
					</AppShellWorkspaceProvider>
				</AppShellChromeCoreProvider>
			</ComposerActionsProvider>
			{/* info 语音讨论模态（复用 IDE 同款；brief 注入直发 triggers/human） */}
			<VoiceDiscussionModal
				open={voiceDiscussionOpen}
				onClose={() => setVoiceDiscussionOpen(false)}
				onSendText={handleSendText}
			/>
		</div>
	);
}
