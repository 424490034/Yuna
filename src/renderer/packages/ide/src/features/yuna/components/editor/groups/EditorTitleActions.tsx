import { useCallback, useRef, useState } from 'react';
import { IconArrowDown, IconArrowUp, IconDiff, IconDotsHorizontal, IconGoToFile, IconSplitHorizontal } from '../../../../../../../agent-chat/src/components/common/icons';
import { useI18nOptional } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { EditorTitleMenu } from './EditorTitleMenu';
import type { EditorTitleMenuEntry } from './EditorTitleMenu';

/** 打开的编辑器列表项（「显示打开的编辑器」二级列表） */
export type EditorTitleOpenedEditor = {
	/** tab id */
	id: string;
	/** 展示文案（消歧名或文件名） */
	label: string;
	/** 悬停完整路径 */
	title: string;
};

/** 编辑器标题动作栏 props（diff 编辑器标题栏 5 按钮 + 更多菜单） */
export type EditorTitleActionsProps = {
	/** diff 对比态（活动组且活动 tab 存在行内 diff） */
	isDiffMode: boolean;
	/** diff 无变更时禁用上一处/下一处更改 */
	diffHasChanges: boolean;
	/** 普通态可打开更改（git 变更文件） */
	canOpenChanges: boolean;
	/** 「更多」菜单条目（含勾选态与键位标注，由 glue 构建） */
	moreEntries: EditorTitleMenuEntry[];
	/** 打开的编辑器列表（组内 tab；显示打开的编辑器二级列表用） */
	openedEditors: EditorTitleOpenedEditor[];
	/** 打开文件（退出 diff 以可编辑态呈现工作区文件） */
	onOpenFile: () => void;
	/** 上一处更改 */
	onPrevChange: () => void;
	/** 下一处更改 */
	onNextChange: () => void;
	/** 打开更改（进入只读 diff 对比） */
	onOpenChanges: () => void;
	/** 向右拆分编辑器 */
	onSplitRight: () => void;
	/** 「更多」菜单动作分发（showOpenedEditors 由组件内部接管） */
	onMenuAction: (id: string) => void;
	/** 二级列表选择（激活组内编辑器） */
	onSelectOpenedEditor: (tabId: string) => void;
};

/** 编辑器标题动作栏（组标签条右侧：打开文件/上一处更改/下一处更改/打开更改/向右拆分/更多） */
export function EditorTitleActions({
	isDiffMode,
	diffHasChanges,
	canOpenChanges,
	moreEntries,
	openedEditors,
	onOpenFile,
	onPrevChange,
	onNextChange,
	onOpenChanges,
	onSplitRight,
	onMenuAction,
	onSelectOpenedEditor,
}: EditorTitleActionsProps) {
	// i18n（Provider 外回退英文原文）
	const i18n = useI18nOptional();
	// 菜单弹出状态：屏幕锚点 + 视图模式（main=动作菜单，opened=打开的编辑器列表）
	const [menu, setMenu] = useState<{ x: number; y: number; view: 'main' | 'opened' } | null>(null);
	// 菜单最近一次关闭时刻（毫秒）：菜单外点 mousedown 先于按钮 click 关闭菜单，短窗内再点按钮视为 toggle 收起
	const closedAtRef = useRef(0);
	/** 菜单项文案（key 缺失时回退英文原文） */
	const label = (key: string, fallback: string): string => i18n?.t(key) ?? fallback;

	/** 更多按钮点击：以按钮左下角为锚点弹主菜单（已开时 toggle 收起） */
	const openMoreMenu = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
		if (Date.now() - closedAtRef.current < 200) {
			closedAtRef.current = 0;
			return;
		}
		const rect = e.currentTarget.getBoundingClientRect();
		setMenu({ x: rect.left, y: rect.bottom + 2, view: 'main' });
	}, []);

	/** 菜单关闭：记录关闭时刻供 toggle 判定 */
	const closeMenu = useCallback(() => {
		closedAtRef.current = Date.now();
		setMenu(null);
	}, []);

	/** 菜单动作分发：显示打开的编辑器切二级列表，其余交 glue */
	const handleMenuAction = useCallback(
		(id: string) => {
			if (id === 'showOpenedEditors') {
				setMenu((prev) => (prev ? { ...prev, view: 'opened' } : prev));
				return;
			}
			onMenuAction(id);
		},
		[onMenuAction]
	);

	/** 二级列表动作 id 前缀（复用同一菜单渲染通道） */
	const OPENED_PREFIX = 'openedEditor:';

	return (
		<div className="ref-editor-title-actions">
			{isDiffMode ? (
				<>
					<button
						type="button"
						className="ref-editor-title-action-btn"
						aria-label={label('editor.title.openFile', 'Open File')}
						title={label('editor.title.openFile', 'Open File')}
						onClick={onOpenFile}
					>
						<IconGoToFile />
					</button>
					<button
						type="button"
						className="ref-editor-title-action-btn"
						aria-label={label('editor.title.prevChange', 'Previous Change')}
						title={label('editor.title.prevChange', 'Previous Change')}
						disabled={!diffHasChanges}
						onClick={onPrevChange}
					>
						<IconArrowUp />
					</button>
					<button
						type="button"
						className="ref-editor-title-action-btn"
						aria-label={label('editor.title.nextChange', 'Next Change')}
						title={label('editor.title.nextChange', 'Next Change')}
						disabled={!diffHasChanges}
						onClick={onNextChange}
					>
						<IconArrowDown />
					</button>
				</>
			) : null}
			{!isDiffMode && canOpenChanges ? (
				<button
					type="button"
					className="ref-editor-title-action-btn"
					aria-label={label('editor.title.openChanges', 'Open Changes')}
					title={label('editor.title.openChanges', 'Open Changes')}
					onClick={onOpenChanges}
				>
					<IconDiff />
				</button>
			) : null}
			<button
				type="button"
				className="ref-editor-title-action-btn"
				aria-label={label('editor.title.splitRight', 'Split Editor Right')}
				title={label('editor.title.splitRight', 'Split Editor Right')}
				onClick={onSplitRight}
			>
				<IconSplitHorizontal />
			</button>
			<button
				type="button"
				className="ref-editor-title-action-btn"
				aria-label={label('editor.title.more', 'More Actions...')}
				title={label('editor.title.more', 'More Actions...')}
				aria-haspopup="menu"
				aria-expanded={menu != null}
				onClick={openMoreMenu}
			>
				<IconDotsHorizontal />
			</button>
			{menu ? (
				menu.view === 'main' ? (
					<EditorTitleMenu
						x={menu.x}
						y={menu.y}
						entries={moreEntries}
						onAction={handleMenuAction}
						onClose={closeMenu}
					/>
				) : (
					<EditorTitleMenu
						x={menu.x}
						y={menu.y}
						entries={
							openedEditors.length === 0
								? [{ kind: 'item', id: '__none__', label: label('editor.titleMenu.noOpenedEditors', 'No Opened Editors'), disabled: true }]
								: openedEditors.map((ed) => ({
										kind: 'item' as const,
										id: `${OPENED_PREFIX}${ed.id}`,
										label: ed.label,
										title: ed.title,
									}))
						}
						onAction={(id) => {
							if (id.startsWith(OPENED_PREFIX)) {
								onSelectOpenedEditor(id.slice(OPENED_PREFIX.length));
							}
						}}
						onClose={closeMenu}
					/>
				)
			) : null}
		</div>
	);
}
