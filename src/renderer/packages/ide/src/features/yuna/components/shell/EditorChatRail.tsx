import { memo, type ReactNode, type RefObject } from 'react';
import { IconCloseSmall, IconDotsHorizontal, IconHistory, IconPlus, IconSearch } from '../common/icons';
import type { TFunction } from '../../i18n';
import type { ThreadInfo } from '../../types/threadTypes';
import { threadRowTitle } from './threadRowUi';

/** 更多菜单项（计划/快速终端/设置等，由宿主提供文案与动作） */
export type EditorChatRailMenuItem = {
	/** 菜单项唯一标识 */
	key: string;
	/** 菜单项文案 */
	label: string;
	/** 点击回调 */
	onSelect: () => void;
};

/** 对话 Tab 栏属性：数据与开合状态均由宿主受控，组件本身不持有业务状态 */
export type EditorChatRailProps = {
	/** 翻译函数 */
	t: TFunction;
	/** 线程按更新时间倒序 */
	threadsChrono: ThreadInfo[];
	/** 当前线程 id */
	currentId: string | null;
	/** 删除二次确认中的线程 id */
	confirmDeleteId: string | null;
	/** 切换线程 */
	onSelectThread: (id: string, threadListWorkspace?: string | null) => void | Promise<void>;
	/** 删除线程（二次确认由宿主维护） */
	onDeleteThread: (e: React.MouseEvent, id: string, threadListWorkspace?: string | null) => void | Promise<void>;
	/** 新建线程 */
	onNewThread: () => void | Promise<void>;
	/** 历史下拉开合 */
	historyOpen: boolean;
	/** 历史下拉开合写入 */
	setHistoryOpen: (updater: (open: boolean) => boolean) => void;
	/** 更多菜单开合 */
	moreOpen: boolean;
	/** 更多菜单开合写入 */
	setMoreOpen: (updater: (open: boolean) => boolean) => void;
	/** 历史下拉外层引用（宿主的点击外部关闭逻辑使用） */
	historyMenuRef: RefObject<HTMLDivElement | null>;
	/** 更多菜单外层引用（宿主的点击外部关闭逻辑使用） */
	moreMenuRef: RefObject<HTMLDivElement | null>;
	/** 历史搜索词 */
	threadSearch: string;
	/** 历史搜索词写入 */
	onThreadSearchChange: (value: string) => void;
	/** 今日线程 */
	todayThreads: ThreadInfo[];
	/** 归档线程 */
	archivedThreads: ThreadInfo[];
	/** 历史下拉中的线程行渲染 */
	renderThreadItem: (th: ThreadInfo) => ReactNode;
	/** 更多菜单项 */
	moreMenuItems: EditorChatRailMenuItem[];
	/** 右侧附加动作（如抽屉的关闭按钮） */
	extraActions?: ReactNode;
};

/** 对话 Tab 栏：线程 Tab + 新建/历史/更多；编辑器右栏与嵌入抽屉共用同一份 UI */
export const EditorChatRail = memo(function EditorChatRail({
	t,
	threadsChrono,
	currentId,
	confirmDeleteId,
	onSelectThread,
	onDeleteThread,
	onNewThread,
	historyOpen,
	setHistoryOpen,
	moreOpen,
	setMoreOpen,
	historyMenuRef,
	moreMenuRef,
	threadSearch,
	onThreadSearchChange,
	todayThreads,
	archivedThreads,
	renderThreadItem,
	moreMenuItems,
	extraActions,
}: EditorChatRailProps) {
	/** 切换线程：先收起两个下拉，再执行切换 */
	const selectThread = (id: string) => {
		setHistoryOpen(() => false);
		void onSelectThread(id);
	};

	/** 新建线程：收起下拉后交给宿主 */
	const createThread = () => {
		setHistoryOpen(() => false);
		setMoreOpen(() => false);
		void onNewThread();
	};

	/** 打开/关闭历史下拉（与更多菜单互斥） */
	const toggleHistory = () => {
		setMoreOpen(() => false);
		setHistoryOpen((open) => !open);
	};

	/** 打开/关闭更多菜单（与历史下拉互斥） */
	const toggleMore = () => {
		setHistoryOpen(() => false);
		setMoreOpen((open) => !open);
	};

	return (
		<div className="ref-editor-chat-tab-rail">
			<nav className="ref-editor-chat-tabs-scroll" aria-label={t('app.editorChatTabListAria')}>
				{threadsChrono.map((th) => {
					const active = th.id === currentId;
					return (
						<div key={th.id} className={`ref-editor-chat-tab-shell ${active ? 'is-active' : ''}`}>
							<button
								type="button"
								className="ref-editor-chat-tab-main"
								aria-current={active ? 'true' : undefined}
								title={threadRowTitle(t, th)}
								onClick={() => selectThread(th.id)}
							>
								<span className="ref-editor-chat-tab-label">{threadRowTitle(t, th)}</span>
							</button>
							<button
								type="button"
								className={`ref-editor-chat-tab-close ${
									confirmDeleteId === th.id ? 'ref-editor-chat-tab-close--confirm' : ''
								}`}
								title={confirmDeleteId === th.id ? t('common.confirmDelete') : t('common.deleteThread')}
								aria-label={
									confirmDeleteId === th.id ? t('common.confirmDelete') : t('common.deleteThread')
								}
								onClick={(e) => void onDeleteThread(e, th.id)}
							>
								{confirmDeleteId === th.id ? (
									<span className="ref-editor-chat-tab-close-confirm-label">{t('common.confirm')}</span>
								) : (
									<IconCloseSmall className="ref-editor-chat-tab-close-svg" />
								)}
							</button>
						</div>
					);
				})}
			</nav>
			<div className="ref-editor-chat-tab-actions">
				<button
					type="button"
					className="ref-editor-chat-icon-btn"
					title={t('app.newAgent')}
					aria-label={t('app.newAgent')}
					onClick={createThread}
				>
					<IconPlus className="ref-editor-chat-icon-btn-svg" />
				</button>
				<div className="ref-editor-chat-menu-wrap" ref={historyMenuRef}>
					<button
						type="button"
						className={`ref-editor-chat-icon-btn ${historyOpen ? 'is-active' : ''}`}
						title={t('app.editorChatHistoryAria')}
						aria-label={t('app.editorChatHistoryAria')}
						aria-expanded={historyOpen}
						aria-haspopup="dialog"
						onClick={toggleHistory}
					>
						<IconHistory className="ref-editor-chat-icon-btn-svg" />
					</button>
					{historyOpen ? (
						<div className="ref-editor-chat-dropdown ref-editor-chat-dropdown--history" role="dialog">
							<label className="ref-editor-chat-history-search">
								<IconSearch className="ref-editor-chat-history-search-ico" aria-hidden />
								<input
									type="search"
									className="ref-editor-chat-history-input"
									placeholder={t('app.editorChatSearchThreads')}
									value={threadSearch}
									onChange={(e) => onThreadSearchChange(e.target.value)}
									aria-label={t('app.editorChatSearchThreads')}
								/>
							</label>
							<div className="ref-editor-chat-history-section-label">{t('app.today')}</div>
							<div className="ref-editor-chat-history-list">{todayThreads.map((th) => renderThreadItem(th))}</div>
							{archivedThreads.length > 0 ? (
								<>
									<div className="ref-editor-chat-history-section-label ref-editor-chat-history-section-label--arch">
										{t('app.archived')}
									</div>
									<div className="ref-editor-chat-history-list">
										{archivedThreads.map((th) => renderThreadItem(th))}
									</div>
								</>
							) : null}
						</div>
					) : null}
				</div>
				<div className="ref-editor-chat-menu-wrap" ref={moreMenuRef}>
					<button
						type="button"
						className={`ref-editor-chat-icon-btn ${moreOpen ? 'is-active' : ''}`}
						title={t('app.editorChatMoreAria')}
						aria-label={t('app.editorChatMoreAria')}
						aria-expanded={moreOpen}
						aria-haspopup="menu"
						onClick={toggleMore}
					>
						<IconDotsHorizontal className="ref-editor-chat-icon-btn-svg" />
					</button>
					{moreOpen ? (
						<div className="ref-editor-chat-dropdown ref-editor-chat-dropdown--more" role="menu">
							{moreMenuItems.map((item) => (
								<button
									key={item.key}
									type="button"
									className="ref-editor-chat-more-item"
									role="menuitem"
									onClick={() => {
										setMoreOpen(() => false);
										item.onSelect();
									}}
								>
									{item.label}
								</button>
							))}
						</div>
					) : null}
				</div>
				{extraActions}
			</div>
		</div>
	);
});
