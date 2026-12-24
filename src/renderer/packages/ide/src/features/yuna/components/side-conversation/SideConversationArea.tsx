// 侧边对话组合容器：Host（开合动效/分栏或覆盖层）+ Tabs + 常驻 Tab 实例 + 关闭确认删除
// 状态来源 useSideConversations（按主会话分组、上限 5、快捷键监听）；删除经 deleteSideConversation 后端清理
import {
	forwardRef,
	useCallback,
	useImperativeHandle,
	useRef,
	useState,
} from 'react';
import { useI18n } from '../../../../../../agent-chat/src/i18n';
import { deleteSideConversation } from '../../../../../../agent-chat/src/apis/sideConversationApi';
import {
	loadSidePanelWidth,
	saveSidePanelWidth,
	shouldSkipDeleteConfirm,
} from '../../../../../../agent-chat/src/utils/sideConversationStorage';
import { useSideConversations } from '../../../../../../agent-chat/src/hooks/useSideConversations';
import type { SideConversationChatDeps } from '../../hooks/sideConversationChat/useSideConversationChat';
import type { ComposerLineRange } from '../../../../../../agent-chat/src/utils/composerSegments';
import type { SideConversationTab } from '../../../../../../agent-chat/src/types/threadTypes';
import { SideConversationCloseConfirm } from './SideConversationCloseConfirm';
import {
	SIDE_HOST_MIN_WIDTH,
	SideConversationHost,
	type SideConversationVariant,
} from './SideConversationHost';
import { SideConversationTabs } from './SideConversationTabs';
import { SideConversationTabInstance } from './SideConversationTabInstance';

/** 外部创建入参（锚点消息 + 初始上下文） */
interface SideOpenInput {
	anchorMessageId?: string;
	initialContext?: { selectedText?: string; recentProgressDigest?: string };
}

/** 空的生成态集合（hook 缺省兜底，避免测试桩未提供时读取 undefined） */
const EMPTY_CONTEXT_PENDING: ReadonlySet<string> = new Set();

export interface SideConversationAreaProps {
	/** 窗口 shell（invoke / subscribeChat） */
	shell: NonNullable<Window['yunaShell']> | undefined;
	/** 当前主会话线程 id（Tab 按其分组） */
	currentThreadId: string;
	/** 展示形态（agent 三栏 / editor 覆盖层） */
	variant: SideConversationVariant;
	/** 会话依赖（t / 默认模型 / 模型列表 / 当前线程模型覆盖） */
	deps: SideConversationChatDeps;
	/** 摘要回传：填入主对话输入框 */
	onSummaryInsert: (summary: string) => void;
	/** 点击消息内文件 chip 打开工作区文件（宿主穿透，选填） */
	onFileClick?: (relPath: string, lineRange?: ComposerLineRange) => void;
	/** 助手正文内文件 chip 打开（宿主穿透，选填） */
	onOpenAgentFile?: (
		relPath: string,
		line?: number,
		end?: number,
		options?: { diff?: string | null; allowReviewActions?: boolean }
	) => void;
	/** 助手正文内命令点击执行（宿主穿透，选填） */
	onRunCommand?: (cmd: string) => void;
	/** 分叉/回退成功后切换主会话（宿主穿透，选填） */
	onOpenThread?: (threadId: string) => void;
}

/** 宿主对 Area 的命令式控制（外部入口回调经 ref 调用） */
export interface SideConversationAreaHandle {
	/** 创建侧边对话并展开面板（超限/失败返回 false） */
	openSide: (input?: SideOpenInput) => Promise<boolean>;
	/** 展开/收起面板 */
	setOpen: (open: boolean) => void;
}

/**
 * 侧边对话组合容器
 * @param props 组合属性
 * @param ref 命令式控制句柄
 */
export const SideConversationArea = forwardRef<SideConversationAreaHandle, SideConversationAreaProps>(
	function SideConversationArea(props, ref) {
		const {
			shell,
			currentThreadId,
			variant,
			deps,
			onSummaryInsert,
			onFileClick,
			onOpenAgentFile,
			onRunCommand,
			onOpenThread,
		} = props;
		const { t } = useI18n();

		/** 面板展开态（与 tab 数量解耦：无 tab 时展示空态） */
		const [open, setOpen] = useState(false);
		/** agent 分栏宽度（可拖拽、保底最小宽度；读写持久化） */
		const [width, setWidth] = useState(() => Math.max(SIDE_HOST_MIN_WIDTH, loadSidePanelWidth()));
		/** 待确认删除的 Tab（null = 弹窗关闭） */
		const [pendingClose, setPendingClose] = useState<SideConversationTab | null>(null);
		/** 删除请求进行中（确认按钮 loading） */
		const [deleteBusy, setDeleteBusy] = useState(false);

		/** 快捷键 Ctrl/Cmd+Shift+Alt+S：展开/收起面板 */
		const handleToggleFocus = useCallback(() => {
			setOpen((prev) => !prev);
		}, []);

		/** Tab 状态 hook（分组/持久化/跟随主会话切换/快捷键监听） */
		const side = useSideConversations(currentThreadId, { onToggleFocus: handleToggleFocus, shell });
		// info 解构后引用：回调 deps 只挂各自用到的稳定项，避免整对象引用触发重建
		const { tabs, activeId, canOpenMore, openSide, closeSide, setActive } = side;
		/** 上下文摘要生成态集合（桩/旧版 hook 缺省时回落空集） */
		const contextPendingIds = side.contextPendingIds ?? EMPTY_CONTEXT_PENDING;

		/** tabs 镜像 ref：关闭处理器保持稳定引用，读最新列表 */
		const tabsRef = useRef<SideConversationTab[]>([]);
		tabsRef.current = side.tabs;
		/** shell 镜像 ref：异步删除流程读最新 shell */
		const shellRef = useRef(shell);
		shellRef.current = shell;

		/**
		 * 删除侧边对话：先落库删除，成功或失败都从界面移除 Tab
		 * @param threadId 侧边线程 id
		 */
		const runDelete = useCallback(
			async (threadId: string): Promise<void> => {
				setDeleteBusy(true);
				const currentShell = shellRef.current;
				if (currentShell) {
					try {
						await deleteSideConversation(currentShell, threadId);
					} catch {
						// 删除失败仍从界面移除，避免 Tab 卡死在关闭流程
					}
				}
				closeSide(threadId);
				setDeleteBusy(false);
				setPendingClose(null);
			},
			[closeSide],
		);

		/**
		 * 关闭入口：勾选过「不再提示」直接删除，否则弹确认框
		 * @param threadId 侧边线程 id
		 */
		const handleTabCloseRequest = useCallback(
			(threadId: string): void => {
				if (shouldSkipDeleteConfirm()) {
					void runDelete(threadId);
					return;
				}
				const tab = tabsRef.current.find((item) => item.threadId === threadId) ?? null;
				setPendingClose(tab);
			},
			[runDelete],
		);

		/** 拖拽调宽：写入内存并持久化，重开保持上次宽度 */
		const handleWidthResize = useCallback((nextWidth: number): void => {
			setWidth(nextWidth);
			saveSidePanelWidth(nextWidth);
		}, []);

		/** 新建侧边对话（＋ 按钮 / 空态按钮 / 输入区新建） */
		const handleCreate = useCallback((): void => {
			setOpen(true);
			void openSide({});
		}, [openSide]);

		/**
		 * 外部入口：创建并展开面板（宿主经 ref 调用）
		 * @param input 创建入参
		 */
		const openSideAndExpand = useCallback(
			async (input?: SideOpenInput): Promise<boolean> => {
				setOpen(true);
				return openSide(input ?? {});
			},
			[openSide],
		);

		// info 命令式句柄：外部「在侧边对话中提问」入口
		useImperativeHandle(
			ref,
			() => ({
				openSide: openSideAndExpand,
				setOpen,
			}),
			[openSideAndExpand],
		);

		return (
			<>
				<SideConversationHost
					variant={variant}
					open={open}
					width={width}
					onWidthResize={handleWidthResize}
				>
					<SideConversationTabs
						variant={variant}
						tabs={tabs}
						activeId={activeId}
						canCreate={canOpenMore}
						t={t}
						onSelect={setActive}
						onClose={handleTabCloseRequest}
						onCreate={handleCreate}
						onClosePanel={() => setOpen(false)}
					/>
					{tabs.length === 0 ? (
						<div className="ref-side-conversation-empty">
							{/* 引导卡图标槽：与 yuna 空态图标同口径的支线标识 */}
							<div className="ref-side-conversation-empty-icon" aria-hidden>
								<svg viewBox="0 0 24 24" width="28" height="28">
									<path
										d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v8a2.5 2.5 0 0 1-2.5 2.5H12l-4.6 3.6A.8.8 0 0 1 6.2 20v-3H6.5A2.5 2.5 0 0 1 4 14.5v-8Z"
										fill="none"
										stroke="currentColor"
										strokeWidth="1.4"
										strokeLinejoin="round"
									/>
									<path
										d="M9.5 9h5M9.5 12h3"
										fill="none"
										stroke="currentColor"
										strokeWidth="1.3"
										strokeLinecap="round"
									/>
								</svg>
							</div>
							<div className="ref-side-conversation-empty-title">
								{t('sideConversation.guideTitle')}
							</div>
							<div className="ref-side-conversation-empty-hint">
								{t('sideConversation.guideDesc')}
							</div>
							<button
								type="button"
								className="ref-side-conversation-empty-btn"
								data-testid="side-empty-create"
								onClick={handleCreate}
							>
								{t('sideConversation.guideCta')}
							</button>
							<div className="ref-side-conversation-empty-tip">
								{t('sideConversation.guideHint')}
							</div>
						</div>
					) : (
						tabs.map((tab) => (
							<SideConversationTabInstance
								key={tab.threadId}
								shell={shell}
								tab={tab}
								variant={variant}
								isActive={tab.threadId === activeId}
								contextPending={contextPendingIds.has(tab.threadId)}
								deps={deps}
								onSummaryInsert={onSummaryInsert}
								onCloseRequest={() => handleTabCloseRequest(tab.threadId)}
								onCreateSide={handleCreate}
								onFileClick={onFileClick}
								onOpenAgentFile={onOpenAgentFile}
								onRunCommand={onRunCommand}
								onOpenThread={onOpenThread}
							/>
						))
					)}
				</SideConversationHost>
				<SideConversationCloseConfirm
					open={pendingClose != null}
					title={pendingClose?.title ?? ''}
					confirmLoading={deleteBusy}
					onConfirm={() => {
						const threadId = pendingClose?.threadId;
						if (threadId) {
							void runDelete(threadId);
						}
					}}
					onCancel={() => setPendingClose(null)}
				/>
			</>
		);
	}
);
