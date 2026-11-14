/**
 * ExplorerContextMenu — 资源管理器右键菜单（分组分隔线、快捷键右置灰阶、hover 选中底色）：
 * 分组构造在 contextMenuItems、视觉定义在 contextMenuStyles，本组件只做接线与渲染。
 * 菜单打开期间按住 Alt 时「删除」切换为「永久删除」。
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useI18n } from '../i18n';
import type { ExplorerRow } from './flattenRows';
import type { ExplorerClipboardState } from './types';
import { resolveCompareAvailability, useCompareSelection, type ExplorerCompareSelection } from './compareSelection';
import { MenuBox, MenuItemButton, ItemLabel, ItemKey, MenuSeparator } from './contextMenuStyles';
import { buildContextMenuGroups, type MenuItemDef, type OpenWithGroup, type CompareGroup, type ContextMenuGroupsInput } from './contextMenuItems';
import { extNameOf } from './pathUtils';
import { MAIN_ROOT_KEY } from '../utils/workspaceFolders';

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
	/** 内置默认编辑器打开（仅文件行） */
	openWithEditor: () => void;
	/** 系统默认程序打开（仅文件行） */
	openWithSystem: () => void;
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
	/** 添加到对话（newChat=true 添加到新对话）；label 为 chip 文案覆盖（根行传根显示名） */
	onAddToChat: (rel: string, isDir: boolean, newChat: boolean, label?: string) => void;
	/** 暂存当前文件为比较基线（仅文件行展示） */
	onSelectForCompare?: (sel: ExplorerCompareSelection) => void;
	/** 与基线比较（disabled=true 跨根置灰；仅文件行展示） */
	onCompareWith?: (disabled: boolean) => void;
	/** 参考项目根「移除参考项目」（提供且目标为根行时置尾展示；IDE 专属操作） */
	onRemoveRoot?: (rootKey: string) => unknown;
	/** 关闭菜单 */
	onClose: () => void;
};

/**
 * 右键菜单组件。
 * @param p props（锚点/动作闭包/剪贴板/根键/对话回调/比较回调/关闭回调）
 */
export function ExplorerContextMenu(p: ExplorerContextMenuProps) {
	const { t } = useI18n();
	/** 菜单容器引用（视口钳制测量 + 外点判定） */
	const menuRef = useRef<HTMLDivElement>(null);
	/** 钳制后的位置（测量前 null 表示隐藏等待，防闪现） */
	const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
	/** Alt 按住状态（删除项切换永久删除） */
	const [altHeld, setAltHeld] = useState(false);
	/** 比较基线暂存（域级共享状态） */
	const compareSel = useCompareSelection();
	/** 动作闭包集与回调局部引用（useMemo 依赖用稳定局部变量） */
	const { runner, onAddToChat, onSelectForCompare, onCompareWith, onRemoveRoot } = p;

	// 视口钳制：按菜单实测尺寸收进视口（contextview 语义）；底部默认留 50px（被底部固定条遮挡防护）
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
	/** 浏览器可打开判定（html/htm/svg） */
	const canBrowser =
		row !== null && row.node.kind === 'file' && ['.html', '.htm', '.svg'].includes(extNameOf(row.node.name).toLowerCase());
	/** 粘贴可用性：剪贴板非空且同根（跨根粘贴禁用） */
	const canPaste = p.clipboard !== null && p.clipboard.items.length > 0 && p.clipboard.rootKey === p.treeRootKey;
	/** 比较菜单可用性（无基线 hidden / 同文件 hidden / 跨根 disabled / 同根异文件 enabled） */
	const compareAvail = useMemo(
		() => (isFile && row ? resolveCompareAvailability(compareSel, row.node.rootKey, row.node.rel) : 'hidden'),
		[isFile, row, compareSel],
	);

	/** 打开方式分组动作（仅文件行接线：内置编辑器 / 系统默认程序 / 外部工具） */
	const openWithGroup = useMemo<OpenWithGroup | null>(
		() =>
			isFile
				? {
						openWithEditor: runner.openWithEditor,
						openWithSystem: runner.openWithSystem,
						openWithExternal: runner.openInExternalEditor,
					}
				: null,
		[isFile, runner],
	);
	/** 比较分组动作与可用性（仅文件行接线） */
	const compareGroup = useMemo<CompareGroup | null>(
		() =>
			isFile
				? {
						selectForCompare: () => {
							if (row) {
								onSelectForCompare?.({ rootKey: row.node.rootKey, relPath: row.node.rel, displayName: row.node.name });
							}
						},
						compareWith:
							compareAvail === 'hidden'
								? null
								: {
										label: t('explorer.ctx.compareWithSelected', { name: compareSel?.displayName ?? '' }),
										disabled: compareAvail === 'disabled',
										run: () => onCompareWith?.(compareAvail === 'disabled'),
									},
					}
				: null,
		[isFile, row, compareAvail, compareSel, onSelectForCompare, onCompareWith, t],
	);

	// 分组构造依赖（动作闭包经 runner 转发；菜单组件不持有业务逻辑）
	const groupsInput = useMemo<ContextMenuGroupsInput>(
		() => ({
			isFile,
			isDir,
			hasRow: row !== null,
			// info 根行不提供重命名/删除（工作区根不可重命名或删除）
			isRootRow: row !== null && row.node.rel === '',
			canBrowser,
			canPaste,
			openWith: openWithGroup,
			compare: compareGroup,
			altHeld,
			actions: {
				newFile: runner.newFile,
				newFolder: runner.newFolder,
				openToSide: runner.openToSide,
				openInBrowser: runner.openInBrowser,
				revealInOs: runner.revealInOs,
				openInTerminal: runner.openInTerminal,
				findInFolder: runner.findInFolder,
				copyPath: runner.copyPath,
				copyRelativePath: runner.copyRelativePath,
				cut: runner.cut,
				copy: runner.copy,
				paste: runner.paste,
				rename: runner.rename,
				trash: runner.trash,
				deletePermanent: runner.deletePermanent,
				addToChatLabel: t(isDir ? 'explorer.ctx.addToChatFolder' : 'explorer.ctx.addToChat'),
				addToChat: () => {
					// 根行无相对路径：以 '.' 代表工作区根，并用根显示名作 chip 文案（否则解析为空 tag）
					const rootRow = row !== null && row.node.rel === '';
					onAddToChat(rootRow ? '.' : row?.node.rel ?? '', isDir, false, rootRow ? row?.node.name : undefined);
				},
				addToNewChat: () => {
					const rootRow = row !== null && row.node.rel === '';
					onAddToChat(rootRow ? '.' : row?.node.rel ?? '', isDir, true, rootRow ? row?.node.name : undefined);
				},
			},
			// 参考项目根行「移除参考项目」：仅根行且有回调时置尾展示
			// info 移除参考项目仅对参考根开放（主根恒在，不提供移除入口）
		removeRoot:
			row !== null && row.node.rel === '' && row.node.rootKey !== MAIN_ROOT_KEY && onRemoveRoot
				? { run: () => onRemoveRoot(row.node.rootKey) }
				: null,
		}),
		// 依赖逐项列全（openWithGroup/compareGroup 每渲染重建，进依赖保证动作新鲜）
		[isFile, isDir, row, canBrowser, canPaste, openWithGroup, compareGroup, altHeld, runner, onAddToChat, onRemoveRoot, t],
	);

	/** 分组序列（纯函数构造；分组与编辑器资源管理器菜单语义一致） */
	const groups = useMemo(() => buildContextMenuGroups(t, groupsInput), [t, groupsInput]);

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
