import { normalizeRel } from '../../explorer/pathUtils';
import { isExternalFilesDrag, isInternalExplorerDrag } from '../../utils/explorerDropImport';
import type { YunaFolder } from '../../utils/workspaceFolders';
import type { TFunction } from '../../i18n';
import type { ScmMenuItem } from './ScmContextMenu';

/** 侧栏拖入判定入参（纯函数，便于测试空白区追加参考根语义） */
export interface SidebarReferenceDropContext {
	/** dataTransfer.types 列表 */
	types: readonly string[];
	/** 拖入的文件列表 */
	files: readonly unknown[];
	/** shell 与工作区是否就绪 */
	hasShellAndWorkspace: boolean;
	/** 参考根添加请求是否进行中 */
	busy: boolean;
	/** 文件绝对路径解析器（解析不到返回 null） */
	resolveFilePath: (file: unknown) => string | null;
}

/** 侧栏空白区是否需要在 dragover 阶段阻止默认导航（外部文件或仓内拖动） */
export function shouldPreventSidebarDragOver(types: readonly string[]): boolean {
	return isExternalFilesDrag(types) || isInternalExplorerDrag(types);
}

/** 侧栏空白区落点是否位于资源管理器树内（树自身承接导入/移动，侧栏不再重复处理） */
export function isSidebarTreeDropTarget(target: EventTarget | null): boolean {
	return target instanceof HTMLElement && target.closest('[data-explorer-tree]') !== null;
}

/**
 * 解析侧栏空白区拖入应追加的参考根绝对路径列表。
 * 仅接受仓外文件拖拽；shell/工作区未就绪或添加请求进行中时返回空列表。
 */
export function collectSidebarReferenceDropPaths(ctx: SidebarReferenceDropContext): string[] {
	if (!isExternalFilesDrag(ctx.types) || !ctx.hasShellAndWorkspace || ctx.busy) {
		return [];
	}
	const absPaths: string[] = [];
	for (const file of ctx.files) {
		const absPath = ctx.resolveFilePath(file);
		if (absPath) {
			absPaths.push(absPath);
		}
	}
	return absPaths;
}

/** 按根键把相对路径拼成本根绝对路径（未知/失联根返回 null） */
export function folderAbsPathOf(folders: readonly YunaFolder[], rootKey: string, relPath: string): string | null {
	const folder = folders.find((f) => f.rootKey === rootKey);
	if (!folder || folder.exists === false || !folder.absPath) {
		return null;
	}
	const base = folder.absPath.replace(/[\\/]+$/, '');
	const rel = normalizeRel(relPath).replace(/^\/+/, '');
	return rel ? `${base}/${rel}` : base;
}

/** 资源管理器标题菜单数据源 */
export interface ExplorerHeaderMenuSource {
	/** 文案函数 */
	t: TFunction;
	/** 工作区路径 */
	workspace: string | null;
	/** shell 与工作区是否就绪 */
	hasShellAndWorkspace: boolean;
	/** 参考项目添加请求进行中 */
	referenceActionBusy: boolean;
	/** 目录选择器请求进行中 */
	pickerBusy: boolean;
	/** 撤销功能是否关闭 */
	undoDisabled: boolean;
	/** 是否可撤销 */
	canUndo: boolean;
	/** 是否可重做 */
	canRedo: boolean;
	/** 在系统文件管理器中显示工作区 */
	revealWorkspaceInOs: (path: string) => void;
	/** 打开工作区选择器 */
	setWorkspacePickerOpen: (v: boolean) => void;
	/** 添加参考项目 */
	onAddReference: () => void;
	/** 新建未命名文件 */
	onNewUntitledFile: () => void;
	/** 切换编辑器组布局 */
	onToggleEditorGroupLayout: () => void;
	/** 执行撤销 */
	runUndo: () => void;
	/** 执行重做 */
	runRedo: () => void;
}

/** 资源管理器标题「…」菜单项：工作区级操作 + 添加参考项目 + 撤销/重做 */
export function buildExplorerHeaderMenuItems(source: ExplorerHeaderMenuSource): ScmMenuItem[] {
	const { t, workspace } = source;
	return [
		{
			key: 'newUntitledFile',
			label: t('explorer.newUntitledFile'),
			disabled: !source.hasShellAndWorkspace,
			onClick: source.onNewUntitledFile,
		},
		{
			key: 'toggleEditorGroupLayout',
			label: t('explorer.toggleEditorGroupLayout'),
			disabled: !source.hasShellAndWorkspace,
			onClick: source.onToggleEditorGroupLayout,
		},
		{ key: 'openWorkspace', label: t('app.openWorkspace'), onClick: () => source.setWorkspacePickerOpen(true) },
		{
			key: 'revealInOs',
			label: t('app.workspaceMenuOpenInExplorer'),
			disabled: !workspace,
			onClick: () => {
				if (workspace) {
					source.revealWorkspaceInOs(workspace);
				}
			},
		},
		{
			key: 'addReference',
			label: t('app.addReferenceFolderTitle'),
			disabled: source.referenceActionBusy || source.pickerBusy,
			onClick: source.onAddReference,
		},
		// info 撤销/重做文件操作：可用性取日志快照，执行与键盘共用同一链路（enableUndo 关闭或栈空时禁用）
		{
			key: 'undoFileOperation',
			label: t('explorer.menuUndo'),
			separatorBefore: true,
			disabled: source.undoDisabled || !source.canUndo,
			onClick: source.runUndo,
		},
		{
			key: 'redoFileOperation',
			label: t('explorer.menuRedo'),
			disabled: source.undoDisabled || !source.canRedo,
			onClick: source.runRedo,
		},
	];
}

