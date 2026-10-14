/**
 * ExplorerContextMenu — 资源管理器右键菜单（分组分隔线、快捷键右置灰阶、hover 选中底色）：
 * 尺寸/圆角/内距为编辑器菜单规格（min-width 160 / item 24px / radius 8+6）。
 * 配色跟随 Yuna 主题令牌（--void-*），与顶栏 .ref-menu-dropdown 视觉一致。
 * 菜单打开期间按住 Alt 时「删除」切换为「永久删除」。
 */

import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import styled from 'styled-components';
import { useI18n } from '../i18n';
import type { ExplorerRow } from './flattenRows';
import type { ExplorerClipboardState } from './types';

/** 菜单锚点状态（row=null 表示树空白区=根级菜单） */
export type ExplorerMenuState = { x: number; y: number; row: ExplorerRow | null };

/** 菜单动作闭包（由树层按当前菜单目标接线，菜单只负责渲染） */
export type ExplorerMenuRunner = {
	/** 新建文件（落点=目录行自身/文件行父目录/空白区仓根） */
	newFile: () => void;
	/** 新建文件夹 */
	newFolder: () => void;
	/** 打开到侧边（仅文件行） */
	openToSide: () => void;
	/** 在浏览器中打开（仅 html/htm/svg 文件行启用） */
	openInBrowser: () => void;
	/** 在文件资源管理器中显示（Reveal） */
	revealInOs: () => void;
	/** 在集成终端中打开 */
	openInTerminal: () => void;
	/** 在外部编辑器中打开 */
	openInExternalEditor: () => void;
	/** 在文件夹中查找（仅目录行） */
	findInFolder: () => void;
	/** 剪切选中集 */
	cut: () => void;
	/** 复制选中集 */
	copy: () => void;
	/** 粘贴剪贴板到落点目录 */
	paste: () => void;
	/** 复制绝对路径 */
	copyPath: () => void;
	/** 复制相对路径 */
	copyRelativePath: () => void;
	/** 重命名（仅条目行） */
	rename: () => void;
	/** 删除选中集（回收站） */
	trash: () => void;
	/** 永久删除选中集（Alt 按住时替换删除项） */
	deletePermanent: () => void;
};

/** 组件 props */
export type ExplorerContextMenuProps = {
	/** 菜单锚点与目标行 */
	menu: ExplorerMenuState;
	/** 动作闭包集 */
	runner: ExplorerMenuRunner;
	/** 共享剪贴板（粘贴可用性判定；初始化早期可为 null） */
	clipboard: ExplorerClipboardState | null;
	/** 树实例根键（粘贴同根判定；多根树传菜单目标所属根键） */
	treeRootKey: string;
	/** 添加到对话（newChat=true 添加到新对话；B7.2 置尾）；label 为 chip 文案覆盖（根行传根显示名） */
	onAddToChat: (rel: string, isDir: boolean, newChat: boolean, label?: string) => void;
	/** 参考项目根「移除参考项目」（提供且目标为根行时置尾展示；IDE 专属操作） */
	onRemoveRoot?: (rootKey: string) => unknown;
	/** 关闭菜单 */
	onClose: () => void;
};

/** 菜单容器（主题令牌配色：--void-* 背景/边框/前景/阴影；8px 圆角、上下 4px 内距） */
const MenuBox = styled.div<{ $ready: boolean }>`
	position: fixed;
	z-index: 30000;
	min-width: 160px;
	font-size: 13px;
	color: var(--void-fg-1);
	background: var(--void-bg-1);
	border: 1px solid var(--void-border);
	border-radius: 8px;
	box-shadow: var(--void-shadow-card);
	padding: 4px 0;
	overflow: hidden;
	visibility: ${(p) => (p.$ready ? 'visible' : 'hidden')};
`;

/** 菜单项行（24px 高、0 4px 外距、6px 圆角；hover 浅灰底 + 前景提亮，随主题切换） */
const MenuItemButton = styled.button`
	display: flex;
	align-items: center;
	width: calc(100% - 8px);
	margin: 0 4px;
	height: 24px;
	padding: 0;
	border: none;
	border-radius: 6px;
	background: transparent;
	color: inherit;
	font-size: 12px;
	line-height: 1;
	cursor: pointer;
	text-align: left;
	&:hover:not(:disabled) {
		background: rgba(255, 255, 255, 0.08);
		color: var(--void-fg-0);
	}
	/* 浅色主题 hover 底色改用主题面板灰阶 */
	:root[data-color-scheme='light'] &:hover:not(:disabled) {
		background: var(--void-bg-3);
	}
	&:disabled {
		color: var(--void-fg-3);
		cursor: default;
	}
`;

/** 项标签（VS Code .action-label：flex 1、0 2em 内距） */
const ItemLabel = styled.span`
	flex: 1 1 auto;
	padding: 0 2em;
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
`;

/** 快捷键标签（flex 2、右置、opacity 0.7） */
const ItemKey = styled.span`
	flex: 2 1 auto;
	padding: 0 2em;
	text-align: right;
	opacity: 0.7;
	white-space: nowrap;
`;

/** 分组分隔线（1px 底边，主题弱边框色；4px 0.8em 外距） */
const MenuSeparator = styled.div`
	height: 0;
	margin: 4px 0.8em;
	border-bottom: 1px solid var(--void-border-soft);
`;

/** 菜单项定义 */
type MenuItemDef = { key: string; label: string; keybinding?: string; disabled?: boolean; run: () => void };

/**
 * 右键菜单组件。
 * @param p props（锚点/动作闭包/剪贴板/根键/对话回调/关闭回调）
 */
export function ExplorerContextMenu(p: ExplorerContextMenuProps) {
	const { t } = useI18n();
	/** 菜单容器引用（视口钳制测量 + 外点判定） */
	const menuRef = useRef<HTMLDivElement>(null);
	/** 钳制后的位置（测量前 null 表示隐藏等待，防闪现） */
	const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
	/** Alt 按住状态（删除项切换永久删除） */
	const [altHeld, setAltHeld] = useState(false);

	// 视口钳制：按菜单实测尺寸收进视口（VS Code contextview 语义）；底部默认留 50px（被底部固定条/任务栏遮挡防护）
	useLayoutEffect(() => {
		const el = menuRef.current;
		if (!el) {
			return;
		}
		const rect = el.getBoundingClientRect();
		setPos({
			left: Math.max(4, Math.min(p.menu.x, window.innerWidth - rect.width - 4)),
			top: Math.max(4, Math.min(p.menu.y, window.innerHeight - rect.height - 50)),
		});
	}, [p.menu.x, p.menu.y]);

	// 菜单打开期间监听 Alt 按住状态（切换删除项文案）
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => setAltHeld(e.altKey);
		window.addEventListener('keydown', onKey);
		window.addEventListener('keyup', onKey);
		return () => {
			window.removeEventListener('keydown', onKey);
			window.removeEventListener('keyup', onKey);
		};
	}, []);

	// 关闭回调局部引用（effect 依赖用局部稳定变量）
	const { onClose } = p;
	// 外点/Esc 关闭（捕获阶段监听，集中在本组件内管理关闭行为）
	useEffect(() => {
		const onPointerDown = (e: MouseEvent) => {
			if (!menuRef.current?.contains(e.target as Node)) {
				onClose();
			}
		};
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				e.stopPropagation();
				onClose();
			}
		};
		window.addEventListener('mousedown', onPointerDown, true);
		window.addEventListener('keydown', onKeyDown, true);
		return () => {
			window.removeEventListener('mousedown', onPointerDown, true);
			window.removeEventListener('keydown', onKeyDown, true);
		};
	}, [onClose]);

	const row = p.menu.row;
	/** 菜单目标是否文件行 */
	const isFile = row !== null && row.node.kind === 'file';
	/** 菜单目标是否目录行（含根行） */
	const isDir = row !== null && row.node.kind === 'dir';
	/** 浏览器可打开判定（与旧树同规则：html/htm/svg） */
	const canBrowser =
		row !== null && row.node.kind === 'file' && ['.html', '.htm', '.svg'].includes(row.node.name.slice(row.node.name.lastIndexOf('.')).toLowerCase());
	/** 粘贴可用性：剪贴板非空且同根（跨根粘贴禁用） */
	const canPaste = p.clipboard !== null && p.clipboard.items.length > 0 && p.clipboard.rootKey === p.treeRootKey;

	/** 构造菜单项 */
	const item = (key: string, label: string, run: () => void, opts?: { keybinding?: string; disabled?: boolean }): MenuItemDef => ({
		key,
		label,
		run,
		keybinding: opts?.keybinding,
		disabled: opts?.disabled,
	});

	/** 分组序列（每组分隔线隔开；分组与 VS Code MenuId.ExplorerContext 一致） */
	const groups: MenuItemDef[][] = [];
	// navigation 组（B7.1）：新建（目录行与空白区，VS Code ExplorerFolderContext）
	if (!isFile) {
		groups.push([item('new-file', t('explorer.ctx.newFile'), p.runner.newFile), item('new-folder', t('explorer.ctx.newFolder'), p.runner.newFolder)]);
	}
	// navigation 组：打开到侧边 + 在浏览器中打开（仅文件行，VS Code 非目录行 when）
	if (isFile) {
		groups.push([item('open-side', t('explorer.ctx.openToSide'), p.runner.openToSide, { keybinding: 'Ctrl+Enter' }), item('open-browser', t('explorer.ctx.openInBrowser'), p.runner.openInBrowser, { disabled: !canBrowser })]);
	}
	// navigation 组：Reveal（条目行与空白区均可）
	groups.push([
		item('reveal', t('explorer.ctx.revealInExplorer'), p.runner.revealInOs, { keybinding: 'Shift+Alt+R' }),
		item('terminal', t('explorer.ctx.openInTerminal'), p.runner.openInTerminal),
		item('external', t('explorer.ctx.openInExternalEditor'), p.runner.openInExternalEditor),
	]);
	// 4_search 组：在文件夹中查找（仅目录行）
	if (isDir) {
		groups.push([item('find-folder', t('explorer.ctx.findInFolder'), p.runner.findInFolder, { keybinding: 'Shift+Alt+F' })]);
	}
	// 6_copypath 组（B7.1 组序：复制路径先于剪贴板组）
	groups.push([
		item('copy-path', t('explorer.ctx.copyPath'), p.runner.copyPath, { keybinding: 'Shift+Alt+C', disabled: row === null }),
		item('copy-rel-path', t('explorer.ctx.copyRelPath'), p.runner.copyRelativePath, { keybinding: 'Ctrl+K Ctrl+Shift+C', disabled: row === null }),
	]);
	// 5_cutcopypaste 组
	groups.push([
		item('cut', t('explorer.ctx.cut'), p.runner.cut, { keybinding: 'Ctrl+X', disabled: row === null }),
		item('copy', t('explorer.ctx.copy'), p.runner.copy, { keybinding: 'Ctrl+C', disabled: row === null }),
		item('paste', t('explorer.ctx.paste'), p.runner.paste, { keybinding: 'Ctrl+V', disabled: !canPaste }),
	]);
	// 7_modification 组：重命名 + 删除（Alt 切永久删除）
	if (row !== null) {
		groups.push([
			item('rename', t('explorer.ctx.rename'), p.runner.rename, { keybinding: 'F2' }),
			altHeld ? item('delete', t('explorer.ctx.deletePermanently'), p.runner.deletePermanent, { keybinding: 'Delete' }) : item('delete', t('explorer.ctx.delete'), p.runner.trash, { keybinding: 'Delete' }),
		]);
	}
	// B7.2 IDE 保留项置尾：添加到对话/添加到新对话
	if (row !== null) {
		// info 根行无相对路径（rel=''）：以 '.' 代表工作区根，并用根显示名作 chip 文案（否则解析为空 tag）
		const rootRow = row.node.rel === '';
		const chatRel = rootRow ? '.' : row.node.rel;
		const chatLabel = rootRow ? row.node.name : undefined;
		groups.push([
			item('add-chat', t(isDir ? 'explorer.ctx.addToChatFolder' : 'explorer.ctx.addToChat'), () => p.onAddToChat(chatRel, isDir, false, chatLabel)),
			item('add-new-chat', t(isDir ? 'explorer.ctx.addToNewChatFolder' : 'explorer.ctx.addToNewChat'), () => p.onAddToChat(chatRel, isDir, true, chatLabel)),
		]);
	}
	// IDE 专属：参考项目根行的「移除参考项目」（提供回调时展示）
	if (row !== null && row.node.rel === '' && p.onRemoveRoot) {
		const rootKey = row.node.rootKey;
		groups.push([item('remove-root', t('app.referenceRemoveTitle'), () => p.onRemoveRoot?.(rootKey))]);
	}

	/** 项点击（冒泡到菜单容器前执行动作并关闭） */
	const onItemMouseDown = (e: ReactMouseEvent, def: MenuItemDef) => {
		e.stopPropagation();
		if (def.disabled) {
			return;
		}
		def.run();
		p.onClose();
	};

	return (
		<MenuBox ref={menuRef} $ready={pos !== null} role="menu" style={pos ? { left: pos.left, top: pos.top } : undefined} onMouseDown={(e) => e.stopPropagation()}>
			{groups.map((g, gi) => (
				<div key={`g-${gi}`}>
					{gi > 0 ? <MenuSeparator role="separator" /> : null}
					{g.map((def) => (
						<MenuItemButton key={def.key} type="button" role="menuitem" disabled={def.disabled} onMouseDown={(e) => onItemMouseDown(e, def)}>
							<ItemLabel>{def.label}</ItemLabel>
							{def.keybinding ? <ItemKey>{def.keybinding}</ItemKey> : null}
						</MenuItemButton>
					))}
				</div>
			))}
		</MenuBox>
	);
}
