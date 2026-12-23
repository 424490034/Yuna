/**
 * contextMenuItems — 资源管理器右键菜单分组构造（纯函数，从 ExplorerContextMenu 拆出）：
 * 分组序列只由「菜单目标形态」（文件/目录/空白区）与可用性状态决定，便于单测覆盖组序与置灰。
 */

/** 菜单项定义 */
export type MenuItemDef = { key: string; label: string; keybinding?: string; disabled?: boolean; run: () => void };

/** 「打开方式」内嵌分组的三项动作（内置编辑器 / 系统默认程序 / 外部工具） */
export type OpenWithGroup = {
	/** 内置编辑器打开（走树内打开链路） */
	openWithEditor: () => void;
	/** 系统默认程序打开（交给操作系统关联程序） */
	openWithSystem: () => void;
	/** 外部工具打开 */
	openWithExternal: () => void;
};

/** 比较分组动作与可用性（无基线时 compareWith 为 hidden，不参与渲染） */
export type CompareGroup = {
	/** 暂存当前文件为比较基线 */
	selectForCompare: () => void;
	/** 与基线比较（null=基线不存在，不渲染该项） */
	compareWith: { label: string; disabled: boolean; run: () => void } | null;
};

/** 分组构造依赖（目标形态判定 + 各动作闭包 + 可用性旗标） */
export type ContextMenuGroupsInput = {
	/** 菜单目标是否文件行 */
	isFile: boolean;
	/** 菜单目标是否目录行（含根行） */
	isDir: boolean;
	/** 菜单目标行是否存在（null=树空白区） */
	hasRow: boolean;
	/** 菜单目标是否根行（根行不允许重命名/删除） */
	isRootRow?: boolean;
	/** 浏览器可打开判定（html/htm/svg） */
	canBrowser: boolean;
	/** 粘贴可用性（剪贴板非空且同根） */
	canPaste: boolean;
	/** 打开方式分组（文件行才有值） */
	openWith: OpenWithGroup | null;
	/** 比较分组（文件行才有值） */
	compare: CompareGroup | null;
	/** Alt 按住（删除项切换永久删除） */
	altHeld: boolean;
	/** 各菜单项动作闭包集 */
	actions: {
		newFile: () => void;
		newFolder: () => void;
		openToSide: () => void;
		openInBrowser: () => void;
		revealInOs: () => void;
		openInTerminal: () => void;
		findInFolder: () => void;
		copyPath: () => void;
		copyRelativePath: () => void;
		cut: () => void;
		copy: () => void;
		paste: () => void;
		rename: () => void;
		trash: () => void;
		deletePermanent: () => void;
		addToChat: () => void;
		addToNewChat: () => void;
		addToChatLabel: string;
	};
	/** 参考项目根行「移除参考项目」（null=不展示；仅根行置尾） */
	removeRoot: { run: () => void } | null;
};

/** 翻译函数形参（避免依赖 i18n 模块造成循环引用） */
export type MenuT = (key: string, params?: Record<string, string | number | boolean | undefined>) => string;

/**
 * 构造菜单分组序列（每组分隔线隔开；组序与编辑器资源管理器菜单语义一致）。
 * @param t 翻译函数
 * @param input 分组构造依赖
 */
export function buildContextMenuGroups(t: MenuT, input: ContextMenuGroupsInput): MenuItemDef[][] {
	const { actions } = input;
	/** 菜单项便捷构造 */
	const item = (key: string, label: string, run: () => void, opts?: { keybinding?: string; disabled?: boolean }): MenuItemDef => ({
		key,
		label,
		run,
		keybinding: opts?.keybinding,
		disabled: opts?.disabled,
	});

	/** 分组序列（每组分隔线隔开） */
	const groups: MenuItemDef[][] = [];
	// navigation 组：新建（目录行与空白区）
	if (!input.isFile) {
		groups.push([item('new-file', t('explorer.ctx.newFile'), actions.newFile), item('new-folder', t('explorer.ctx.newFolder'), actions.newFolder)]);
	}
	// navigation 组：打开到侧边 + 在浏览器中打开（仅文件行）
	if (input.isFile) {
		groups.push([item('open-side', t('explorer.ctx.openToSide'), actions.openToSide, { keybinding: 'Ctrl+Enter' }), item('open-browser', t('explorer.ctx.openInBrowser'), actions.openInBrowser, { disabled: !input.canBrowser })]);
	}
	// 打开方式分组（仅文件行；三项并列内嵌，不弹二级菜单）
	if (input.isFile && input.openWith) {
		groups.push([
			item('open-with-editor', t('explorer.ctx.openWithDefaultEditor'), input.openWith.openWithEditor),
			item('open-with-system', t('explorer.ctx.openWithSystem'), input.openWith.openWithSystem),
			item('open-with-external', t('explorer.ctx.openInExternalEditor'), input.openWith.openWithExternal),
		]);
	}
	// 比较分组（仅文件行；暂存基线后其他文件菜单出现「与 <文件名> 进行比较」）
	if (input.isFile && input.compare) {
		/** 比较分组项（compareWith 存在时追加置灰/可点项） */
		const group = [item('select-for-compare', t('explorer.ctx.selectForCompare'), input.compare.selectForCompare)];
		if (input.compare.compareWith) {
			group.push(item('compare-with', input.compare.compareWith.label, input.compare.compareWith.run, { disabled: input.compare.compareWith.disabled }));
		}
		groups.push(group);
	}
	// navigation 组：Reveal + 终端（外部工具并入上方「打开方式」分组）
	groups.push([
		item('reveal', t('explorer.ctx.revealInExplorer'), actions.revealInOs, { keybinding: 'Shift+Alt+R' }),
		item('terminal', t('explorer.ctx.openInTerminal'), actions.openInTerminal),
	]);
	// 4_search 组：在文件夹中查找（仅目录行）
	if (input.isDir) {
		groups.push([item('find-folder', t('explorer.ctx.findInFolder'), actions.findInFolder, { keybinding: 'Shift+Alt+F' })]);
	}
	// 6_copypath 组：复制路径先于剪贴板组
	groups.push([
		item('copy-path', t('explorer.ctx.copyPath'), actions.copyPath, { keybinding: 'Shift+Alt+C', disabled: !input.hasRow }),
		item('copy-rel-path', t('explorer.ctx.copyRelPath'), actions.copyRelativePath, { keybinding: 'Ctrl+K Ctrl+Shift+C', disabled: !input.hasRow }),
	]);
	// 5_cutcopypaste 组（根行不进入剪贴板，剪切/复制置灰）
	groups.push([
		item('cut', t('explorer.ctx.cut'), actions.cut, { keybinding: 'Ctrl+X', disabled: !input.hasRow || input.isRootRow === true }),
		item('copy', t('explorer.ctx.copy'), actions.copy, { keybinding: 'Ctrl+C', disabled: !input.hasRow || input.isRootRow === true }),
		item('paste', t('explorer.ctx.paste'), actions.paste, { keybinding: 'Ctrl+V', disabled: !input.canPaste }),
	]);
	// 7_modification 组：重命名 + 删除（Alt 切永久删除；根行不提供）
	if (input.hasRow && !input.isRootRow) {
		groups.push([
			item('rename', t('explorer.ctx.rename'), actions.rename, { keybinding: 'F2' }),
			input.altHeld
				? item('delete', t('explorer.ctx.deletePermanently'), actions.deletePermanent, { keybinding: 'Delete' })
				: item('delete', t('explorer.ctx.delete'), actions.trash, { keybinding: 'Delete' }),
		]);
	}
	// IDE 保留项置尾：添加到对话/添加到新对话
	if (input.hasRow) {
		groups.push([
			item('add-chat', actions.addToChatLabel, actions.addToChat),
			item('add-new-chat', t(input.isDir ? 'explorer.ctx.addToNewChatFolder' : 'explorer.ctx.addToNewChat'), actions.addToNewChat),
		]);
	}
	// IDE 专属：参考项目根行「移除参考项目」（提供回调时置尾展示）
	if (input.removeRoot) {
		groups.push([item('remove-root', t('app.referenceRemoveTitle'), input.removeRoot.run)]);
	}
	return groups;
}
