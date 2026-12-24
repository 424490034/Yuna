/**
 * 侧边对话 Tab 条
 *
 * 视觉沿用 yuna 主题令牌：Tab 为小卡片（◎ 标识 + 标题 + 关闭 ×），右侧 ＋ 新建。
 * editor 变体沿用 ref-editor-chat-tab-rail 的排版规格（40px 高、圆角 8px）。
 */
import { useCallback } from 'react';

import type { SideConversationTab } from '../../../../../../agent-chat/src/types/threadTypes';
import type { TFunction } from '../../../../../../agent-chat/src/i18n';
import type { SideConversationVariant } from './SideConversationHost';

export interface SideConversationTabsProps {
	/** 展示形态（影响排版密度） */
	variant: SideConversationVariant;
	/** Tab 列表（≤5） */
	tabs: SideConversationTab[];
	/** 当前激活 Tab 线程 id */
	activeId: string | null;
	/** 是否还能新建（≤5） */
	canCreate: boolean;
	/** i18n 翻译函数 */
	t: TFunction;
	/** 切换激活 Tab */
	onSelect: (threadId: string) => void;
	/** 关闭并删除 Tab */
	onClose: (threadId: string) => void;
	/** 新建 Tab */
	onCreate: () => void;
	/** 收起整个侧边对话面板 */
	onClosePanel: () => void;
}

/** ◎ 侧边对话标识图标 */
function TabMarkIcon(): React.ReactNode {
	return (
		<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
			<circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.3" />
			<circle cx="8" cy="8" r="2.1" fill="currentColor" />
		</svg>
	);
}

/** × 关闭图标 */
function CloseIcon(): React.ReactNode {
	return (
		<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
			<path
				d="M4 4l8 8M12 4l-8 8"
				fill="none"
				stroke="currentColor"
				strokeWidth="1.4"
				strokeLinecap="round"
			/>
		</svg>
	);
}

/** ＋ 新建图标 */
function PlusIcon(): React.ReactNode {
	return (
		<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
			<path
				d="M8 3.5v9M3.5 8h9"
				fill="none"
				stroke="currentColor"
				strokeWidth="1.4"
				strokeLinecap="round"
			/>
		</svg>
	);
}

/**
 * 侧边对话 Tab 条
 * @param props Tab 条属性
 */
export function SideConversationTabs(props: SideConversationTabsProps): React.ReactNode {
	const { variant, tabs, activeId, canCreate, t, onSelect, onClose, onCreate, onClosePanel } = props;

	/** 点击 Tab 主体切换激活 */
	const handleSelect = useCallback(
		(event: React.MouseEvent<HTMLButtonElement>, threadId: string): void => {
			event.stopPropagation();
			onSelect(threadId);
		},
		[onSelect]
	);

	return (
		<div
			className={`ref-side-conversation-tabs ${variant === 'editor' ? 'is-editor' : ''}`}
			role="tablist"
		>
			<div className="ref-side-conversation-tabs-scroll">
				{tabs.map((tab) => (
					<div
						key={tab.threadId}
						className={[
							'ref-side-conversation-tab-shell',
							tab.threadId === activeId ? 'is-active' : '',
						]
							.filter(Boolean)
							.join(' ')}
					>
						<button
							type="button"
							role="tab"
							aria-selected={tab.threadId === activeId}
							className="ref-side-conversation-tab-main"
							title={tab.title}
							onClick={(event) => handleSelect(event, tab.threadId)}
						>
							<span className="ref-side-conversation-tab-mark">
								<TabMarkIcon />
							</span>
							<span className="ref-side-conversation-tab-title">{tab.title}</span>
						</button>
						<button
							type="button"
							className="ref-side-conversation-tab-close"
							title={t('sideConversation.closeTab')}
							onClick={() => onClose(tab.threadId)}
						>
							<CloseIcon />
						</button>
					</div>
				))}
			</div>
			<button
				type="button"
				className="ref-side-conversation-tab-create"
				title={t('sideConversation.newTab')}
				disabled={!canCreate}
				onClick={onCreate}
			>
				<PlusIcon />
			</button>
			<button
				type="button"
				className="ref-side-conversation-tab-close-panel"
				title={t('sideConversation.closePanel')}
				aria-label={t('sideConversation.closePanel')}
				onClick={onClosePanel}
			>
				<CloseIcon />
			</button>
		</div>
	);
}
